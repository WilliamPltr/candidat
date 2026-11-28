// Answer memory: what the candidate answered to questions the profile and the rules do not cover
// ("Which office is your first choice?", "Your level in Python"), kept to answer them again.
// Pure functions, shared by the content script (lookup, learning) and the options page.
//
// Lookup: exact question, then Dice similarity on significant words, then intent (one id per
// meaning however it is worded). Sensitive questions only word for word; refused when two answers
// are close, when a negation or a number differs, or when a short question changed its subject.
// A learned value must fit the field it goes to.
import { normalizeText } from "./normalize.js";

export const MEMORY_KEY = "answerMemory";
export const MEMORY_VERSION = 1;

const FUZZY_MIN = 0.75;
const SENSITIVE_MIN = 0.95;
const LONG_MIN = 0.9; // essays: almost the same question, or nothing
const INTENT_SCORE = 0.7;
const AMBIGUITY = 0.05;

// Words that carry no meaning of their own in a question (English and French).
const STOP = new Set(("a an the of to in on at for by with from and or is are be been was were do does did have has had " +
  "you your yours we our us i me my it its this that these those which what who whom when where why how if any " +
  "please kindly select choose enter provide indicate specify state list tell describe answer below above following " +
  "would will can could should may might shall must currently current ever also yet as so than then there here " +
  "le la les l un une des de du d au aux a et ou est sont etes etre avez avoir vous votre vos nous notre nos je " +
  "mon ma mes ce cet cette ces qui que quoi quel quelle quels quelles quand ou comment pourquoi si en dans sur pour par " +
  "avec sans merci veuillez indiquez indiquer precisez preciser selectionnez choisissez renseignez " +
  "required obligatoire optional facultatif").split(/\s+/));

const NEGATION = /\b(not|never|no longer|cannot|can t|don t|do not|doesn t|isn t|aren t|won t|unable|without|nor|pas|jamais|ne|n|aucun|aucune|sans)\b/;

// Kinds of field an answer can travel between.
export function family(kind) {
  if (["select", "radio", "listbox", "combobox"].includes(kind)) return "choice";
  if (kind === "checkboxes") return "multi";
  if (kind === "textarea") return "long";
  if (kind === "date") return "date";
  if (["text", "email", "tel", "number", "search", "url"].includes(kind)) return "text";
  return null;
}

// Questions about who the candidate is: only ever answered again for the very same question.
const SENSITIVE = [
  ["gender", /\b(gender|sex|genre|sexe|pronouns?|transgender)\b/],
  ["ethnicity", /\b(race|racial|ethnic\w*|hispanic|latin[oax]|origine ethnique)\b/],
  ["disability", /\b(disabilit\w*|handicap\w*|impairment|rqth)\b/],
  ["veteran", /\b(veteran|military|armed forces|militaire)\b/],
  ["orientation", /\b(sexual orientation|lgbt\w*|orientation sexuelle)\b/],
  ["religion", /\b(religio\w*|belief|caste)\b/],
  ["health", /\b(health|medical|pregnan\w*|sante|medicale?)\b/],
  ["criminal", /\b(criminal|convicted|conviction|offen[cs]e|casier judiciaire|condamn\w*)\b/],
];
export function sensitiveCategory(question) {
  return SENSITIVE.find(([, re]) => re.test(question))?.[0] ?? null;
}

// One id per meaning, however the question is worded. A record found by intent is shown "to check".
// English and French.
const INTENTS = [
  ["sponsorship", /\b(require|need|requiring|needing|necessite|besoin)\b.*\b(sponsor\w*|visa|work permit|permis de travail)\b|\b(sponsor\w*|visa)\b.*\b(now or in the future|require|need)\b/],
  ["work_auth", /\b(authori[sz]ed|authori[sz]ation|eligible|eligibility|legally (able|entitled)|right to work|legally work|autorise\w*|droit de travailler|autorisation de travail)\b/],
  ["relocate", /\b(relocat\w*|demenag\w*|mobilite geographique)\b/],
  ["onsite", /\b(on ?site|in (the )?office|in person|hybrid|commut\w*|presentiel|sur site|au bureau)\b/],
  ["remote", /\b(remote|teletravail|a distance)\b/],
  ["travel", /\b(willing|able|prepared|pret|disponible)\b.*\b(travel|voyager|deplacements?)\b|\btravel (requirements?|up to)\b/],
  ["background_check", /\b(background (check|screening|investigation)|drug (test|screen)|verification des antecedents)\b/],
  ["clearance", /\b(security clearance|habilitation)\b/],
  ["non_compete", /\b(non ?compete|non ?solicit\w*|restrictive covenant|clause de non concurrence)\b/],
  ["notice", /\b(notice period|preavis)\b/],
  ["start_date", /\b(earliest (start|available|possible) date|when (can|could|would) you (start|begin|join)|available to (start|begin)|date de debut|disponible a partir)\b/],
  ["salary", /\b(salary|compensation|pay|wage|remuneration|pretentions? salariales?|salaire)\b/],
  ["duration", /\b(how long|duration|length|duree)\b.*\b(internship|placement|stage|alternance)\b|\b(internship|stage) (duration|length)\b/],
  ["full_time", /\b(full ?time|temps plein|part ?time|temps partiel)\b/],
  ["weekends", /\b(weekends?|overtime|evenings?|heures supplementaires|week end)\b/],
  ["drivers_license", /\b(driver ?s? licen[cs]e|driving licen[cs]e|permis (de conduire|b))\b/],
  ["over_18", /\b(at least|over|older than|above|plus de) (the age of )?18\b|\b18 (years|ans)\b|\blegal (working )?age\b|\bmajeur\w*\b/],
  ["office_choice", /\b(office|location|bureau|site|city|ville)\b.*\b(prefer\w*|choice|top|first|first choice|preference|souhait\w*|choix)\b|\b(prefer\w*|preference|choix)\b.*\b(office|location|bureau|ville)\b/],
  ["division_choice", /\b(division|business (area|unit|line)|department|desk|team|metier|pole)\b.*\b(prefer\w*|interest\w*|choice|first|souhait\w*|choix)\b/],
  ["english", /\b(english|anglais)\b.*\b(level|fluen\w*|proficien\w*|niveau|maitrise)\b|\b(level|fluen\w*|proficien\w*|niveau)\b.*\b(english|anglais)\b/],
  ["french", /\b(french|francais)\b.*\b(level|fluen\w*|proficien\w*|niveau|maitrise)\b|\b(level|fluen\w*|proficien\w*|niveau)\b.*\b(french|francais)\b/],
  ["volunteering", /\b(volunteer\w*|benevol\w*|associati\w*|charit\w*)\b/],
  ["leadership", /\b(leadership|leader|captain|president|responsabilites associatives)\b/],
  ["student_status", /\b(currently|presently|actuellement)\b.*\b(enrolled|student|studying|etudiant|inscrit)\b/],
  ["graduation", /\b(graduat\w*|diplomation|date d obtention|fin d etudes)\b/],
  ["gap_year", /\b(gap year|cesure)\b/],
];
// "Your level in Python", "experience with Excel": one intent per skill.
const SKILL_LEVEL = /\b(?:level|proficiency|proficient|experience|expertise|familiarity|knowledge|skills?|rate|rating|niveau|maitrise|connaissances?|competences?)\b.*?\b(?:in|with|of|en|de|du|sur)\s+(?:the\s+)?([a-z0-9+#.]+(?:\s[a-z0-9+#.]+)?)\s*$/;

export function intentOf(question) {
  const skill = SKILL_LEVEL.exec(question);
  if (skill && !["english", "anglais", "french", "francais"].includes(skill[1])) return `skill:${skill[1]}`;
  return INTENTS.find(([, re]) => re.test(question))?.[0] ?? null;
}

const tokens = (q) => q.replace(/\{company\}/g, " company ").split(" ").filter((w) => w && !STOP.has(w) && !/^\d+$/.test(w));
const numbers = (q) => (q.match(/\b\d+\b/g) ?? []).join(" ");

// Dice coefficient on significant words.
export function similarity(a, b) {
  const x = new Set(tokens(a)), y = new Set(tokens(b));
  if (!x.size || !y.size) return 0;
  let shared = 0;
  for (const w of x) if (y.has(w)) shared++;
  return (2 * shared) / (x.size + y.size);
}

// A short question with one subject swapped for another is another question
// ("Level in Python" / "Level in Java"), whatever the score says.
function subjectSwapped(a, b) {
  const x = new Set(tokens(a)), y = new Set(tokens(b));
  if (Math.min(x.size, y.size) > 5) return false;
  return [...x].some((w) => !y.has(w)) && [...y].some((w) => !x.has(w));
}

const agree = (a, b) => NEGATION.test(a) === NEGATION.test(b) && numbers(a) === numbers(b);

// Labels that say nothing about the question on their own.
const GENERIC = /^(please specify|specify|other|autre|details?|comments?|commentaires?|answer|response|reponse|select|choose|yes|no|oui|non|n a|na|none|value|text|input|field|question|if yes.*|if so.*|si oui.*|precisez|description)$/;
// Never kept: secrets, one-time codes, signatures, today's date, payment and identity numbers.
const NEVER = /\b(password|mot de passe|passcode|captcha|verification code|one time|otp|security code|code de verification|signature|signez|initials|initiales|today s date|date du jour|todays date|card number|iban|bic|swift|social security|ssn|national insurance|numero de securite sociale|passport number|numero de passeport)\b/;

// The memory key of a question: normalized label, with the company as {company}.
export function questionKey(field, templated) {
  const label = normalizeText(field.label);
  if (!label) return null;
  return templated ?? label;
}

// Can this field's answer be kept? `value`: what the page holds.
// `short`: a one-word label is fine (a correction, kept for its site only).
export function learnable(field, question, value, { short = false } = {}) {
  const fam = family(field.kind);
  if (!fam || !question) return false;
  if (GENERIC.test(question) || !short && tokens(question).length < 2 && question.length < 12) return false;
  if (NEVER.test(question)) return false;
  if (value === null || value === undefined) return false;
  const text = Array.isArray(value) ? value.join(" ") : String(value);
  if (!text.trim()) return false;
  if (fam === "long" ? text.length > 6000 : text.length > 300) return false;
  // A number that looks like a card or an account: never.
  if (/\b\d{13,19}\b/.test(text.replace(/[\s-]/g, ""))) return false;
  return true;
}

// The value suits the field it would go to.
export function compatible(field, record) {
  const target = family(field.kind);
  if (!target || !record) return false;
  const value = record.value;
  const text = Array.isArray(value) ? value.join(", ") : String(value ?? "");
  if (!text) return false;
  if (target === "long") return record.family === "long" || text.length > 40;
  if (target === "multi") return record.family === "multi" || record.family === "choice";
  if (record.family === "long" && target !== "long") return false;
  if (target === "date" || /\b(date|when|quand)\b/.test(normalizeText(field.label))) {
    if (/^(yes|no|oui|non)$/i.test(text.trim())) return false;
  }
  if (field.kind === "number" && !/\d/.test(text)) return false;
  if (field.kind === "email" && !text.includes("@")) return false;
  if (target === "choice" && text.length > 120) return false;
  return true;
}

// Best record for a field, or null. `question`: the field's key (questionKey). `host`: the page's
// host, for corrections kept for one site only.
// Returns { record, score, how: "exact" | "similar" | "intent" }.
export function lookup(records, field, question, { host = null, onlyOverrides = false } = {}) {
  if (!question || !records?.length) return null;
  const sensitive = sensitiveCategory(question);
  const intent = intentOf(question);
  const target = family(field.kind);
  const scored = [];
  for (const record of records) {
    if (!record || record.disabled) continue;
    if (onlyOverrides ? !(record.override && record.host === host) : record.override && record.host !== host) continue;
    if (!compatible(field, record)) continue;
    // An essay answers an essay; a short answer never fills an essay box.
    if ((target === "long") !== (record.family === "long")) continue;
    let score = 0, how = null;
    if (record.q === question) {
      score = 1;
      how = "exact";
    } else if (!onlyOverrides) {
      const s = similarity(record.q, question);
      const min = sensitive || sensitiveCategory(record.q) ? SENSITIVE_MIN : target === "long" ? LONG_MIN : FUZZY_MIN;
      if (s >= min && agree(record.q, question) && !subjectSwapped(record.q, question)) {
        score = s;
        how = "similar";
      } else if (intent && record.intent === intent && !sensitive && target !== "long" && agree(record.q, question)) {
        score = INTENT_SCORE;
        how = "intent";
      }
    }
    if (how) scored.push({ record, score, how });
  }
  if (!scored.length) return null;
  // Corrections for this site first, then the best score, the most used, the latest.
  scored.sort((a, b) => (b.record.override === true) - (a.record.override === true) || b.score - a.score
    || (b.record.uses ?? 0) - (a.record.uses ?? 0) || String(b.record.updatedAt).localeCompare(String(a.record.updatedAt)));
  const [best, ...rest] = scored;
  // Two close candidates with different answers: no guess.
  const sameValue = (r) => normalizeText([].concat(r.value).join(" ")) === normalizeText([].concat(best.record.value).join(" "));
  if (best.how !== "exact" && rest.some((c) => best.score - c.score < AMBIGUITY && !sameValue(c.record))) return null;
  return best;
}

// A record for a question just answered. Same question and family as an existing record: updated.
export function makeRecord({ field, question, value, host, company, override = false, now = new Date().toISOString() }) {
  const fam = family(field.kind);
  return {
    id: `${fam}:${override ? `${host}:` : ""}${question}`,
    q: question,
    label: String(field.label ?? "").slice(0, 300),
    family: fam,
    value,
    intent: intentOf(question),
    sensitive: sensitiveCategory(question),
    options: field.options?.length ? field.options.slice(0, 40) : null,
    host,
    company: company ?? null,
    override,
    uses: 0,
    createdAt: now,
    updatedAt: now,
  };
}

// Stored shape: { version, records: { id: record } }.
export function normalizeMemory(input) {
  const records = {};
  const source = input && typeof input === "object" && input.records && typeof input.records === "object" ? input.records : {};
  for (const [id, r] of Object.entries(source)) {
    if (!r || typeof r !== "object" || typeof r.q !== "string" || !r.family) continue;
    const value = Array.isArray(r.value) ? r.value.map(String) : typeof r.value === "string" ? r.value : null;
    if (value === null) continue;
    records[id] = { ...r, value, uses: Number(r.uses) || 0, override: r.override === true };
  }
  return { version: MEMORY_VERSION, records };
}

// Merge new answers into the stored memory. Returns the number of records added or changed.
export function mergeRecords(memory, incoming, now = new Date().toISOString()) {
  let changed = 0;
  for (const rec of incoming) {
    if (!rec?.id) continue;
    const old = memory.records[rec.id];
    if (rec.confirm) {
      if (old) {
        old.uses = (old.uses ?? 0) + 1;
        old.lastUsedAt = now;
        changed++;
      }
      continue;
    }
    const same = old && JSON.stringify(old.value) === JSON.stringify(rec.value);
    memory.records[rec.id] = { ...(old ?? {}), ...rec, uses: (old?.uses ?? 0) + (same ? 1 : 0),
      createdAt: old?.createdAt ?? rec.createdAt ?? now, updatedAt: now };
    changed++;
  }
  return changed;
}
