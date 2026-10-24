// Content script entry (phase 2): extract -> match -> fill -> highlight.
// Loaded on demand with a dynamic import from the background script (see src/background/index.js).
import { extractFields, isVisible } from "./extract.js";
import { planFill } from "./match.js";
import { applyEntry, optionSignature, waitForDependents } from "./fill.js";
import { clearMarks, markField, unmarkField } from "./highlight.js";
import { capturePage as captureSnapshot } from "./capture.js";
import { detectJobRegion } from "./job-context.js";

// Summary of the last fill (labels and statuses, no values), embedded in page snapshots
// so the analysis of a saved fixture knows what actually happened in Firefox.
let lastRun = null;
// Background watch started by the last fill (see refillLost). Exposed for tests.
let guard = Promise.resolve();
export const guardDone = () => guard;

function summarize(entry) {
  const f = entry.field;
  return { fieldId: f.fieldId, label: f.label, kind: f.kind, section: f.section, status: entry.status, profileKey: entry.profileKey, note: entry.note };
}

const elementsOf = (field) => field.elements ?? [field.element];
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// What the field should hold after our write, to detect a page that resets it afterwards.
function expectedOf(entry) {
  const { field } = entry;
  if (field.kind === "file") return null;
  if (field.kind === "checkboxes") return null;
  if (field.kind === "checkbox") return { el: field.element, checked: true };
  if (field.kind === "select") return { el: field.element, value: field.optionEls[entry.optionIndex]?.value };
  if (field.kind === "radio") return { el: field.optionEls[entry.optionIndex], checked: true };
  return { el: field.element, value: entry.value };
}

function isLost(expected) {
  if (!expected) return false;
  if (!expected.el?.isConnected) return true;
  return expected.checked ? !expected.el.checked : expected.el.value !== expected.value;
}

const REGION_LABEL = /\b(county|state|province|region|departement|department)\b/i;

// Later selects that probably depend on this one: still empty or disabled, or, after a country,
// a region-like list (some portals prefill it with every region of the world, then swap it).
// Only the field right below is considered (a list loaded by this answer sits there), except after
// a country: the region list often comes a few fields later (street, city, then state).
function pendingDependents(plan, from) {
  const isCountry = plan[from].profileKey === "address.country";
  return plan.slice(from + 1, from + (isCountry ? 6 : 2))
    .filter((e) => e.field.kind === "select"
      && (e.field.options.length === 0 || e.field.element.disabled || (isCountry && REGION_LABEL.test(e.field.label))))
    .map((e) => e.field.element);
}

// Some pages reload a list after a later field changes (postcode -> state list) or answer an AJAX
// call late (2 s and more) and lose our value. For a few seconds after the fill, watch what we wrote;
// when a value is lost and its options are stable again, write it once more with the fresh options.
async function refillLost(applied, profile, jobRegion, documents, { watchMs = 5000, pollMs = 300 } = {}) {
  const refilled = [];
  const done = new Set();
  const deadline = Date.now() + watchMs;
  let previous = new Map();
  while (Date.now() < deadline) {
    await sleep(pollMs);
    const lost = applied.filter((a) => !done.has(a) && isLost(a.expected));
    const signatures = new Map(lost.map((a) => [a, a.entry.field.kind === "select" ? optionSignature(a.entry.field.element) : ""]));
    // Only rewrite once the list has stopped changing and the field is visible.
    const ready = lost.filter((a) => previous.get(a) === signatures.get(a) && isVisible(a.entry.field.element)
      && (a.entry.field.kind !== "select" || [...a.entry.field.element.options].some((o) => o.value !== "")));
    previous = signatures;
    if (!ready.length) continue;
    const fresh = planFill(extractFields(document), profile, { overwrite: true, jobRegion, documents });
    for (const a of ready) {
      done.add(a);
      const { entry } = a;
      const again = fresh.find((e) => e.field.element === entry.field.element) ?? fresh.find((e) => e.field.fieldId === entry.field.fieldId);
      if (!again || again.status === "skip" || again.status === "unknown") continue;
      if (await applyEntry(again, documents)) refilled.push({ before: entry, after: again });
    }
  }
  return refilled;
}

const visibleFieldCount = () => extractFields(document).length;

// `jobRegion`: zone chosen in the popup or remembered for this site; detected on the page otherwise.
export async function fillPage({ profile, overwrite = false, jobRegion: chosenRegion = null, documents = null }) {
  clearMarks();
  // ignored: optional fields we cannot fill. They are left alone, unmarked and out of the counts.
  const report = { ats: "generic", total: 0, filled: 0, ai: 0, review: 0, unknown: 0, skipped: 0, ignored: 0 };
  const handled = new Set();
  const applied = [];
  const seen = [];
  const detected = detectJobRegion(document);
  const jobRegion = chosenRegion ?? detected;
  report.jobRegion = jobRegion;
  report.jobRegionDetected = detected;
  const replan = () => planFill(extractFields(document), profile, { overwrite, jobRegion, documents })
    .filter((e) => !elementsOf(e.field).some((el) => handled.has(el)));

  let plan = replan();
  for (let i = 0; i < plan.length; i++) {
    const entry = plan[i];
    elementsOf(entry.field).forEach((el) => handled.add(el));
    seen.push(entry);
    if (entry.status === "skip") {
      report.skipped++;
      continue;
    }
    // The page may have hidden it meanwhile (a "No" answer hides the block that depends on it).
    if (!isVisible(entry.field.element)) {
      entry.status = "hidden";
      continue;
    }
    if (entry.status === "unknown" && !entry.field.required) {
      entry.status = "ignored";
      report.ignored++;
      continue;
    }
    report.total++;

    const isChoice = entry.field.kind === "select" || entry.field.kind === "radio";
    const dependents = isChoice ? pendingDependents(plan, i) : [];
    const changed = await applyEntry(entry, documents);
    // A field that could not be written is downgraded so the user looks at it.
    if (entry.status === "filled" && !changed) entry.status = "review";
    if (changed) applied.push({ entry, expected: expectedOf(entry) });
    report[entry.status]++;
    markField(entry.field, entry.status);

    // Country and region drive the lists that follow them: wait long. Other choices rarely do: short check.
    const timeoutMs = /^address\.(country|region)$/.test(entry.profileKey ?? "") ? 6000 : 1200;
    // A yes/no answer often shows or hides the block below it: let the page react, and read the
    // form again if fields appeared ("number of languages: 3" shows three language blocks).
    if (changed && isChoice && !dependents.length) {
      // Short: blocks that show up later are caught by the second pass, hidden ones by the cleanup.
      const before = visibleFieldCount();
      await sleep(60);
      if (visibleFieldCount() !== before || extractFields(document).some((f) => !elementsOf(f).some((el) => handled.has(el)) && !plan.slice(i + 1).some((e) => e.field.element === f.element))) {
        plan = replan();
        i = -1;
        continue;
      }
    }
    if (changed && dependents.length && (await waitForDependents(dependents, { timeoutMs }))) {
      // The page added or enabled fields: read the form again, keep going with what is left.
      plan = replan();
      i = -1;
    }
  }

  // Fields that appeared late (blocks shown with a fade after an answer): fill them too. Lists that
  // were still empty when planned (loaded after an earlier answer) get another chance as well.
  for (let round = 0; round < 3; round++) {
    await sleep(round === 0 ? 400 : 600);
    for (const entry of seen) {
      if (entry.note !== "no-matching-option" || entry.field.options.length > 0 || entry.retried) continue;
      entry.retried = true;
      elementsOf(entry.field).forEach((el) => handled.delete(el));
      report[entry.status]--;
      report.total--;
      unmarkField(entry.field);
      entry.status = "replaced";
    }
    const late = replan().filter((e) => isVisible(e.field.element));
    if (!late.length) break;
    for (const entry of late) {
      elementsOf(entry.field).forEach((el) => handled.add(el));
      seen.push(entry);
      if (entry.status === "skip") {
        report.skipped++;
        continue;
      }
      if (entry.status === "unknown" && !entry.field.required) {
        entry.status = "ignored";
        report.ignored++;
        continue;
      }
      report.total++;
      const changed = await applyEntry(entry, documents);
      if (entry.status === "filled" && !changed) entry.status = "review";
      if (changed) applied.push({ entry, expected: expectedOf(entry) });
      report[entry.status]++;
      markField(entry.field, entry.status);
    }
  }

  // Fields the page hid after one of our answers (campus address: No) no longer need attention.
  for (const entry of seen) {
    if (!["unknown", "review"].includes(entry.status) || isVisible(entry.field.element)) continue;
    unmarkField(entry.field);
    report[entry.status]--;
    report.total--;
    entry.status = "hidden";
  }
  lastRun = { at: new Date().toISOString(), report, fields: seen.filter((e) => e.status !== "replaced").map(summarize) };

  // Keep watching in the background: the popup gets the report now, late page resets are repaired.
  guard = refillLost(applied, profile, jobRegion, documents).then((refilled) => {
    for (const { before, after } of refilled) {
      if (before.status !== after.status) {
        report[before.status]--;
        report[after.status]++;
      }
      markField(after.field, after.status);
      seen[seen.indexOf(before)] = after;
    }
    lastRun = { at: new Date().toISOString(), report, fields: seen.filter((e) => e.status !== "replaced").map(summarize) };
  });
  return report;
}

export { clearMarks };
export function capturePage() {
  return captureSnapshot(lastRun);
}
