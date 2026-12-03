// Matching pipeline, phase 2 (no cache, no LLM yet):
//   autocomplete attribute -> input type -> label rules -> unknown.
// Produces one plan entry per field: what to write, and with which status.
import { coreName, templateQuestion, renderAnswer } from "./company.js";
import { lookup as memoryLookup } from "../shared/memory.js";
import { normalizeText } from "../shared/normalize.js";
import { getByKey, isMissing } from "../shared/profile-path.js";
import { matchAutocomplete, matchRule } from "./rules.js";
import { availabilityAnswer, fullTimeAnswer } from "./availability.js";
import { samePhone } from "../shared/phone.js";

// Generic questions whose answer depends on the job's country, stored per region in the profile.
const REGIONAL = {
  "answers.workAuthorization": "answers.workAuthorization",
  "answers.requiresSponsorship": "answers.requiresSponsorship",
};
const REGIONS = ["EU", "UK", "Switzerland", "US", "Other"];

// Value for `key`; regional keys fall back on the job region, or on the answer shared by every region.
// `inferred` is true when the job region was guessed from the page (the user must check it).
const LEVELS = {
  // Portal levels -> accepted synonyms, best first. CEFR codes are used when the label is unusual.
  native: ["native", "mother tongue", "langue maternelle", "natif", "bilingual", "bilingue", "c2"],
  fluent: ["fluent", "advanced", "proficient", "courant", "avance", "full professional", "c1"],
  intermediate: ["intermediate", "conversational", "working", "professional working", "b2", "b1", "intermediaire"],
  beginner: ["beginner", "basic", "elementary", "notions", "debutant", "a2", "a1"],
};

// Option candidates for a language level. The CEFR code decides when present (B2 -> Intermediate
// even if the profile's word is "Proficient"), then the profile's own word.
// A native speaker takes the highest level a list offers when it has no "native" option.
const withFallback = (family) => (family === LEVELS.native ? [...LEVELS.native, ...LEVELS.fluent] : family);
function levelCandidates(level, cefr) {
  const code = isMissing(cefr) ? null : normalizeText(cefr);
  const byCefr = code ? Object.values(LEVELS).find((syn) => syn.includes(code)) : null;
  if (byCefr) return [code, ...withFallback(byCefr)];
  const word = isMissing(level) ? null : normalizeText(level);
  const family = word ? Object.values(LEVELS).find((syn) => syn.includes(word)) : null;
  return [...(word ? [word] : []), ...(family ? withFallback(family) : [])];
}

// Scales of level (languages, programming languages, tools): every option gets a rank from 0 (none)
// to 4 (expert, native), the profile's level too, and the list's highest option not above the
// profile's is chosen. "Advanced" -> "Full Proficiency" in No Experience / Basic / Intermediate / Full
// Proficiency, "Advanced" in Beginner / Intermediate / Advanced / Expert, "Intermediate" in
// Basic / Intermediate / Expert (expert is above advanced).
const RANKS = [
  [0, /^(no|none|nil|aucun|aucune|jamais|never|not at all|n a)$|\b(no|without) (experience|knowledge|proficiency|skills?)\b|\bnot (familiar|used|applicable)\b|\bpas de (connaissance|pratique)|\baucune (connaissance|experience|notion)/],
  [4, /\b(expert|experts|native|mother tongue|bilingual|mastery|langue maternelle|natif|native or bilingual|c2)\b/],
  [3, /\bfull (professional )?proficiency\b|\bfull professional\b|\bvery good\b|\bexcellent\b|\bhighly (proficient|skilled)\b/],
  [1, /\b(basic|beginner|beginners|elementary|limited|novice|notions?|debutant|debutante|familiar|some knowledge|awareness|a1|a2|scolaire)\b/],
  [2, /\b(intermediate|intermediaire|working|conversational|moderate|competent|good|bon|bonne|b1|b2|operationnel|operational)\b/],
  [3, /\b(advanced|proficient|proficiency|fluent|strong|courant|avance|avancee|c1|high|skilled|maitrise)\b/],
];
export function levelRank(text) {
  const t = normalizeText(text);
  if (!t) return null;
  for (const [rank, re] of RANKS) if (re.test(t)) return rank;
  return null;
}
const CEFR_RANK = { a1: 1, a2: 1, b1: 2, b2: 2, c1: 3, c2: 4 };
// The profile's level as a rank: its CEFR code first, then its word.
export function profileRank(level, cefr) {
  const code = isMissing(cefr) ? null : normalizeText(cefr);
  if (code && code in CEFR_RANK) return CEFR_RANK[code];
  return isMissing(level) ? null : levelRank(level);
}
// Index of the option for `target` on a scale, or -1 when the options are not a scale. Plain numbers
// ("1" to "5") are read as an evenly spaced scale.
export function scaleOption(texts, target, candidates = []) {
  if (target === null || target === undefined) return -1;
  let ranks = texts.map((t) => levelRank(t));
  const ranked = ranks.filter((r) => r !== null);
  if (new Set(ranked).size < 2) {
    const numbers = texts.map((t) => (/^\s*\d+\s*$/.test(t) ? Number(t) : null));
    const values = numbers.filter((n) => n !== null);
    if (values.length < 3 || values.length < texts.filter((t) => normalizeText(t)).length - 1) return -1;
    const min = Math.min(...values);
    const max = Math.max(...values);
    const wanted = min + Math.round((target / 4) * (max - min));
    return numbers.indexOf(wanted);
  }
  const top = Math.max(-1, ...ranks.filter((r) => r !== null && r <= target));
  if (top < 0) return -1;
  // Several options at that rank ("Avancé" and "Courant"): the profile's own word, else the later one
  // (lists go up).
  const ties = ranks.map((r, i) => (r === top ? i : -1)).filter((i) => i >= 0);
  for (const c of candidates.map(normalizeText)) {
    const hit = ties.find((i) => normalizeText(texts[i]) === c);
    if (hit !== undefined) return hit;
  }
  return ties.at(-1);
}

// Company named in "Have you previously been employed by <Company>?", compared with the experiences.
function previouslyEmployed(profile, label) {
  const m = /\b(?:by|for|at|with|chez|pour|par)\s+(.+?)(?:\?|$| in | as | before)/i.exec(label);
  // "for us", "this company", "a former employee": the company of the page.
  const self = !m || /^(us|this (company|firm)|our (company|firm)|the company)\b/i.test(m[1].trim());
  if (self && !pageCompany) return null;
  const company = (self ? coreName(pageCompany.name) : normalizeText(m[1])).replace(/\b(group|groupe|sa|inc|plc|llc|ltd|cib|bank|banque|and|its|affiliates|subsidiaries)\b/g, "").trim();
  if (!company) return null;
  // "Are you currently employed by X?" only looks at the current positions.
  const current = /\b(currently|presently)\b/i.test(label);
  const past = (getByKey(profile, "experience") ?? []).filter((e) => !current || e.current).map((e) => normalizeText(e.company ?? ""));
  return past.some((c) => c && (c.includes(company) || company.includes(c.split(" ")[0])));
}

// "Undergraduate" / "Graduate" from the degree's wording.
function studyLevel(profile, prefix) {
  const text = normalizeText(["degree", "officialTitle", "level"].map((k) => getByKey(profile, `${prefix}.${k}`)).filter((v) => !isMissing(v)).join(" "));
  if (/\b(master|msc|mba|phd|doctor|doctorat|mastere|bac 5|bac 6|bac 8)\b/.test(text)) return ["Graduate", "Postgraduate", "Master", "Masters"];
  if (/\b(bachelor|licence|bsc|bba|undergraduate|associate|bac 3|bac 4)\b/.test(text)) return ["Undergraduate", "Bachelor", "Bachelors", "Licence"];
  return null;
}

// Degree wordings portals use as options: "Bachelor of Science" -> BSc, BS...
const DEGREE_FORMS = [
  [/\bbachelor of science\b|\bbsc\b|^b s$/, ["BSc", "BS", "B.Sc.", "B.S.", "Bachelor of Science"]],
  [/\bbachelor of arts\b/, ["BA", "Bachelor of Arts"]],
  [/\bbachelor of business\b/, ["BBA"]],
  [/\bbachelor of engineering\b/, ["BEng", "BE"]],
  [/\bmaster of science\b|\bmsc\b|^m s$/, ["MSc", "MS", "M.S.", "Master of Science"]],
  [/\bmaster of arts\b/, ["MA"]],
  [/\bmaster in management\b|\bgrande ecole\b/, ["Grande Ecole de Commerce", "MSc", "Master"]],
  [/\bmba\b/, ["MBA"]],
  [/\bphd\b|\bdoctor/, ["PhD", "Doktor", "Dphil"]],
  [/\bbachelor\b/, ["Bachelor", "BSc", "BA"]],
  [/\bmaster\b/, ["Master", "MSc", "MA"]],
];
// The candidate's own order comes first ("BEng Hons", "BEng", "BSc Hons", "BSc"), then the wordings.
// School lists: the school's own name, then its other names, then (current studies) the partner
// school of a joint degree when the school itself is not listed. Options holding an excluded word
// ("Alpha Lyon" for AlphaPolytechnique) are never picked.
const tagsOf = (v) => (Array.isArray(v) ? v : isMissing(v) ? [] : [v]).filter((x) => !isMissing(x)).map(String);
function schoolChoice(profile, key) {
  const m = /^(education\[(\d+)\])\.(school|jointSchool)$/.exec(key);
  if (!m) return null;
  const entry = getByKey(profile, m[1]) ?? {};
  const joint = [...tagsOf(entry.jointSchool), ...tagsOf(entry.jointSchoolAliases)];
  // "Alpha & Beta Business School": "Alpha" on its own too (the partner part comes later).
  const parts = tagsOf(entry.school).flatMap((s) => s.split(/\s+(?:&|\/|\+|and|et)\s+/)).filter((s) => !joint.some((j) => normalizeText(j) === normalizeText(s)));
  const own = [...tagsOf(entry.school), ...parts, ...tagsOf(entry.schoolAliases)];
  // Each school is the other's fallback: the fill never picks the same school for both blocks.
  const candidates = m[3] === "jointSchool" ? [...joint, ...own] : [...own, ...(m[2] === "0" ? joint : [])];
  // "Other" last: a list that knows none of the school's names (a US list for a French school).
  return { candidates: [...new Set([...candidates, "Other", "Autre"])], exclude: tagsOf(entry.schoolExcludes).map(normalizeText) };
}
export const excluded = (text, words) => (words ?? []).some((w) => w && new RegExp(`(^| )${w}( |$)`).test(normalizeText(text)));

function degreeCandidates(profile, prefix) {
  const prefs = getByKey(profile, `${prefix}.degreePreferences`);
  const texts = ["degree", "officialTitle"].map((k) => getByKey(profile, `${prefix}.${k}`)).filter((v) => !isMissing(v));
  const forms = DEGREE_FORMS.filter(([re]) => texts.some((t) => re.test(normalizeText(t)))).flatMap(([, f]) => f);
  // Lists of degree levels ("Bachelor", "Master 1", "Licence"): the family of the degree, last.
  const family = texts.map(normalizeText).join(" ");
  const levels = /\bbachelor|\bbsc\b|\bbeng\b|\bbba\b/.test(family) ? ["Bachelor", "Bachelors", "Bachelor's", "Bachelor’s", "Undergraduate", "Licence", "License"]
    : /\bmaster|\bmsc\b|\bmba\b/.test(family) ? ["Master", "Masters", "Master's", "Master’s", "Graduate", "Master 2", "Mastère"] : [];
  return [...(Array.isArray(prefs) ? prefs : []), ...texts, ...forms, ...levels];
}

// "4.0 / 4.0" -> "GPA 4.0 /4", "4.0". A grade on another scale (15/20) is not converted.
function gpaCandidates(raw, label) {
  const m = /(\d+(?:[.,]\d+)?)\s*(?:\/\s*(\d+(?:[.,]\d+)?))?/.exec(String(raw));
  if (!m) return [String(raw)];
  const x = m[1].replace(",", ".");
  const scale = m[2] ? Number(m[2].replace(",", ".")) : null;
  const asked = /\b4 0 scale\b|\bout of 4\b|\/ ?4\b/.test(normalizeText(label)) ? 4 : null;
  if (asked && scale && scale !== asked) return [];
  const s = scale ?? asked ?? 4;
  return [`GPA ${x} /${s}`, `${x}/${s}`, `${x} / ${s}`, x];
}

// The scale of a grade: "4.0 / 4.0" -> GPA, "16/20" -> 0 to 20...
function gpaScaleCandidates(gpa) {
  const m = /\/\s*(\d+(?:[.,]\d+)?)/.exec(String(gpa ?? ""));
  if (!m) return null;
  const s = Number(m[1].replace(",", "."));
  if (s === 4) return ["GPA", "Numeric scale out of 4", "out of 4", "4.0"];
  if (s === 20) return ["0.0 to 20.0", "0 to 20", "out of 20", "/20"];
  if (s === 10) return ["0.0 to 10.0", "0 to 10", "out of 10"];
  if (s === 100) return ["0 - 100 score", "Percentage", "out of 100"];
  if (s === 7) return ["Numeric scale out of 7", "out of 7"];
  return [`out of ${s}`];
}

// Broad fields of study ("Most Relevant Field of Study": Economics, Math, Finance...) for a subject.
const FIELD_FAMILIES = [
  [/\b(data science|computer|informatique|software|artificial intelligence|machine learning|ia|ai)\b/, ["Computer Science/Tech", "Computer Science", "Technology", "Math", "Science"]],
  [/\b(math\w*|statisti\w*|actuar\w*)\b/, ["Math", "Mathematics", "Science"]],
  [/\b(finance|financial|banking)\b/, ["Finance", "Business/Management", "Economics"]],
  [/\b(econom\w*|econometrics)\b/, ["Economics"]],
  [/\b(management|business|marketing|commerce|gestion)\b/, ["Business/Management", "Business"]],
  [/\b(engineering|ingenieur|ingenierie)\b/, ["Engineering"]],
  [/\b(accounting|accountancy|comptabilite)\b/, ["Accountancy", "Accounting"]],
];

// One speciality of a double field: "Data Science & Finance" -> part 1 "Data Science", part 2 "Finance".
function fieldPart(value, part) {
  if (isMissing(value)) return null;
  const parts = String(value).split(/\s*(?:&|\+|\/|,|\band\b|\bet\b)\s*/).filter(Boolean);
  return part ? parts[part - 1] ?? null : value;
}

// A subject containing "Finance" is not necessarily the candidate's subject ("Analytical
// Finance", "Construction Finance Management"). Catalogue codes do not change a subject.
export function exactStudyChoice(text, candidates) {
  const subject = value => normalizeText(String(value).replace(/^\s*\d{2}\.\d{4}\s*[-–:]?\s*/, ""));
  return candidates.some(c => subject(c) === subject(text));
}

// Index of the option to choose. Sources never get a traceable option, schools never an excluded one.
export function chooseOption(texts, { key, candidates, boolean, ordered, exclude, scale = null }) {
  // A level on a scale: by rank, unless the list holds CEFR codes (B1 and B2 share a rank).
  if (scale !== null && !texts.some((t) => /^[abc][12]\b/i.test(String(t ?? "").trim()))) {
    const index = scaleOption(texts.map((o) => (excluded(o, exclude) ? "" : o)), scale, candidates);
    if (index >= 0) return index;
  }
  const options = key === "answers.howDidYouHear"
    ? texts.map((o) => (TRACEABLE_SOURCE.test(normalizeText(o)) || /\b(university|college|campus|school)\b/.test(normalizeText(o)) && !candidates.some(c => /\b(university|college|campus|school)\b/.test(normalizeText(c))) ? "" : o))
    : texts.map((o) => (excluded(o, exclude) ? "" : o));
  if (key === "answers.selfFundRelocation" && candidates.some(c => /^(no|non)$/i.test(c))) {
    options.forEach((o, i) => { if (/\bonly\b.*\bremote\b|\bremote internships only\b/i.test(o)) options[i] = ""; });
  }
  if (/^education\[\d+\]\.(field|jointField)$/.test(key)) {
    return candidates.reduce((found, candidate) => found >= 0 ? found : options.findIndex(o => o && exactStudyChoice(o, [candidate])), -1);
  }
  return ordered
    ? candidates.reduce((found, c) => (found >= 0 ? found : pickOption(options, [c], false, true)), -1)
    : pickOption(options, candidates, boolean);
}

// Wordings portals use for self-identification answers, best first.
const SELF_ID_FORMS = {
  male: ["Male", "Man", "Homme", "Masculin", "M"],
  female: ["Female", "Woman", "Femme", "Féminin", "F"],
  "cisgender man": ["Cisgender man", "Cis man", "Man", "Male", "Homme cisgenre", "Homme"],
  "cisgender woman": ["Cisgender woman", "Cis woman", "Woman", "Female", "Femme"],
  heterosexual: ["Heterosexual or straight", "Heterosexual/Straight", "Heterosexual", "Straight", "Hétérosexuel"],
  "he him": ["He/Him/His", "He/Him", "He", "Il"],
};
// Ethnicity preferences -> option wordings (UK: "Mixed - White and Black Caribbean"; US: "Two or More Races").
const ETHNICITY_FORMS = [
  [/\bwhite\b.*\bblack caribbean\b|\bblack caribbean\b.*\bwhite\b/, ["White and Black Caribbean", "Mixed - White and Black Caribbean", "Mixed White and Black Caribbean", "Mixed: White and Black Caribbean"]],
  [/\bwhite\b.*\bblack\b|\bblack\b.*\bwhite\b/, ["White and Black", "Mixed - White and Black African", "White and Black African", "Two or More Races", "Two or more races", "Mixed", "Multiracial", "Multiple ethnic groups", "Métis"]],
  [/^white$/, ["White", "White (not Hispanic or Latino)", "White - British", "White - Other", "Caucasian", "Blanc"]],
];
function ethnicityCandidates(preferences) {
  return (preferences ?? []).flatMap((pref) => {
    const p = normalizeText(pref);
    const forms = ETHNICITY_FORMS.find(([re]) => re.test(p))?.[1] ?? [];
    return [pref, ...forms];
  });
}

// Secondary education: the profile entry of the baccalauréat (or another end-of-school diploma).
// "Bac+4" is a higher-education level, not the baccalauréat itself.
const SECONDARY = /\b(baccalaureat|high school|lycee|a levels?|abitur|matura|secondary)\b|\bbac\b(?! \d)/;
function secondaryEntry(profile) {
  return (getByKey(profile, "education") ?? []).find((e) => SECONDARY.test(normalizeText(`${e.level ?? ""} ${e.degree ?? ""}`)));
}

// Portals list education systems by nationality: "French", "British"...
const DEMONYMS = {
  france: "French", "united kingdom": "British", germany: "German", spain: "Spanish", italy: "Italian", switzerland: "Swiss",
  belgium: "Belgian", netherlands: "Dutch", portugal: "Portuguese", ireland: "Irish", "united states": "American",
  canada: "Canadian", china: "Chinese", "hong kong": "Hong Kong", india: "Indian", japan: "Japanese", singapore: "Singaporean",
  morocco: "Moroccan", lebanon: "Lebanese", poland: "Polish", greece: "Greek", sweden: "Swedish",
};

// French baccalauréat series: the one given in the profile, else the closest from the subjects (to
// check, there are no series since the 2021 reform). Mathematics as a speciality counts as S.
const SERIES_NAMES = { S: ["S", "Scientifique", "Scientific", "Science"], ES: ["ES", "Economique et social", "Economics and social"], L: ["L", "Litteraire", "Literary"] };
function bacTrack(entry) {
  const given = isMissing(entry.series) ? null : String(entry.series).trim().toUpperCase();
  if (given) return { value: [...(SERIES_NAMES[given] ?? [entry.series]), "Other", "Autre"], inferred: false };
  const subjects = normalizeText(`${entry.field ?? ""} ${entry.degree ?? ""}`);
  const track = /\b(math\w*|physique|svt|sciences de la vie|sciences de l ingenieur|chimie)\b/.test(subjects) ? "S"
    : /\b(sciences economiques|economi|ses)\b/.test(subjects) ? "ES"
      : /\b(litter|philosophie|langues|humanites)\b/.test(subjects) ? "L" : null;
  return { value: track ? [...SERIES_NAMES[track], "Other", "Autre"] : null, inferred: true, note: "closest-series" };
}

// Grade bands ("Baccalauréat - 16", "8 or less"): the highest band not above the score.
function gradeBand(entry, options) {
  const m = /(\d+(?:[.,]\d+)?)\s*\/\s*(\d+)/.exec(entry.gpa ?? "");
  if (!m) return null;
  const score = Number(m[1].replace(",", "."));
  let best = null;
  for (const option of options ?? []) {
    const n = /(\d+(?:[.,]\d+)?)(?!.*\d)/.exec(option);
    if (!n) continue;
    const band = Number(n[1].replace(",", "."));
    if (band <= Number(m[2]) && band <= score && (!best || band > best.band)) best = { band, option };
  }
  return best ? [best.option] : null;
}

// Skills as catalogues word them, French ones included (BNP Paribas): tried before the profile's
// own words. The parts of a skill come next ("Python (pandas, NumPy)" -> "Python", "pandas"...).
const SKILL_SYNONYMS = [
  [/\bmachine learning\b/, ["Apprentissage machine", "Apprentissage automatique", "Machine Learning"]],
  [/\bdeep learning\b/, ["Apprentissage profond", "Deep Learning"]],
  [/\b(llm|llms|large language models?)\b/, ["Grand modèle de langage", "Large Language Models", "LLM"]],
  [/\b(vba|visual basic)\b/, ["Visual Basic for Applications", "VBA"]],
  [/^r$/, ["Langage de programmation R", "R programming", "R"]],
  [/\bexcel\b/, ["Microsoft Excel", "Excel"]],
  [/\bbloomberg\b/, ["Bloomberg"]],
  [/\bpython\b/, ["Python", "Programmation en Python"]],
  [/\bsql\b/, ["SQL"]],
  [/\b(nlp|natural language processing)\b/, ["Traitement automatique du langage naturel", "Natural Language Processing"]],
  [/\b(artificial intelligence|ai)\b/, ["Intelligence artificielle", "Artificial Intelligence"]],
  [/\bdata analysis\b/, ["Analyse de données", "Data Analysis"]],
  [/\bfinancial analysis\b/, ["Analyse financière", "Financial Analysis"]],
  [/\bstatistics?\b/, ["Statistiques", "Statistics"]],
];
export function skillTerms(skill) {
  const text = String(skill);
  const parts = [text, ...text.split(/[(),/]/)].map((s) => s.trim()).filter(Boolean);
  const terms = [];
  for (const part of parts) {
    const n = normalizeText(part);
    for (const [re, forms] of SKILL_SYNONYMS) if (re.test(n)) terms.push(...forms);
    terms.push(part);
  }
  return [...new Set(terms)];
}

// Index of the catalogue entry naming the same thing as one of the terms, tried in order: the
// exact name first, else the shortest entry holding the term as whole words ("Programmation en
// Python" for "Python", never "Framework .NET" for "R").
export function bestMatch(texts, terms) {
  const names = texts.map(normalizeText);
  for (const term of terms) {
    const t = normalizeText(term);
    if (!t) continue;
    const exact = names.indexOf(t);
    if (exact >= 0) return exact;
    const re = new RegExp(`(^| )${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`);
    let best = -1;
    names.forEach((n, i) => {
      if (re.test(n) && (best < 0 || n.split(" ").length < names[best].split(" ").length)) best = i;
    });
    if (best >= 0) return best;
  }
  // Same name written with or without spaces: "AlphaPolytechnique" = "Alpha Polytechnique Paris".
  for (const term of terms) {
    const t = normalizeText(term).replace(/ /g, "");
    if (t.length < 6) continue;
    const i = names.findIndex((n) => n.replace(/ /g, "").includes(t));
    if (i >= 0) return i;
  }
  return -1;
}

// Language names on French-speaking portals.
const LANGUAGE_NAMES_FR = {
  french: ["Français"], english: ["Anglais"], spanish: ["Espagnol"], german: ["Allemand"], italian: ["Italien"],
  portuguese: ["Portugais"], dutch: ["Néerlandais"], chinese: ["Chinois", "Mandarin"], arabic: ["Arabe"], japanese: ["Japonais"],
  russian: ["Russe"], korean: ["Coréen"],
};

// A language's name in the page's language first: "Français" on a French page, "French" elsewhere
// (a search box that only knows one of them answers nothing for the other).
function languageNames(raw, names, field) {
  const french = LANGUAGE_NAMES_FR[normalizeText(raw)] ?? [];
  return /^fr/i.test(field?.lang ?? "") ? [...new Set([...french, ...names])] : [...new Set([...names, ...french])];
}

// Employment types as portals word them.
const EMPLOYMENT_TYPES = [
  [/\b(intern|internship|stage)\b/, ["Internship", "Intern", "Stage", "Placement"]],
  [/\b(entrepreneur\w*|founder|self employed|freelance)\b/, ["Self-employed", "Self employed", "Entrepreneur", "Freelance", "Other"]],
  [/\b(full time|cdi|permanent)\b/, ["Full time", "Full-time", "Permanent", "CDI"]],
  [/\b(part time|temps partiel)\b/, ["Part time", "Part-time"]],
];

// The level of the language, programming language or tool a question names ("level of proficiency
// in Python"): from the profile's languages and programming entries. A skill listed without a level
// has no answer.
function namedSkillLevel(profile, label) {
  const text = ` ${normalizeText(label)} `;
  const named = (name) => {
    const n = normalizeText(String(name ?? "").replace(/\s*\(.*?\)\s*/g, " "));
    return n.length >= 1 && text.includes(` ${n} `) ? n.length : 0;
  };
  const found = [];
  for (const e of profile.languages ?? []) {
    const len = Math.max(...[e.language, ...(LANGUAGE_NAMES_FR[normalizeText(e.language)] ?? [])].map(named));
    if (len) found.push({ len, value: e.level ?? e.cefr, cefr: e.cefr });
  }
  for (const e of profile.programming ?? []) {
    const len = named(e.language);
    if (len) found.push({ len, value: e.level, cefr: null });
  }
  // "C" and "R" only count as names when nothing longer is named.
  const best = found.filter((f) => !isMissing(f.value)).sort((a, b) => b.len - a.len)[0];
  return best ? { value: best.value, cefr: best.cefr, inferred: false } : { value: null, inferred: false };
}

function readValue(profile, key, jobRegion, field = null) {
  if (key === "skills.named.level") return namedSkillLevel(profile, field?.label);
  if (key === "answers.officePreferences.others") {
    const offices = getByKey(profile, "answers.officePreferences");
    return { value: Array.isArray(offices) && offices.length > 1 ? offices.slice(1) : null, inferred: false };
  }
  if (key === "languages.named.level") {
    const named = /\bproficiency in (?:the )?([a-z]+) language\b/.exec(normalizeText(field?.label));
    const entry = named && (profile.languages ?? []).find(e => [e.language, ...(LANGUAGE_NAMES_FR[normalizeText(e.language)] ?? [])].some(name => normalizeText(name) === named[1]));
    return { value: entry?.level ?? entry?.cefr, cefr: entry?.cefr, inferred: false };
  }
  if (key.startsWith("availability.") || ["answers.availabilitySummary", "answers.internshipFullTime"].includes(key)) return availabilityAnswer(profile, key, field);
  if (key === "answers.internshipDurationMonths" && /\bfull time\b/.test(normalizeText(field?.label ?? "")) && fullTimeAnswer(profile, field.label).value !== true) return { value: null, inferred: false };
  if (key.startsWith("secondary.")) {
    const entry = secondaryEntry(profile);
    if (!entry) return { value: null, inferred: false };
    if (key === "secondary.system") {
      const country = isMissing(entry.country) ? null : entry.country;
      return { value: country ? [DEMONYMS[normalizeText(country)] ?? country, country] : null, inferred: false };
    }
    if (key === "secondary.track") return bacTrack(entry);
    return { value: gradeBand(entry, field?.options), inferred: false };
  }
  const edu = /^(education\[\d+\])\.(studyLevel|degreeStatus|graduated)$/.exec(key);
  if (edu && edu[2] === "graduated") {
    const inProgress = getByKey(profile, `${edu[1]}.inProgress`);
    return { value: isMissing(inProgress) ? null : !inProgress, inferred: false };
  }
  if (edu && edu[2] === "studyLevel") return { value: studyLevel(profile, edu[1]), inferred: false };
  if (edu && edu[2] === "degreeStatus") {
    const inProgress = getByKey(profile, `${edu[1]}.inProgress`);
    if (isMissing(inProgress)) return { value: null, inferred: false };
    return { value: inProgress ? ["Expected", "In progress", "Pursuing", "En cours"] : ["Obtained", "Completed", "Obtenu"], inferred: false };
  }
  const scale = /^(education\[\d+\])\.gpaScale$/.exec(key);
  if (scale) return { value: gpaScaleCandidates(getByKey(profile, `${scale[1]}.gpa`)), inferred: false };
  // "GPA Scale Out Of": the denominator of the grade, "4.0 / 4.0" -> 4.
  const scaleMax = /^(education\[\d+\])\.gpaScaleMax$/.exec(key);
  if (scaleMax) {
    const m = /\/\s*(\d+(?:[.,]\d+)?)/.exec(String(getByKey(profile, `${scaleMax[1]}.gpa`) ?? ""));
    return { value: m ? [m[1], String(Number(m[1].replace(",", "."))), `${Number(m[1].replace(",", "."))}.0`] : null, inferred: false };
  }
  // Where an experience took place: "City, Country".
  const where = /^(experience\[\d+\])\.location$/.exec(key);
  if (where) {
    const parts = ["city", "country"].map((k) => getByKey(profile, `${where[1]}.${k}`)).filter((v) => !isMissing(v));
    return { value: parts.length ? parts.join(", ") : null, inferred: false };
  }
  // A group box is ticked when the job's title names that group ("Global Fund Finance" -> Finance).
  if (key === "job.group") {
    const name = normalizeText(field?.label ?? "");
    const title = normalizeText(jobTitle);
    return { value: Boolean(name) && new RegExp(`(^| )${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}( |$)`).test(title), inferred: false };
  }
  // Facts written out for an open question: "Python (Advanced), SQL (Advanced)".
  if (key === "programming.summary") {
    const list = (getByKey(profile, "programming") ?? []).filter((p) => !isMissing(p?.language));
    return { value: list.length ? list.map((p) => (isMissing(p.level) ? p.language : `${p.language} (${p.level})`)).join(", ") : null, inferred: false };
  }
  if (key === "awards.summary") {
    const awards = (getByKey(profile, "awards") ?? []).map((a) => a?.title).filter((t) => !isMissing(t));
    const roles = (getByKey(profile, "activities") ?? []).filter((a) => !isMissing(a?.role) && !isMissing(a?.organization))
      .map((a) => `${a.role}, ${a.organization}${a.startDate ? ` (${String(a.startDate).slice(0, 4)}${a.endDate ? `-${String(a.endDate).slice(0, 4)}` : "-present"})` : ""}`);
    const text = [...roles, ...awards].join("; ");
    return { value: text ? (text.length > 700 ? `${text.slice(0, 697)}...` : text) : null, inferred: false };
  }
  if (key === "experience.current.company") {
    const list = getByKey(profile, "experience") ?? [];
    // Among current positions, the one with the best priority.
    const entry = experienceOrder(profile).map((i) => list[i]).find((e) => e?.current === true) ?? list[0];
    return { value: entry?.company ?? null, inferred: false };
  }
  // A finished internship ends by itself; other departures are the candidate's to explain.
  const leaving = /^(experience\[\d+\])\.reasonForLeaving$/.exec(key);
  if (leaving) {
    const entry = getByKey(profile, leaving[1]);
    if (!entry) return { value: null, inferred: false };
    if (!isMissing(entry.reasonForLeaving)) return { value: entry.reasonForLeaving, inferred: false };
    const internship = /\b(intern|internship|stage|stagiaire)\b/.test(normalizeText(`${entry.type ?? ""} ${entry.title ?? ""}`));
    return { value: internship && entry.current !== true ? "End of internship (fixed-term)" : null, inferred: false };
  }
  const typeOther = /^(experience\[\d+\])\.typeOther$/.exec(key);
  if (typeOther) return { value: getByKey(profile, `${typeOther[1]}.type`) ?? null, inferred: false };
  // Sharing the profile: with every consent accepted, the widest audience (more offers).
  if (key === "answers.dataSharing") {
    const accept = getByKey(profile, "answers.acceptConsents");
    return { value: accept === true ? ["International", "Worldwide", "Global", "Monde", "All", "Tous", "Yes", "Oui", "I agree", "J accepte"] : null, inferred: false };
  }
  // "Link 1", "Link 2": the profile's links in order (LinkedIn, GitHub, website).
  if (key === "links.nth") {
    const n = Number(/(\d+)\s*$/.exec(field?.label ?? "")?.[1] ?? field?.linkIndex ?? 1);
    const links = ["linkedin", "github", "website"].map((k) => getByKey(profile, `links.${k}`)).filter((v) => !isMissing(v));
    return { value: links[n - 1] ?? null, inferred: false };
  }
  if (key === "experience.any") {
    const list = (getByKey(profile, "experience[*].company") ?? []).filter((v) => !isMissing(v));
    return { value: list.length > 0, inferred: false };
  }
  if (key === "languages.count") {
    const list = (getByKey(profile, "languages[*].language") ?? []).filter((v) => !isMissing(v));
    return { value: list.length ? String(list.length) : null, inferred: false };
  }
  if (key === "answers.previouslyEmployedHere") return { value: field ? previouslyEmployed(profile, field.label) : null, inferred: false };
  if (key === "answers.governmentOfficialFollowUp") {
    const official = getByKey(profile, "answers.governmentOfficial");
    return { value: official === false ? "N/A" : null, inferred: false, followUp: true };
  }
  // "Current location": "City, Country". Usually a typeahead that wants a suggestion clicked: to check.
  if (key === "address.location") {
    const parts = [getByKey(profile, "address.city"), getByKey(profile, "address.country")].filter((v) => !isMissing(v));
    return { value: parts.length ? parts.join(", ") : null, inferred: true };
  }
  const direct = getByKey(profile, key);
  // Specific consent questions follow the general consent setting when they have no answer of their own.
  if (isMissing(direct) && key === "answers.consentAiRecording") return readValue(profile, "answers.acceptConsents", jobRegion);
  if (!isMissing(direct) || !REGIONAL[key]) return { value: direct, inferred: false };
  const values = REGIONS.map((r) => getByKey(profile, `${REGIONAL[key]}${r}`)).filter((v) => !isMissing(v));
  if (values.length && values.every((v) => v === values[0])) return { value: values[0], inferred: false };
  if (jobRegion) {
    const value = getByKey(profile, `${REGIONAL[key]}${jobRegion}`);
    if (!isMissing(value)) return { value, inferred: true };
  }
  return { value: null, inferred: false, dependsOnCountry: values.length > 0 };
}

// "Company website" rarely appears as such: portals say "<Company> Website", "Career site"...
// When nothing matches, fall back on the most generic online source.
// The company's own careers site first ("Blackstone Careers Website" before "Other website").
const SOURCE_FALLBACK = ["careers website", "career website", "career websites", "careers websites", "career site", "careers site", "career section", "careers page", "site recrutement",
  "site de recrutement", "site carriere", "site carrieres", "website", "site internet", "site web", "internet site", "internet",
  "online", "job board", "jobboards", "sites emploi", "linkedin"];
function synonyms(key, candidates) {
  if (key === "identity.title") {
    const forms = { mr: ["Mr", "Mr.", "Monsieur", "M."], mrs: ["Mrs", "Mrs.", "Madame"], ms: ["Ms", "Ms.", "Madame"],
      monsieur: ["Monsieur", "Mr", "Mr."], madame: ["Madame", "Ms", "Mrs"], dr: ["Dr", "Dr.", "Docteur"] };
    return [...candidates, ...candidates.flatMap((c) => forms[normalizeText(c)] ?? [])];
  }
  if (key !== "answers.howDidYouHear") return candidates;
  return [...candidates, ...SOURCE_FALLBACK];
}

// Sources that leave a trace the company can check (attendance lists, referrals): never claimed.
const TRACEABLE_SOURCE = /\b(event|events|fair|forum|conference|webinar|meetup|salon|referral|referred|ambassador|recruiter|agency|diversity|program|society|association|newsletter|government|cooptation|recommandation|anciens|alumni)\b/;

const YES = ["yes", "oui", "true"];
const NO = ["no", "non", "false"];

// --- Dates ---

function parseDate(value) {
  const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(String(value).trim());
  return m ? { y: m[1], m: m[2] ?? null, d: m[3] ?? null } : null;
}

// Format the field expects, guessed from its type, placeholder or pattern. null when unknown.
function expectedDateFormat(field) {
  if (field.inputType === "date") return "YYYY-MM-DD";
  if (field.inputType === "month") return "YYYY-MM";
  const hint = `${field.placeholder ?? ""} ${field.pattern ?? ""}`.toUpperCase();
  // "dd mon yyyy" (BambooHR): day, abbreviated month name, year.
  if (/\b(DD|JJ)\W*(MON|MMM)\W*(YYYY|AAAA)/.test(hint)) return "DD MON YYYY";
  if (/DD\W*MM\W*(YYYY|AAAA)/.test(hint) || /JJ\W*MM\W*(YYYY|AAAA)/.test(hint)) return "DD/MM/YYYY";
  if (/MM\W*DD\W*(YYYY|AAAA)/.test(hint)) return "MM/DD/YYYY";
  if (/(YYYY|AAAA)\W*MM\W*DD/.test(hint)) return "YYYY-MM-DD";
  if (/(YYYY|AAAA)\W*MM/.test(hint)) return "YYYY-MM";
  if (/MM\W*(YYYY|AAAA)/.test(hint)) return "MM/YYYY";
  if (/^\W*(YYYY|AAAA)\W*$/.test(hint)) return "YYYY";
  if (/\bmonth\s*\/\s*year\b/i.test(field.label ?? "")) return "MM/YYYY";
  // Ashby's date picker ("Pick date...") reads a typed US date.
  if (/\bashby-application-form-input-date\b/.test(field.element?.className ?? "")) return "MM/DD/YYYY";
  return null;
}

// Returns { value, review } or null when the source value is not a date.
export function formatDate(raw, field) {
  const date = parseDate(raw);
  if (!date) return null;
  let format = expectedDateFormat(field);
  let review = false;
  if (!format) {
    const part = datePartAsked(field.label);
    if (part === "year") return { value: date.y, review: false };
    if (part === "month" && date.m) return { value: date.m, review: false };
    if (part === "day" && date.d) return { value: date.d, review: false };
  }
  // Free-text answer ("When would you be available to start?"): written out, "January 2027".
  if (!format && field.kind === "textarea" && date.m) {
    const month = (/^fr/i.test(field.lang ?? "") ? MONTHS_FR_WRITTEN : MONTHS_EN)[Number(date.m) - 1];
    return { value: `${month[0].toUpperCase()}${month.slice(1)} ${date.y}`, review: false };
  }
  if (!format) {
    // No hint: guess a French-style format and ask the user to check it.
    format = date.d ? "DD/MM/YYYY" : "MM/YYYY";
    review = true;
  }
  const needsDay = format.includes("DD");
  const needsMonth = format.includes("MM") || format.includes("MON");
  if ((needsMonth && !date.m) || (needsDay && !date.d)) review = true;
  const mon = MONTHS_EN[Number(date.m ?? "1") - 1];
  const value = format
    .replace("MON", `${mon[0].toUpperCase()}${mon.slice(1, 3)}`)
    .replace("YYYY", date.y)
    .replace("MM", date.m ?? "01")
    .replace("DD", date.d ?? "01");
  return { value, review };
}

const MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTHS_FR_WRITTEN = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const MONTHS_FR = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];

// "year" or "month" when the label asks for only that part of a date, else null.
function datePartAsked(label, name = "") {
  const byName = /--?(month|year|day)$/i.exec(name ?? "");
  if (byName) return byName[1].toLowerCase();
  const l = normalizeText(label);
  const year = /\b(year|annee)\b/.test(l);
  const month = /\b(month|mois)\b/.test(l);
  const day = /\b(day|jour)\b/.test(l);
  return year && !month ? "year" : month && !year ? "month" : day ? "day" : null;
}

// Candidate option texts for a select/radio that asks for a date or a part of it.
function dateCandidates(raw, label, name) {
  const date = parseDate(raw);
  if (!date) return null;
  const part = datePartAsked(label, name);
  const monthIndex = date.m ? Number(date.m) - 1 : -1;
  const monthNames = monthIndex >= 0 ? [MONTHS_EN[monthIndex], MONTHS_FR[monthIndex], date.m, String(monthIndex + 1)] : [];
  if (part === "year") return [date.y];
  if (part === "month") return monthNames;
  // A month without a day ("2027-01") starts on the 1st.
  if (part === "day") return date.d ? [date.d, String(Number(date.d))] : ["01", "1"];
  const full = date.m ? [`${date.y}-${date.m}`, `${date.m}/${date.y}`, `${MONTHS_EN[monthIndex]} ${date.y}`, `${MONTHS_FR[monthIndex]} ${date.y}`] : [];
  return [...full, date.y];
}

const isDateKey = (key) => /(Date|Graduation|Start)$/.test(key);

// --- Option picking for select / radio ---

// `strict`: no "candidate contains the option" fallback. Preference lists use it: "White and Black"
// must not pick "Black" when the list has no mixed option.
export function pickOption(options, candidates, booleanAnswer, strict = false) {
  const opts = options.map(normalizeText);
  const wanted = candidates.map(normalizeText).filter(Boolean);
  for (const w of wanted) {
    const exact = opts.indexOf(w);
    if (exact >= 0) return exact;
  }
  // A number among ranges ("2" -> "1-3 years", "6 months" -> "6 mois ou plus"): the only range that
  // holds it, never a word match ("3" in "1-3 years").
  const range = booleanAnswer ? null : rangeOption(options, candidates);
  if (range !== null) return range;
  if (booleanAnswer) {
    // Only prefix matches: "No" must not select "Not specified".
    for (const w of wanted) {
      const i = opts.findIndex((o) => o === w || o.startsWith(`${w} `));
      if (i >= 0) return i;
    }
    return -1;
  }
  for (const w of wanted) {
    // Several options may contain the words: the shortest is the most specific ("MS Career Site"
    // rather than "Campus Event/Job Fair/Career Site").
    const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
    const hits = opts.map((o, i) => [o, i]).filter(([o]) => re.test(o)).sort((a, b) => a[0].length - b[0].length);
    if (hits.length) return hits[0][1];
  }
  if (strict) return -1;
  for (const w of wanted) {
    if (w.length < 3) continue;
    const i = opts.findIndex((o) => o.length >= 3 && w.includes(o));
    if (i >= 0) return i;
  }
  return -1;
}

function rangeOption(options, candidates) {
  const number = candidates.map((c) => /^\s*(\d+(?:[.,]\d+)?)\s*([a-z]+)?\s*$/i.exec(String(c))).find(Boolean);
  if (!number) return null;
  const n = Number(number[1].replace(",", "."));
  const fits = (label) => {
    const l = String(label).toLowerCase().replace(/\s+/g, " ");
    let m;
    if ((m = /(\d+(?:[.,]\d+)?)\s*(?:-|–|—|to|à|a)\s*(\d+(?:[.,]\d+)?)/.exec(l))) return n >= Number(m[1].replace(",", ".")) && n <= Number(m[2].replace(",", "."));
    if ((m = /(?:more than|over|plus de|au dela de|>)\s*(\d+)/.exec(l))) return n > Number(m[1]);
    if ((m = /(\d+)\s*(?:\+|(?:\w+ )?or more|(?:\w+ )?et plus|(?:\w+ )?ou plus)/.exec(l))) return n >= Number(m[1]);
    if ((m = /(?:less than|under|fewer than|moins de|<)\s*(\d+)/.exec(l))) return n < Number(m[1]);
    return false;
  };
  // Not a list of ranges: the usual matching applies.
  const RANGE_LIKE = /\d\s*(-|–|—|to|à)\s*\d|\d\s*\+|\b(more than|less than|under|over|fewer than|moins de|plus de|or more|ou plus|et plus)\b/i;
  if (options.filter((o) => o && RANGE_LIKE.test(o)).length < 2) return null;
  const hits = options.map((o, i) => (o && fits(o) ? i : -1)).filter((i) => i >= 0);
  return hits.length === 1 ? hits[0] : -1;
}

// --- Plan ---

// A long select listing countries, labelled like a place ("Location", "Pays de résidence").
function isCountryList(field, label) {
  if (field.kind !== "select" || field.options.length < 100) return false;
  if (!/\b(location|country|pays|residence|region)\b/.test(label)) return false;
  const opts = new Set(field.options.map(normalizeText));
  return ["france", "germany", "spain", "italy"].filter((c) => opts.has(c)).length >= 3;
}

// A select whose options are application sources, even without a label (some portals leave it empty).
const SOURCE_OPTIONS = ["linkedin", "employee referral", "referral", "careers fair", "career fair", "job board", "indeed",
  "glassdoor", "social media", "word of mouth", "advertisement", "recruitment event", "university career services"];
function isSourceList(field) {
  if (field.kind !== "select") return false;
  const opts = new Set(field.options.map(normalizeText));
  return SOURCE_OPTIONS.filter((s) => opts.has(s)).length >= 3;
}

const LIST_KEY = /^(languages|education|experience|activities|programming)\[0\]\./;
// Same answer in every repeated block ("Can we contact this employer? Instance 2").
const EVERY_BLOCK = new Set(["answers.canContactEmployer"]);

// Which profile entry a repeated block uses. Block 2 of the education is the partner school of a
// joint degree when there is one and the candidate presents it as an additional degree.
// Experience blocks: the entries with a priority first (1, 2, 3...), then the others in profile order.
const rank = (e) => (Number.isFinite(Number(e?.priority)) && !isMissing(e?.priority) ? Number(e.priority) : Infinity);
function experienceOrder(profile) {
  const list = getByKey(profile, "experience") ?? [];
  return list.map((_, i) => i).sort((a, b) => rank(list[a]) - rank(list[b]) || a - b);
}

function entryKey(profile, key, n) {
  if (/^experience\[0\]\./.test(key)) return key.replace("[0]", `[${experienceOrder(profile)[n - 1] ?? n - 1}]`);
  if (n <= 1) return key;
  const edu = /^education\[0\]\.(\w+)$/.exec(key);
  const joint = !isMissing(getByKey(profile, "education[0].jointSchool")) && getByKey(profile, "answers.studyingAdditionalDegree") === true;
  if (edu && joint) {
    // Block 2 is the partner school's: its name, and its own field when the profile gives one.
    if (n === 2 && /^school/.test(edu[1])) return "education[0].jointSchool";
    if (n === 2 && edu[1] === "field" && !isMissing(getByKey(profile, "education[0].jointField"))) return "education[0].jointField";
    if (n === 2) return key;
    return key.replace("[0]", `[${n - 2}]`);
  }
  return key.replace("[0]", `[${n - 1}]`);
}

// Words of the field's ids, used when its label matches nothing (as Bitwarden reads htmlName and
// htmlID): "legalNameSection_firstName" -> "legal name section first name". Generated ids
// ("datafield_80580_1_1") give no rule a chance.
function attributeWords(field) {
  return [field.automationId, field.testId, field.name, field.htmlId]
    .filter((v) => typeof v === "string" && v)
    .map((v) => normalizeText(v.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_\-.[\]:]+/g, " ")))
    .filter((w) => /[a-z]{3}/.test(w));
}

// "Select the business groups you are most interested in": one box per group.
const GROUP_QUESTION = /\b(business (groups?|areas?|units?|lines?)|divisions?|departments?|teams?|desks?|groupes?|metiers?|poles?)\b.*\b(interest\w*|prefer\w*|apply\w*|consider\w*|souhait\w*|interesse\w*)\b/;

function resolveKey(field) {
  // Long legal notices are not a question label; incidental keywords must not choose an answer.
  if ((field.label ?? "").length > 1200) return null;
  const question = normalizeText(field.label);
  if (["select", "radio", "listbox", "combobox"].includes(field.kind)
    && /\bon ?site\b/.test(question) && /\b(full time|hours per week)\b/.test(question)
    && /\b(duration|program dates)\b/.test(question)) return null;
  if (field.kind === "checkbox" && GROUP_QUESTION.test(normalizeText(field.question ?? ""))) return { key: "job.group", source: "rule" };
  // Fields the site marks as internal ("HIDDEN FOR USE IN AUTOSCORES, DO NOT DELETE").
  if (/\bhidden\b|\bdo not (delete|use|fill)\b/i.test(field.label)) return null;
  // Generic address-line autocomplete cannot override an explicit split-address label.
  const splitAddress = matchRule(normalizeText(field.label), normalizeText(field.section ?? ""), field.kind);
  if (["address.houseNumber", "address.streetName"].includes(splitAddress)) return { key: splitAddress, source: "rule" };
  if (question === "country" && /\b(work|employment|experience)\b/.test(normalizeText(field.section ?? ""))) return { key: "experience[0].country", source: "rule", instance: 1 };
  const byAutocomplete = matchAutocomplete(field.autocomplete);
  if (byAutocomplete) return { key: byAutocomplete, source: "autocomplete" };
  if (field.kind === "email") return { key: "identity.email", source: "type" };
  if (field.kind === "tel") return { key: "identity.phone", source: "type" };
  // "Language instance 2" -> languages[1]. Other repeated blocks beyond the first (a second address)
  // are secondary: leave them alone.
  let label = normalizeText(field.label);
  // "Langue 2" / "Niveau de langue 2": a trailing number is a block number too.
  const instance = /\binstance (\d+)\b/.exec(label) ?? /\b(?:langue|language|niveau de langue|level) (\d)$/.exec(label);
  const n = instance ? Number(instance[1]) : 1;
  // "Start date (month)": the rules work on "start date", the part is read later from the label.
  label = label.replace(/\binstance \d+\b/, "").trim();
  const completeLabel = label;
  label = label.replace(/\s*\b(month|year|day|mois|annee|jour)$/, "").trim();
  // "Major 2 - Subject / Major": the second speciality of the same degree, not a second degree.
  const major = /\b(?:major|specialization|specialisation|majeure) (\d)\b/.exec(label);
  if (major) label = label.replace(major[0], "").trim();
  const byRule = matchRule(completeLabel, normalizeText(field.section ?? ""), field.kind)
    ?? matchRule(label, normalizeText(field.section ?? ""), field.kind);
  // A yes/no declaration can mention a subject, qualification or employer in its notice.
  // Those incidental words must not turn a choice into a school, subject or company name.
  if (["select", "radio", "listbox", "combobox"].includes(field.kind)
    && /^(\d+ )?(are you|do you|have you|will you|would you|can you|has this|is this)\b|\bare you (happy|willing|able) to\b|\bcan you confirm\b/.test(label)
    && /^(education\[\d+\]\.(school|jointSchool|field|degree)|experience\[\d+\]\.(company|title))$/.test(byRule ?? "")) return null;
  if (label === "department" && !byRule) return null; // a job department is not a country from an ambiguous countryRegion id
  // Workday numbers the language block's heading instead of every field's label.
  const sectionInstance = /^(?:languages?|langues?|computer languages?|programming languages?) (\d+)$/.exec(normalizeText(field.section ?? ""));
  if (!instance && sectionInstance && /^(languages|programming)\[0\]\./.test(byRule ?? "")) {
    return { key: byRule, source: "rule", instance: Number(sectionInstance[1]), numbered: true };
  }
  if (byRule && major && /^education\[0\]\.field$/.test(byRule)) return { key: byRule, source: "rule", instance: 1, part: Number(major[1]) };
  // List entries keep "[0]" here: planFill picks the entry from the instance and the repetitions.
  if (byRule && n > 1) return LIST_KEY.test(byRule) || EVERY_BLOCK.has(byRule) ? { key: byRule, source: "rule", instance: n, numbered: true } : null;
  if (byRule) return { key: byRule, source: "rule", instance: 1, numbered: Boolean(instance) };
  if (n > 1) return null;
  for (const words of attributeWords(field)) {
    const byName = matchRule(words, normalizeText(field.section ?? ""), field.kind);
    if (byName && !LIST_KEY.test(byName)) return { key: byName, source: "name", instance: 1 };
  }
  if (isCountryList(field, label)) return { key: "address.country", source: "options" };
  if (isSourceList(field)) return { key: "answers.howDidYouHear", source: "options" };
  return null;
}

function toCandidates(raw) {
  if (typeof raw === "boolean") return { candidates: raw ? YES : NO, boolean: true };
  if (Array.isArray(raw)) return { candidates: raw.map(String), boolean: false };
  return { candidates: [String(raw)], boolean: false };
}

// Which stored document a file field wants, from its label: "cv" | "coverLetter" | null.
const DOCUMENT_LABELS = [
  ["coverLetter", /\b(cover|motivation) letter\b|\blettre( de motivation)?\b|\bcovering letter\b/],
  ["cv", /\b(resume|cv|c v|curriculum vitae|curriculum)\b/],
];
export function documentKind(label) {
  const l = normalizeText(label);
  return DOCUMENT_LABELS.find(([, re]) => re.test(l))?.[0] ?? null;
}

function planFile(entry, documents) {
  // An earlier Resume heading does not turn a transcript, identity proof or portfolio into a CV.
  if (/\b(transcript|academic record|grade report|passport|identity document|portfolio|releve de notes|piece d identite|justificatif de scolarite)\b/.test(normalizeText(entry.field.label))) {
    entry.note = "other-document-required";
    return entry;
  }
  if (!entry.field.required && /\bif you (applied|apply) via\b/i.test(entry.field.section ?? "")) {
    entry.note = "conditional-document-control";
    return entry;
  }
  // Optional profile parsers can asynchronously replace fields the user has already filled.
  // Attaching the resume remains automatic; starting a separate profile-import flow is explicit.
  if (!entry.field.required && /\bimport (your )?profile\b/i.test(entry.field.label ?? "")) {
    entry.note = "profile-import-control";
    return entry;
  }
  // "Upload a file" in a "Resume/CV" section: the section says what the file is.
  const kind = documentKind(entry.field.label) ?? documentKind(entry.field.section ?? "");
  if (!kind) return entry; // transcript, portfolio...: left to the user
  entry.profileKey = `documents.${kind}`;
  entry.source = "rule";
  if (!documents?.[kind]) {
    entry.note = "missing-in-profile";
    return entry;
  }
  entry.document = kind;
  entry.status = "filled";
  return entry;
}

// The options a value can be written as, best first, for a choice among listed options (a select,
// radio buttons, a list of suggestions): dates in the list's own format, degrees by preference,
// gender and ethnicity as portals word them, a school under its other names... `ordered`: each
// candidate is tried fully before the next. Sets `entry.exclude` (words that rule an option out).
function buildCandidates(resolved, raw, field, profile, read, entry) {
  const dated = isDateKey(resolved.key) ? dateCandidates(Array.isArray(raw) ? raw[0] : raw, field.label, field.name) : null;
  let { candidates, boolean } = dated ? { candidates: dated, boolean: false } : toCandidates(raw);
  candidates = synonyms(resolved.key, candidates);
  let scale = null;
  if (/^languages\[\d+\]\.level$/.test(resolved.key) || resolved.key === "languages.named.level" || resolved.key === "skills.named.level") {
    const cefr = read.cefr ?? (resolved.key.startsWith("languages[") ? getByKey(profile, resolved.key.replace("level", "cefr")) : null);
    candidates = levelCandidates(raw, cefr);
    scale = profileRank(raw, cefr);
  }
  if (/^programming\[\d+\]\.level$/.test(resolved.key)) {
    candidates = [...candidates, ...levelCandidates(raw, null)];
    scale = profileRank(raw, null);
  }
  if (/^education\[\d+\]\.degree$/.test(resolved.key)) candidates = degreeCandidates(profile, resolved.key.replace(/\.degree$/, ""));
  const school = schoolChoice(profile, resolved.key);
  if (school) {
    candidates = school.candidates;
    entry.exclude = school.exclude;
  }
  if (/^education\[\d+\]\.gpa$/.test(resolved.key)) candidates = gpaCandidates(raw, field.label);
  // A field of study: the subject itself, each speciality of a double field, then broad families.
  if (/^education\[\d+\]\.(field|jointField)$/.test(resolved.key)) {
    const parts = String(raw).split(/\s*(?:&|\+|\/|,|\band\b|\bet\b)\s*/).filter(Boolean);
    const families = FIELD_FAMILIES.filter(([re]) => re.test(normalizeText(raw))).flatMap(([, forms]) => forms);
    entry.studySubjects = [...new Set([String(raw), ...parts])];
    candidates = [...new Set([...entry.studySubjects, ...families])];
  }
  if (resolved.key === "diversity.ethnicityPreferences") candidates = ethnicityCandidates(raw);
  if (/^languages\[\d+\]\.language$/.test(resolved.key)) candidates = languageNames(raw, candidates, field);
  if (/^experience\[\d+\]\.type$/.test(resolved.key)) candidates = [...candidates, ...(EMPLOYMENT_TYPES.find(([re]) => re.test(normalizeText(raw)))?.[1] ?? [])];
  if (["identity.gender", "diversity.genderIdentity", "diversity.sexualOrientation", "diversity.pronouns"].includes(resolved.key)) {
    candidates = [...candidates, ...(SELF_ID_FORMS[normalizeText(raw)] ?? [])];
  }
  // "Acknowledge/Confirm" in place of a yes: the consent worded as the portal words it.
  if (resolved.key === "answers.acceptConsents" && raw === true) {
    candidates = [...candidates, "Acknowledge/Confirm", "Acknowledge", "I acknowledge", "Confirm", "I confirm", "I agree", "I accept", "Agree", "Accept", "J'accepte", "J'ai lu et j'accepte"];
  }
  if (resolved.key === "answers.consentSms" && typeof raw === "boolean") {
    candidates = raw ? ["Yes", "I agree", "I consent", "Opt in", "Oui"]
      : ["No", "I do not agree", "I don't agree", "I do not consent", "Opt out", "Decline", "Non"];
    boolean = true;
  }
  if (/^answers\.requiresSponsorship/.test(resolved.key) && /\bcitizenship visa status\b|\bcitizen\b.*\bpermanent resident\b/.test(normalizeText(field.label))) {
    candidates = raw === true ? ["Require relevant work visa", "Require VISA Sponsorship"] : [];
    boolean = false;
  }
  if (resolved.key === "diversity.disability" && raw === false) {
    candidates = ["No, I do not have a disability", "No, I don't have a disability", "I do not have a disability", "No disability", "No", "Non"];
    boolean = false;
  }
  if (resolved.key === "diversity.militaryService" && raw === false) {
    candidates = ["No military service", "I am not a protected veteran", "I am not a veteran", "Not a veteran", "None", "No"];
    boolean = false;
  }
  if (read.followUp) candidates = ["N/A", "Not applicable", "Non applicable", "No"];
  // Lists of "states" for France hold either regions or departments: try both.
  if (resolved.key === "address.region") candidates = [...candidates, ...toCandidates(getByKey(profile, "address.department") ?? []).candidates];
  // Sources and degrees: candidates are a preference list, each one is tried fully before the
  // next ("BSc" must find "BSc / BS" before the generic "BA" finds "BA").
  const ordered = resolved.key === "answers.howDidYouHear" || /^education\[\d+\]\.(degree|studyLevel|degreeStatus|field|gpaScale|school|jointSchool)$/.test(resolved.key)
    || /^(diversity\.|identity\.gender$|secondary\.)/.test(resolved.key) || resolved.key === "answers.dataSharing"
    || /^languages\[\d+\]\.level$/.test(resolved.key) || resolved.key === "languages.named.level" || resolved.key === "skills.named.level"
    || resolved.key === "answers.officePreferences";
  return { candidates, boolean, ordered, scale };
}

// Values the page already holds are often wrong: parsed from an old CV, or left by a previous
// application. A field whose answer comes straight from the profile is rewritten when its value
// differs; one already holding the same answer, or whose answer is a guess, is left alone.
const REPLACEABLE = new Set(["text", "email", "tel", "textarea", "select", "radio", "date", "combobox", "listbox"]);
function sameAnswer(field, entry) {
  const current = normalizeText(field.currentValue);
  if (field.kind === "combobox" && entry.search) return bestMatch([field.currentValue], entry.search[0]) >= 0;
  if (field.kind === "listbox" && entry.choice) return chooseOption([field.currentValue], entry.choice) === 0;
  if (field.kind === "select" || field.kind === "radio") return normalizeText(field.options[entry.optionIndex]) === current;
  const planned = normalizeText(entry.value);
  if (planned === current) return true;
  if (field.kind === "tel" || /^identity\.phone$/.test(entry.profileKey ?? "")) return samePhone(field.currentValue, entry.value, entry.phoneCountryCode);
  // "1" shown for the "01" written (a month): the same number.
  if (/^\d+$/.test(planned) && /^\d+$/.test(current)) return Number(planned) === Number(current);
  return false;
}

function planOne(field, profile, overwrite, jobRegion, resolved, documents) {
  // Declarations that the information given is true, and agreement boxes of a signature section: an
  // agreement like the others (decision of 2026-12-03), ticked when the profile accepts consents.
  const attestation = ["checkbox", "radio"].includes(field.kind) && /\b(confirm|certify|attest|declare)\b.*\b(information|details|statements)\b.*\b(true|accurate|correct)\b/.test(normalizeText(field.label));
  const signatureBox = field.kind === "checkbox" && /\b(e signature|esignature|digital signature|electronic signature|signature electronique|candidate agreement)\b/.test(normalizeText(field.section ?? ""));
  if (attestation || signatureBox) {
    const agreed = getByKey(profile, "answers.acceptConsents") === true;
    if (agreed && field.kind === "checkbox") {
      return { field, profileKey: "answers.acceptConsents", source: "rule", status: field.currentValue === "true" ? "skip" : "filled", note: field.currentValue === "true" ? "already-filled" : null, check: true, value: true, optionIndex: -1 };
    }
    const index = agreed ? pickOption(field.options ?? [], ["Yes", "I confirm", "I certify", "I agree", "I accept", "Agree", "Confirm", "Oui", "Je confirme", "J'accepte"], true) : -1;
    if (index >= 0) return { field, profileKey: "answers.acceptConsents", source: "rule", status: "filled", value: true, optionIndex: index };
    return { field, profileKey: null, source: null, status: "review", note: attestation ? "manual-attestation" : "manual-signature", value: null, optionIndex: -1 };
  }
  if (/\b(e signature|esignature|digital signature|electronic signature|signature electronique|candidate agreement)\b/.test(normalizeText(field.section ?? ""))) {
    return { field, profileKey: null, source: null, status: "review", note: "manual-signature", value: null, optionIndex: -1 };
  }
  if (!overwrite && /^education\[\d+\]\.(school|jointSchool)$/.test(resolved?.key ?? "")
    && /^(other|autre)(?: not listed)?$/.test(normalizeText(field.currentValue ?? ""))) {
    return { field, profileKey: resolved.key, source: resolved.source, status: "review", note: "school-not-listed",
      value: null, optionIndex: -1 };
  }
  if (field.catalogSelection && resolved) {
    return { field, profileKey: resolved.key, source: resolved.source, value: null, optionIndex: -1,
      status: field.catalogSelected && field.currentValue ? "skip" : "review",
      note: field.catalogSelected && field.currentValue ? "catalog-selection-present" : "catalog-selection-required" };
  }
  // An answer from memory never replaces what the page holds.
  if (field.currentValue && resolved?.source === "memory") {
    return { field, profileKey: null, source: "memory", status: "skip", note: "already-filled", value: null, optionIndex: -1 };
  }
  if (field.currentValue && !overwrite) {
    const fresh = planOne(field, profile, true, jobRegion, resolved, documents);
    if (fresh.profileKey === "identity.phone" && isMissing(fresh.phoneCountryCode)
      && /^\s*(\+|00)/.test(field.currentValue) !== /^\s*(\+|00)/.test(fresh.value ?? "")
      && !samePhone(field.currentValue, fresh.value, null)) {
      return { ...fresh, status: "review", note: "phone-country-code-needed", value: null };
    }
    if (fresh.profileKey === "languages.named.level" && field.kind === "checkboxes"
      && normalizeText(field.currentValue) !== normalizeText(field.options[fresh.optionIndexes?.[0]])) {
      return { ...fresh, status: "review", note: "language-level-mismatch", optionIndexes: [] };
    }
    if (fresh.studySubjects && !exactStudyChoice(field.currentValue, fresh.studySubjects)) {
      return { ...fresh, status: "review", note: "field-of-study-equivalence", value: null, optionIndex: -1, search: null, choice: null };
    }
    // A list of tags (skills) is completed, never replaced.
    if (field.multiple || fresh.multiple) return fresh;
    const replace = fresh.status === "filled" && REPLACEABLE.has(field.kind) && !sameAnswer(field, fresh);
    if (replace) return { ...fresh, note: "replaced", previous: field.currentValue };
    if (fresh.profileKey === "answers.selfFundRelocation" && fresh.note === "no-matching-option"
      && /\bonly\b.*\bremote\b/i.test(field.currentValue)) return { ...fresh, note: "unsupported-answer-semantics" };
    // A portal retaining a guessed date does not add the precision missing from the profile.
    if (fresh.status === "review" && fresh.note === "date-precision-or-format") return { ...fresh, value: null };
    if (fresh.status === "review" && fresh.note === "availability-derived") return { ...fresh, value: null, optionIndex: -1, choice: null, search: null };
    // Same answer, but the page flags it (Workday "is required" on a field showing a value): retype it.
    if (fresh.status === "filled" && field.invalid && REPLACEABLE.has(field.kind)) return { ...fresh, note: "retyped" };
    return { ...fresh, status: "skip", note: "already-filled" };
  }
  const entry = { field, status: "unknown", profileKey: null, source: null, value: null, optionIndex: -1, note: null };
  if (field.kind === "file") return planFile(entry, documents);

  if (!resolved) return entry;
  entry.profileKey = resolved.key;
  entry.source = resolved.source;
  if (resolved.key === "identity.phone") entry.phoneCountryCode = getByKey(profile, "identity.phoneCountryCode");

  const read = resolved.memory ? memoryRead(resolved.memory) : readValue(profile, resolved.key, jobRegion, field);
  if (resolved.memory) {
    entry.memoryId = resolved.memory.record.id;
    entry.memoryHow = resolved.memory.how;
  }
  if (resolved.part) read.value = fieldPart(read.value, resolved.part);
  const raw = read.value;
  if (isMissing(raw)) {
    if (read.dependsOnCountry) {
      entry.status = "review";
      entry.note = "depends-on-country";
    } else entry.note = "missing-in-profile";
    return entry;
  }

  // Multiple choice list (skills): the profile values it does not hold yet, found by search.
  if (field.kind === "select" && field.multiple) {
    // One group of search terms per skill; skills the list already holds under any name are dropped.
    const held = field.selected ?? [];
    const groups = (Array.isArray(raw) ? raw : [raw]).filter((v) => !isMissing(v)).map(skillTerms)
      .filter((terms) => bestMatch(held, terms) < 0);
    if (!field.searchable || !groups.length) return { ...entry, status: groups.length ? "review" : "skip", note: groups.length ? "no-matching-option" : "already-filled" };
    return { ...entry, status: "filled", search: groups, note: "search" };
  }

  if (field.kind === "select" || field.kind === "radio" || field.kind === "listbox") {
    const { candidates, boolean, ordered, scale } = buildCandidates(resolved, raw, field, profile, read, entry);
    const choice = { key: resolved.key, candidates, boolean, ordered, exclude: entry.exclude, scale };
    // List opened by a button (Workday): its options are only known once open, the list driver picks then.
    if (field.kind === "listbox") {
      entry.choice = choice;
      entry.status = read.inferred ? "review" : "filled";
      if (read.inferred) entry.note = read.note ?? "from-job-location";
      return entry;
    }
    entry.optionIndex = chooseOption(field.options, choice);
    entry.status = entry.optionIndex >= 0 && !read.inferred ? "filled" : "review";
    if (read.inferred) entry.note = read.note ?? "from-job-location";
    if (entry.optionIndex < 0) entry.note = "no-matching-option";
    // Options loaded by a search (Select2 + AJAX): the Select2 driver types the candidates in its search box,
    // and the entry takes `searchStatus` if one is found.
    if (entry.optionIndex < 0 && field.kind === "select" && field.searchable) {
      entry.choice = choice;
      entry.search = [candidates.filter((c) => typeof c === "string" && c)];
      entry.searchStatus = read.inferred ? "review" : "filled";
    }
    return entry;
  }

  if (field.kind === "checkboxes") {
    if (resolved.key === "languages.named.level" || resolved.key === "skills.named.level") {
      const choice = buildCandidates(resolved, raw, field, profile, read, entry);
      const index = chooseOption(field.options, { key: resolved.key, ...choice });
      entry.optionIndexes = index >= 0 ? [index] : [];
      entry.status = index >= 0 ? "filled" : "review";
      if (index < 0) entry.note = "no-matching-option";
      return entry;
    }
    if (resolved.key === "answers.howDidYouHear") {
      const { candidates, boolean, ordered } = buildCandidates(resolved, raw, field, profile, read, entry);
      const index = chooseOption(field.options, { key: resolved.key, candidates, boolean, ordered });
      entry.optionIndexes = index >= 0 ? [index] : [];
      entry.status = index >= 0 ? "filled" : "review";
      if (index < 0) entry.note = "no-matching-option";
      return entry;
    }
    // Tick every option matching one of the profile values (each language, for example).
    const values = Array.isArray(raw) ? raw : [raw];
    // Interests given as keywords: every option holding one is ticked, not only the first.
    const every = resolved.key === "answers.interestedDepartments";
    const words = values.map((v) => normalizeText(String(v))).filter(Boolean);
    entry.optionIndexes = every
      ? field.options.map((o, i) => (words.some((w) => normalizeText(o).includes(w)) ? i : -1)).filter((i) => i >= 0)
      : [...new Set(values.map((v) => pickOption(field.options, [String(v)], false)).filter((i) => i >= 0))];
    entry.status = entry.optionIndexes.length ? "filled" : "review";
    if (!entry.optionIndexes.length) entry.note = "no-matching-option";
    return entry;
  }

  if (field.kind === "checkbox" && resolved.key === "job.group") {
    return raw === true ? { ...entry, status: "filled", check: true } : { ...entry, status: "skip", note: "other-group" };
  }
  if (field.kind === "checkbox") {
    // Only consents are ticked, and only when the profile says yes. Nothing is ever unticked.
    if ((resolved.key === "answers.acceptConsents" || /^experience\[\d+\]\.current$/.test(resolved.key)) && raw === true) {
      entry.status = "filled";
      entry.check = true;
      return entry;
    }
    entry.note = "unsupported-kind";
    return entry;
  }

  // Combobox (text box + suggestion list, ARIA): the combobox driver types a term and clicks the matching suggestion.
  // Skills in a prompt that takes several values: the ones not chosen yet, one search each.
  if (field.kind === "combobox" && resolved.key === "skills") {
    const held = (field.currentValue ?? "").split(/\s*,\s*/).filter(Boolean);
    // The skill as the profile names it, without its details ("Python (pandas, NumPy)" -> "Python").
    const clean = (v) => String(v).replace(/\s*\(.*?\)\s*/g, " ").trim();
    const groups = (Array.isArray(raw) ? raw : [raw]).filter((v) => !isMissing(v)).map((v) => [clean(v), ...skillTerms(v)])
      .filter((t) => bestMatch(held, t) < 0);
    if (!groups.length) return { ...entry, status: "skip", note: "already-filled" };
    return { ...entry, status: "filled", search: groups, multiple: true, note: "search" };
  }
  if (field.kind === "combobox") {
    // The same candidates as for a native list (dates, degrees, gender, schools...): the driver
    // reads the list the box opens and chooses in it with them, or types them as searches.
    const built = buildCandidates(resolved, raw, field, profile, read, entry);
    let terms = built.candidates.filter((c) => typeof c === "string" && c);
    // A joint name ("AlphaPolytechnique & Beta Business School"): each part can be the suggestion.
    if (!built.ordered) terms = [...terms, ...terms.flatMap((t) => t.split(/\s+(?:&|\/|\+|-|and|et)\s+/)).map((t) => t.trim())];
    terms = [...new Set(terms.filter(Boolean))];
    entry.choice = { key: resolved.key, candidates: built.candidates, boolean: built.boolean, ordered: built.ordered, exclude: entry.exclude, scale: built.scale };
    if (resolved.key === "identity.phoneCountryCode") {
      const country = getByKey(profile, "address.country");
      terms = [...terms, ...(isMissing(country) ? [] : [`${raw} (${country})`, country])];
    }
    if (!terms.length) return entry;
    entry.search = [terms];
    entry.value = terms[0];
    entry.status = read.inferred ? "review" : "filled";
    return entry;
  }

  // Text-like fields.
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (isDateKey(resolved.key) || field.kind === "date" || /date|naissance|birth/.test(normalizeText(field.label))) {
    const formatted = formatDate(first, field);
    if (formatted) {
      entry.value = formatted.value;
      entry.status = formatted.review ? "review" : "filled";
      if (formatted.review) entry.note = "date-precision-or-format";
      return entry;
    }
  }
  // "... If not, write N/A": the form says what an empty answer looks like.
  // "If you were referred by an employee, please give their name": a name, not a yes/no.
  const asksName = typeof first === "boolean" && field.kind !== "checkbox" && /\b(their|his|her|the employee s|the person s|full)? ?names?\b|\bwho\b|\bnom\b|\bqui\b/.test(normalizeText(field.label));
  if (asksName && first === true) {
    entry.status = "unknown";
    entry.note = "name-not-in-profile";
    return entry;
  }
  if (first === false && (asksName || /\b(n\/a|not applicable|non applicable)\b/i.test(field.label))) entry.value = /^fr/i.test(field.lang ?? "") || /\bnom\b/.test(normalizeText(field.label)) ? "Non" : "N/A";
  else if (typeof first === "boolean") entry.value = first ? "Yes" : "No";
  else entry.value = String(first);
  entry.value = fitLength(entry.value, resolved.key, field.maxLength, entry.phoneCountryCode);
  entry.status = read.inferred ? "review" : "filled";
  return entry;
}

// A value longer than the box takes would be cut by the browser ("+33 6 12 34 56 78" in a
// 10-character box keeps "+33 6 12 3"). Numbers are rewritten to fit instead: the national number
// without its calling code, a postcode without its extension.
function fitLength(value, key, maxLength, callingCode) {
  if (!maxLength || value.length <= maxLength) return value;
  if (key === "identity.phone") {
    let digits = value.replace(/\D/g, "");
    const code = String(callingCode ?? "").replace(/\D/g, "");
    if (/^\s*(\+|00)/.test(value)) {
      digits = digits.replace(/^00/, "");
      if (code && digits.startsWith(code)) digits = digits.slice(code.length);
      // National format: a trunk 0 for the plans that use one (France, UK, Switzerland, Germany, NL).
      if (["33", "44", "41", "49", "31"].includes(code) && digits.length + 1 <= maxLength) digits = `0${digits}`;
    }
    if (digits.length <= maxLength) return digits;
  }
  if (/^address\.(postalCode|zip)/.test(key)) {
    const base = value.split(/[-\s]/)[0];
    if (base.length <= maxLength) return base;
  }
  return value;
}

// What a remembered answer gives for this page: its value with the company of the page, yes/no
// as booleans so the usual Yes/Oui/No/Non forms are tried. Anything but the very same question,
// and every essay, is shown "to check".
function memoryRead({ record, how }) {
  const render = (v) => renderAnswer(v, pageCompany);
  let value = Array.isArray(record.value) ? record.value.map(render).filter((v) => v !== null) : render(record.value);
  if (Array.isArray(value) && !value.length) value = null;
  if (typeof value === "string" && /^(yes|oui)$/i.test(value.trim())) value = true;
  else if (typeof value === "string" && /^(no|non)$/i.test(value.trim())) value = false;
  const inferred = how !== "exact" || record.family === "long" || record.override === true;
  return { value, inferred, note: record.override ? "memory-correction" : how === "exact" ? "memory" : "memory-similar" };
}

// The rule key of a field, or null: what the profile answers (the memory keeps the rest).
export function ruleKeyFor(field) {
  return field.kind === "file" ? null : resolveKey(field)?.key ?? null;
}

// The memory key of a field's question: its normalized label, with the page's company as {company}.
export function memoryQuestion(field, company = pageCompany) {
  const label = normalizeText(field.label);
  return label ? templateQuestion(label, company) : null;
}

// Rules first; the memory answers what they leave, and a correction made on this site wins.
function withMemory(field, resolved) {
  if (!pageMemory?.records?.length || field.kind === "file") return resolved;
  const question = memoryQuestion(field);
  if (resolved) {
    const fix = memoryLookup(pageMemory.records, field, question, { host: pageMemory.host, onlyOverrides: true });
    return fix ? { key: "memory", source: "memory", memory: fix } : resolved;
  }
  const hit = memoryLookup(pageMemory.records, field, question, { host: pageMemory.host });
  return hit ? { key: "memory", source: "memory", memory: hit } : null;
}

// A remembered answer that matches none of the options is not written as a guess.
function settleMemory(entry) {
  if (entry.source !== "memory" || entry.status === "skip") return entry;
  if (entry.note === "no-matching-option" || entry.value === null && entry.optionIndex < 0 && !entry.optionIndexes?.length && !entry.search && !entry.choice && !entry.check) {
    return { ...entry, status: "unknown", note: "memory-no-option", value: null, optionIndex: -1, optionIndexes: [], search: null, choice: null, searchStatus: null };
  }
  if (!entry.note || entry.note === "from-job-location") entry.note = entry.memoryHow === "exact" ? "memory" : "memory-similar";
  return entry;
}

// `documents`: stored files by kind ({ cv: { name, type, data }, coverLetter: ... }), may be absent.
// Title of the job the page is about (headings), set by planFill for the rules that need it.
let jobTitle = "";
// Company the page hires for ({ name, variants }, content/company.js), set by planFill.
let pageCompany = null;
// Remembered answers ({ records, host }), set by planFill.
let pageMemory = null;

export function planFill(fields, profile, { overwrite = false, jobRegion = null, documents = null, title = "", company = null, memory = null } = {}) {
  jobTitle = title;
  pageCompany = company;
  pageMemory = memory;
  // Repetitions count as instances for education and experience: the second "University/School"
  // of the page belongs to the second block even when its label has no number. Fields already
  // filled count too, so the numbering follows the page.
  // A field without a number that only shows up in some blocks ("Employer type other" after
  // "Other") belongs to the block of the last numbered field before it.
  // A single open editor must keep the profile entry identified by its exact company, even
  // when CV import or the portal ordered cards differently from the profile's priorities.
  const companies = fields.filter(f => resolveKey(f)?.key === "experience[0].company");
  const editorIndex = companies.length === 1 && companies[0].currentValue
    ? (profile.experience ?? []).findIndex(e => normalizeText(e.company) === normalizeText(companies[0].currentValue)) : -1;
  const counts = new Map();
  const lastBlock = new Map();
  let anchoredExperience = -1;
  let links = 0;
  return fields.map((field) => {
    let resolved = field.kind === "file" ? null : resolveKey(field);
    if (companies.length > 1 && resolved?.key === "experience[0].company") {
      anchoredExperience = field.currentValue ? (profile.experience ?? []).findIndex(e => normalizeText(e.company) === normalizeText(field.currentValue)) : -1;
    }
    if (companies.length > 1 && anchoredExperience >= 0 && /^experience\[0\]\./.test(resolved?.key ?? "")) {
      resolved = { ...resolved, key: resolved.key.replace("[0]", `[${anchoredExperience}]`) };
      return planOne(field, profile, overwrite, jobRegion, resolved, documents);
    }
    if (editorIndex >= 0 && /^experience\[0\]\./.test(resolved?.key ?? "")) {
      resolved = { ...resolved, key: resolved.key.replace("[0]", `[${editorIndex}]`) };
      return planOne(field, profile, overwrite, jobRegion, resolved, documents);
    }
    // "URL" repeated once per Website block: the profile's links in order.
    if (resolved?.key === "links.nth" && !/\d\s*$/.test(field.label)) field = { ...field, linkIndex: ++links };
    if (resolved && LIST_KEY.test(resolved.key)) {
      let n = resolved.instance;
      const languageList = /^(languages|programming)\[0\]\./.exec(resolved.key)?.[1];
      if (languageList && !resolved.numbered) {
        const anchor = resolved.key === `${languageList}[0].language`;
        if (anchor) lastBlock.set(languageList, (lastBlock.get(languageList) ?? 0) + 1);
        n = lastBlock.get(languageList) ?? 1;
      }
      const list = /^(education|experience)\[0\]/.exec(resolved.key)?.[1];
      if (list && resolved.part) {
        n = lastBlock.get(list) ?? 1; // parts of one field never count as another block
      } else if (list) {
        const degreeCategory = /\.degree$/.test(resolved.key) && /^(type of degree|degree type)$/.test(normalizeText(field.label)) ? "category" : "";
        const slot = `${resolved.key}|${datePartAsked(field.label, field.name) ?? ""}|${degreeCategory}`;
        const seen = counts.get(slot) ?? 0;
        // "Other Subject / Major", "Please specify": the free-text detail of the field above, same block.
        // "If you have selected 'Other' from the options above...", "the specific name of your degree course".
        const detail = /^(other|autre)\b|\bif other\b|\bplease specify\b|\bprecisez\b|\b(selected|chose|chosen|choose|picked|answered) (an )?other\b|\bnot (in|on) the list\b|\bspecific (name|title)\b|\bn est pas (dans|sur) la liste\b/i.test(normalizeText(field.label));
        if (resolved.numbered) lastBlock.set(list, n);
        else if (detail) n = Math.max(n, seen, lastBlock.get(list) ?? 1);
        else n = Math.max(n, seen + 1, lastBlock.get(list) ?? 1);
        if (!detail) counts.set(slot, Math.max(seen + 1, n));
      }
      resolved = { ...resolved, key: entryKey(profile, resolved.key, n) };
    }
    return settleMemory(planOne(field, profile, overwrite, jobRegion, withMemory(field, resolved), documents));
  });
}
