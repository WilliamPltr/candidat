// Content script entry (phase 2): extract -> match -> fill -> highlight.
// Loaded on demand with a dynamic import from the background script (see src/background/index.js).
import { extractFields, isVisible } from "./extract.js";
import { planFill } from "./match.js";
import { applyEntry, optionSignature, waitForDependents } from "./fill.js";
import { clearMarks, markField, unmarkField } from "./highlight.js";
import { capturePage as captureSnapshot } from "./capture.js";
import { detectJobRegionContext } from "./job-context.js";
import { addMissingBlocks, addMissingLanguages } from "./items.js";
import { normalizeText } from "../shared/normalize.js";
import { detectCompany } from "./company.js";
import { checkEligibility, showBadge } from "./eligibility.js";
import { startLearning, learnPage as learnAnswers } from "./learn.js";
import { family, learnable, makeRecord } from "../shared/memory.js";
import { memoryQuestion } from "./match.js";
import { MSG } from "../shared/messages.js";
import { guardedNext, reportText } from "./next-step.js";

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
const SCHOOL_KEY = /^education\[\d+\]\.(school|jointSchool)$/;

// One line per action for the debug recorder: which field, what for, in which pass. No value.
function traceStep(pass, entry, changed) {
  if (/jsdom/i.test(globalThis.window?.navigator?.userAgent ?? "")) return;
  try {
    const f = entry.field;
    // outcome: kept (the page holds it), unverified (written, not kept), none (nothing written).
    const outcome = changed ? "kept" : entry.unverified ? "unverified" : "none";
    const listed = entry.listed?.length ? entry.listed : undefined;
    console.info(`[candidat-trace] ${JSON.stringify({ what: "step", t: Math.round(performance.now()), pass, label: f.label?.slice(0, 80), kind: f.kind, key: entry.profileKey, note: entry.note, driver: entry.driver, outcome, listed })}`);
  } catch {}
}

// One line in the page console after each fill, read by the debug recorder (scripts/watch.js):
// counts, labels and statuses, never a value.
function traceRun(what) {
  if (/jsdom/i.test(globalThis.window?.navigator?.userAgent ?? "")) return; // not in the tests
  try {
    const fields = lastRun.fields.filter((f) => f.status !== "skip").map((f) => ({ label: f.label?.slice(0, 120), kind: f.kind, status: f.status, key: f.profileKey, note: f.note }));
    console.info(`[candidat-trace] ${JSON.stringify({ what, report: lastRun.report, fields })}`);
  } catch {}
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// What the field should hold after our write, to detect a page that resets it afterwards.
function expectedOf(entry) {
  const { field } = entry;
  if (field.kind === "file") return null;
  if (field.kind === "checkboxes") return null;
  // Values picked through a search box: the list only holds them once chosen, nothing to compare.
  if (entry.search || entry.choice) return null;
  if (field.kind === "checkbox") return { el: field.element, checked: true };
  if (field.kind === "select") return { el: field.element, value: field.optionEls[entry.optionIndex]?.value };
  if (field.kind === "radio") return { el: field.optionEls[entry.optionIndex], checked: true };
  return { el: field.element, value: entry.value };
}

// Same value as written, give or take what the page reformats ("01" shown as "1", case, spaces).
const loose = (v) => String(v ?? "").trim().toLowerCase().replace(/^0+(?=\d)/, "");
// The element now standing for the one written: itself, or the copy the page drew in its place
// (Workday redraws its lists of boxes), found by id.
function liveOf(expected) {
  const el = expected?.el;
  if (!el) return null;
  return el.isConnected ? el : (el.id ? el.ownerDocument.getElementById(el.id) : null);
}

function isLost(expected) {
  if (!expected) return false;
  const el = liveOf(expected);
  if (!el) return false; // gone for good (block removed): nothing to repair
  return expected.checked ? !el.checked : loose(el.value) !== loose(expected.value);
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
async function refillLost(applied, profile, jobRegion, documents, { watchMs = 5000, pollMs = 300, title = "", company = null, memory = null } = {}) {
  const refilled = [];
  const done = new Set();
  const deadline = Date.now() + watchMs;
  let previous = new Map();
  while (Date.now() < deadline) {
    await sleep(pollMs);
    const lost = applied.filter((a) => !done.has(a) && isLost(a.expected));
    const signatures = new Map(lost.map((a) => [a, a.entry.field.kind === "select" ? optionSignature(a.entry.field.element) : ""]));
    // Only rewrite once the list has stopped changing and the field is visible.
    const ready = lost.filter((a) => previous.get(a) === signatures.get(a) && isVisible(liveOf(a.expected) ?? a.entry.field.element)
      && (a.entry.field.kind !== "select" || [...a.entry.field.element.options].some((o) => o.value !== "")));
    previous = signatures;
    if (!ready.length) continue;
    const fresh = planFill(extractFields(document), profile, { overwrite: true, jobRegion, documents, title, company, memory });
    for (const a of ready) {
      done.add(a);
      const { entry } = a;
      const live = liveOf(a.expected);
      const again = fresh.find((e) => e.field.element === entry.field.element) ?? fresh.find((e) => live && e.field.element === live)
        ?? fresh.find((e) => e.field.fieldId === entry.field.fieldId);
      if (!again || again.status === "skip" || again.status === "unknown") continue;
      const repaired = await applyEntry(again, documents);
      traceStep("repair", again, repaired);
      if (repaired) refilled.push({ before: entry, after: again });
    }
  }
  return refilled;
}

const visibleFieldCount = () => extractFields(document).length;

// Left for the LLM: questions without a rule (or whose remembered answer fit no option), visible,
// that say what they ask. Fields the profile covers but lacks a value for are not: the profile is
// what the LLM would answer from.
function leftForLlm(seen) {
  return seen.filter((e) => ["unknown", "ignored"].includes(e.status) && (e.note === null || e.note === "memory-no-option")
    && !["file", "checkbox"].includes(e.field.kind) && family(e.field.kind) && isVisible(e.field.element)
    && learnable(e.field, memoryQuestion(e.field), "x"));
}

async function askLlm({ seen, report, profile, documents, title, company, jobRegion }) {
  const left = leftForLlm(seen);
  if (!left.length || typeof browser === "undefined") return;
  const fields = left.map((e, i) => ({ id: `f${i}`, label: e.field.label, question: memoryQuestion(e.field, company),
    kind: family(e.field.kind), options: e.field.options?.length ? e.field.options : null, section: e.field.section ?? null,
    required: Boolean(e.field.required), maxLength: e.field.maxLength ?? null }));
  const job = { title: document.title, company: company?.name ?? null, site: location.host, region: jobRegion };
  const reply = await browser.runtime.sendMessage({ type: MSG.LLM_ANSWER, fields, job });
  report.aiCalls = reply?.calls ?? 0;
  if (reply?.error) report.aiError = reply.error;
  if (!reply?.answers?.length) return;
  // Each answer goes through the usual planning (options, formats) as a one-off remembered answer.
  const records = [];
  const byElement = new Map();
  for (const a of reply.answers) {
    const i = Number(String(a.id).slice(1));
    const entry = left[i];
    if (!entry) continue;
    const record = { ...makeRecord({ field: entry.field, question: fields[i].question, value: a.value, host: location.host, company: company?.name }), source: "llm" };
    records.push(record);
    byElement.set(entry.field.element, { before: entry, record });
  }
  const plan = planFill(extractFields(document), profile, { documents, title, company, memory: { records, host: location.host } });
  for (const entry of plan) {
    const match = byElement.get(entry.field.element);
    if (!match || entry.source !== "memory" || !["filled", "review"].includes(entry.status)) continue;
    const changed = await applyEntry(entry, documents);
    traceStep("llm", entry, changed);
    if (!changed && !entry.written) continue;
    const { before } = match;
    // The question leaves its old status for "IA".
    if (before.status === "ignored") report.ignored--;
    else {
      report[before.status]--;
      report.total--;
    }
    unmarkField(before.field);
    entry.status = "ai";
    entry.note = "llm";
    entry.source = "llm";
    entry.llmRecord = { ...match.record, source: undefined };
    report.total++;
    report.ai++;
    markField(entry.field, "ai");
    seen[seen.indexOf(before)] = entry;
  }
}

// `jobRegion`: zone chosen in the popup or remembered for this site; detected on the page otherwise.
export async function fillPage({ profile, overwrite = false, jobRegion: chosenRegion = null, fallbackJobRegion = null, documents = null, memory: memoryRecords = null }) {
  clearMarks();
  // ignored: optional fields we cannot fill. They are left alone, unmarked and out of the counts.
  const report = { ats: "generic", total: 0, filled: 0, ai: 0, review: 0, unknown: 0, skipped: 0, ignored: 0, replaced: 0 };
  const handled = new Set();
  const applied = [];
  const seen = [];
  // Repeated blocks the page opens one "Add" at a time (Workday experiences): one per profile entry.
  try {
    report.blocksAdded = await addMissingBlocks(profile);
  } catch (err) {
    console.warn("Candidat: adding blocks stopped", err);
  }
  const regionContext = detectJobRegionContext(document, extractFields(document));
  const detected = regionContext.region;
  const jobRegion = chosenRegion ?? detected ?? (regionContext.ambiguous ? null : fallbackJobRegion);
  report.jobRegion = jobRegion;
  report.jobRegionDetected = detected;
  report.jobRegionAmbiguous = regionContext.ambiguous;
  const title = [document.title, ...[...document.querySelectorAll("h1, h2")].map((h) => h.textContent)].join(" ");
  const company = detectCompany(document, location.href);
  report.company = company?.name ?? null;
  const memory = memoryRecords?.length ? { records: memoryRecords, host: location.host } : null;
  const replan = () => planFill(extractFields(document), profile, { overwrite, jobRegion, documents, title, company, memory })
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
    // A CV input is the exception: it is usually hidden behind a custom button, or in an upload
    // section the candidate opens later, and the page shows the chosen file once it opens.
    const hiddenUpload = entry.field.kind === "file" && entry.document;
    if (!hiddenUpload && !isVisible(entry.field.element)) {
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
    // Two school blocks never get the same school (the partner school is each one's fallback).
    if (SCHOOL_KEY.test(entry.profileKey ?? "") && entry.field.kind !== "select") {
      const taken = seen.filter((e) => e !== entry && SCHOOL_KEY.test(e.profileKey ?? "")).map((e) => e.chosen ?? e.field.currentValue).filter(Boolean);
      entry.exclude = [...(entry.exclude ?? []), ...taken.map(normalizeText).filter(t => !/^(other|autre)(?: not listed)?$/.test(t))];
    }
    const changed = await applyEntry(entry, documents);
    traceStep("fill", entry, changed);
    if (typeof changed === "string") entry.chosen = changed;
    // A field that could not be written, or that the page did not keep, is downgraded so the user
    // looks at it. One that was written but not kept stays watched: the page may take it later.
    if (entry.status === "filled" && !changed) entry.status = "review";
    const touched = changed || entry.written;
    if (touched) applied.push({ entry, expected: expectedOf(entry) });
    if (changed && entry.note === "replaced") report.replaced++;
    if (changed && entry.searchStatus) {
      entry.status = entry.searchStatus;
      if (!["school-not-listed", "field-of-study-equivalence"].includes(entry.note)) entry.note = "search";
    }
    report[entry.status]++;
    markField(entry.field, entry.status);

    // Country and region drive the lists that follow them: wait long. Other choices rarely do: short check.
    const timeoutMs = /^address\.(country|region)$/.test(entry.profileKey ?? "") ? 6000 : 1200;
    // A yes/no answer often shows or hides the block below it: let the page react, and read the
    // form again if fields appeared ("number of languages: 3" shows three language blocks).
    if (touched && isChoice && !dependents.length) {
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
    await sleep(round === 0 ? 250 : 600);
    // An intermediate page can paint its Add buttons after the initial pass. Recheck within
    // this bounded pass, so repeatable sections do not require another user click on Fill.
    try { report.blocksAdded += await addMissingBlocks(profile); }
    catch (err) { console.warn("Candidat: adding late blocks stopped", err); }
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
      traceStep("second pass", entry, changed);
      if (entry.status === "filled" && !changed) entry.status = "review";
      if (changed || entry.written) applied.push({ entry, expected: expectedOf(entry) });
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
  // Questions nothing answered: one grouped LLM call (background/llm.js), answers marked "IA".
  try {
    await askLlm({ seen, report, profile, documents, title, company, jobRegion });
  } catch (err) {
    console.warn("Candidat: LLM pass stopped", err);
  }
  // Lists built one item at a time (Oracle "Ajouter une langue"): the profile's missing languages.
  try {
    report.itemsAdded = await addMissingLanguages(profile);
  } catch (err) {
    console.warn("Candidat: adding languages stopped", err);
  }
  lastRun = { at: new Date().toISOString(), report, fields: seen.filter((e) => e.status !== "replaced").map(summarize), entries: seen };
  cursor = -1;
  traceRun("fill done");

  // Keep watching in the background: the popup gets the report now, late page resets are repaired.
  guard = refillLost(applied, profile, jobRegion, documents, { title, company, memory }).then((refilled) => {
    for (const { before, after } of refilled) {
      if (before.status !== after.status) {
        report[before.status]--;
        report[after.status]++;
      }
      markField(after.field, after.status);
      seen[seen.indexOf(before)] = after;
    }
    lastRun = { at: new Date().toISOString(), report, fields: seen.filter((e) => e.status !== "replaced").map(summarize), entries: seen };
    if (refilled.length) traceRun("fill repaired");
    // From now on, what the candidate types or picks by hand is remembered (content/learn.js).
    startLearning({ entries: seen, company, host: location.host });
  });
  report.memory = seen.filter((e) => e.source === "memory" && e.written).length;
  return report;
}

export { clearMarks };
export { frameHints } from "./frames.js";

// Visa check of the job posting (popup opening): verdict for the popup, badge on the page.
export function eligibility({ profile, jobRegion = null } = {}) {
  const result = checkEligibility({ profile, doc: document, jobRegion });
  showBadge(result, document);
  return result;
}

// "Champ suivant" (popup): scrolls to the next field left to complete or to check, in page order,
// and flashes it. No focus and no click: the page must not react.
let cursor = -1;
export function nextToCheck() {
  const order = { unknown: 0, review: 1, ai: 2 };
  const left = (lastRun?.entries ?? []).filter((e) => e.status in order && e.field.element?.isConnected && isVisible(e.field.element));
  if (!left.length) return { left: 0 };
  // Fields to complete first, then those to check.
  const sorted = [...left.filter((e) => e.status === "unknown"), ...left.filter((e) => e.status !== "unknown")];
  cursor = (cursor + 1) % sorted.length;
  const entry = sorted[cursor];
  const el = entry.field.element;
  el.scrollIntoView?.({ block: "center", behavior: "smooth" });
  const before = el.style.boxShadow;
  el.style.boxShadow = "0 0 0 4px #1C9BB5";
  setTimeout(() => { el.style.boxShadow = before; }, 1200);
  return { left: sorted.length, position: cursor + 1, label: String(entry.field.label ?? "").slice(0, 80), status: entry.status };
}

// Fields this frame holds: the background fills the frame with the most (forms embedded in a frame).
export function countFields() {
  return extractFields(document).filter((f) => f.kind !== "file" && isVisible(f.element)).length;
}

// "Retenir cette page" (popup): every answer of the page the rules do not cover.
export function learnPage() {
  return learnAnswers({ company: detectCompany(document, location.href), host: location.host });
}
export function capturePage() {
  // The plan entries hold page elements: only the summary goes into the snapshot.
  const { entries, ...summary } = lastRun ?? {};
  return captureSnapshot(lastRun ? summary : null);
}

// --- Driven by Claude (src/bridge/bridge.js): plain-text report and guarded next step ---
// The fill whose fields to check were confirmed ("Champs vérifiés"), by its time stamp.
let acknowledged = null;

// `context` from the background: { step, cv, note, action: { n, name }, documents: file names }.
const pageCompany = () => detectCompany(document, location.href);

export function bridgeReport({ note = null, ...context } = {}) {
  return reportText({ run: lastRun, acknowledged, note, company: pageCompany(), ...context });
}

export function bridgeAck(context = {}) {
  acknowledged = lastRun?.at ?? null;
  return reportText({ run: lastRun, acknowledged, note: lastRun ? "Champs à vérifier confirmés." : null, company: pageCompany(), ...context });
}

export function bridgeNext({ step = 1, ...context } = {}) {
  const result = guardedNext({ run: lastRun, acknowledged });
  if (!result.moved) return { moved: false, text: reportText({ run: lastRun, acknowledged, step, company: pageCompany(), ...context }) };
  // The page changes: what was filled belongs to the previous step.
  lastRun = null;
  acknowledged = null;
  const time = new Date().toTimeString().slice(0, 5);
  const action = context.action ? `action ${context.action.n} · ${context.action.name} · ` : "";
  return { moved: true, text: `ÉTAT : étape suivante ouverte (clic sur « ${result.label} ») · attendre la nouvelle page, puis cliquer « Remplir »\nCANDIDAT RAPPORT · ${action}${time} · étape ${step + 1}` };
}
