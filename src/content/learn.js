// Learning: after a fill, what the candidate types or picks by hand is remembered (shared/memory.js).
// - A question the rules do not cover: its answer is kept, for every site.
// - A field the extension filled that the candidate changed: a correction, kept for this site.
// - An answer taken from memory and left as is when the candidate moves on (Next, Submit): confirmed.
// Only trusted events (made by a person) start a check; the extension's own writes never teach it.
import { extractFields } from "./extract.js";
import { memoryQuestion, ruleKeyFor } from "./match.js";
import { learnable, makeRecord } from "../shared/memory.js";
import { templateAnswer } from "./company.js";
import { MSG } from "../shared/messages.js";

// Buttons that move on: the page's answers are final at that point (never clicked by the extension).
const MOVE_ON = /^(submit|apply|send|next|continue|save|review|finish|done|suivant|continuer|valider|envoyer|postuler|enregistrer|terminer|soumettre|etape suivante)\b/i;

let session = null;

// Value of a field as an answer: option texts for a group of boxes, the text shown otherwise.
export function answerOf(field) {
  if (field.kind === "checkboxes" && field.optionEls) {
    const ticked = field.options.filter((_, i) => field.optionEls[i]?.checked);
    return ticked.length ? ticked : null;
  }
  if (field.kind === "checkbox" || field.kind === "file") return null;
  const v = field.currentValue;
  return v === null || v === undefined || String(v).trim() === "" ? null : String(v).trim();
}

const same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

// Records for the fields whose answer changed since `before` (fieldId -> answer). With `all`, every
// answered question the rules do not cover (the "Retenir cette page" button).
export function collect({ fields, before = new Map(), planned = new Map(), company = null, host = null, all = false }) {
  const records = [];
  for (const field of fields) {
    const value = answerOf(field);
    const previous = before.get(field.fieldId);
    const changed = !same(value, previous);
    if (!all && !changed) continue;
    if (value === null) continue;
    const question = memoryQuestion(field, company);
    const covered = Boolean(ruleKeyFor(field));
    if (!learnable(field, question, value, { short: covered })) continue;
    const kept = Array.isArray(value) ? value.map((v) => templateAnswer(v, company)) : templateAnswer(value, company);
    const plan = planned.get(field.fieldId);
    if (covered) {
      // A field the profile answers: only a change of what the extension wrote is a correction.
      if (!plan || !plan.written || !changed || plan.source === "memory" && !plan.override) continue;
      records.push(makeRecord({ field, question, value: kept, host, company: company?.name, override: true }));
      continue;
    }
    records.push(makeRecord({ field, question, value: kept, host, company: company?.name }));
  }
  return records;
}

function send(records) {
  if (!records.length || typeof browser === "undefined") return Promise.resolve(0);
  return browser.runtime.sendMessage({ type: MSG.MEMORY_LEARN, records }).then((r) => r?.saved ?? 0, () => 0);
}

function snapshot() {
  return new Map(extractFields(document).map((f) => [f.fieldId, answerOf(f)]));
}

function check() {
  if (!session) return;
  const fields = extractFields(document);
  const records = collect({ fields, before: session.before, planned: session.planned, company: session.company, host: session.host });
  for (const f of fields) session.before.set(f.fieldId, answerOf(f));
  send(records);
}

// Answers taken from memory and still on the page when the candidate moves on: confirmed.
function confirmRemembered() {
  if (!session) return;
  const fields = new Map(extractFields(document).map((f) => [f.fieldId, f]));
  const confirm = [];
  for (const [fieldId, plan] of session.planned) {
    const id = plan.llmRecord?.id ?? plan.memoryId;
    if (!["memory", "llm"].includes(plan.source) || !id || session.confirmed.has(id)) continue;
    const field = fields.get(fieldId);
    if (field && answerOf(field) !== null && same(answerOf(field), session.written.get(fieldId))) {
      // An LLM answer kept as is becomes a remembered answer; a remembered one gets one more use.
      confirm.push(plan.llmRecord ? { ...plan.llmRecord, value: answerOf(field) } : { id, confirm: true });
      session.confirmed.add(id);
    }
  }
  send(confirm);
}

let timer = null;
function onUserEvent(event) {
  if (!event.isTrusted || !session) return;
  const button = event.type === "click" ? event.target?.closest?.('button, [role="button"], input[type="submit"], a') : null;
  const text = button ? String(button.value || button.textContent || button.getAttribute("aria-label") || "").trim() : "";
  if (event.type === "submit" || (button && MOVE_ON.test(text))) {
    clearTimeout(timer);
    check();
    confirmRemembered();
    return;
  }
  clearTimeout(timer);
  timer = setTimeout(check, 900);
}

// Called at the end of a fill. `entries`: the plan entries the fill went through.
export function startLearning({ entries, company, host }) {
  const planned = new Map();
  const written = new Map();
  for (const e of entries) {
    if (!e.field?.fieldId) continue;
    planned.set(e.field.fieldId, { source: e.source, written: e.written === true, memoryId: e.memoryId, override: e.note === "memory-correction", llmRecord: e.llmRecord ?? null });
  }
  const before = snapshot();
  for (const [id, value] of before) if (planned.has(id)) written.set(id, value);
  const fresh = !session;
  session = { before, planned, written, company, host, confirmed: session?.confirmed ?? new Set() };
  if (!fresh) return;
  for (const type of ["change", "input", "click", "keyup", "submit"]) document.addEventListener(type, onUserEvent, true);
}

// "Retenir cette page": every answered question the rules do not cover, plus the corrections.
export async function learnPage({ company, host }) {
  const fields = extractFields(document);
  const records = collect({ fields, before: session?.before ?? new Map(), planned: session?.planned ?? new Map(), company, host, all: true });
  const saved = await send(records);
  if (session) for (const f of fields) session.before.set(f.fieldId, answerOf(f));
  return { saved: saved || 0, seen: records.length };
}
