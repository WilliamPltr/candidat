// Matching pipeline, phase 2 (no cache, no LLM yet):
//   autocomplete attribute -> input type -> label rules -> unknown.
// Produces one plan entry per field: what to write, and with which status.
import { normalizeText } from "../shared/normalize.js";
import { getByKey, isMissing } from "../shared/profile-path.js";
import { matchAutocomplete, matchRule } from "./rules.js";

// Generic questions whose answer depends on the job's country, stored per region in the profile.
const REGIONAL = {
  "answers.workAuthorization": "answers.workAuthorization",
  "answers.requiresSponsorship": "answers.requiresSponsorship",
};
const REGIONS = ["EU", "UK", "Switzerland", "US"];

// Value for `key`; regional keys fall back on the job region, or on the answer shared by every region.
// `inferred` is true when the job region was guessed from the page (the user must check it).
const LEVELS = {
  // Portal levels -> accepted synonyms, best first. CEFR codes are used when the label is unusual.
  native: ["native", "mother tongue", "langue maternelle", "bilingual", "c2"],
  fluent: ["fluent", "advanced", "proficient", "courant", "full professional", "c1"],
  intermediate: ["intermediate", "conversational", "working", "professional working", "b2", "b1", "intermediaire"],
  beginner: ["beginner", "basic", "elementary", "notions", "debutant", "a2", "a1"],
};

// Option candidates for a language level. The CEFR code decides when present (B2 -> Intermediate
// even if the profile's word is "Proficient"), then the profile's own word.
function levelCandidates(level, cefr) {
  const code = isMissing(cefr) ? null : normalizeText(cefr);
  const byCefr = code ? Object.values(LEVELS).find((syn) => syn.includes(code)) : null;
  if (byCefr) return byCefr;
  const word = isMissing(level) ? null : normalizeText(level);
  const family = word ? Object.values(LEVELS).find((syn) => syn.includes(word)) : null;
  return [...(word ? [word] : []), ...(family ?? [])];
}

// Company named in "Have you previously been employed by <Company>?", compared with the experiences.
function previouslyEmployed(profile, label) {
  const m = /\b(?:by|for|at|with|chez|pour|par)\s+(.+?)(?:\?|$| in | as | before)/i.exec(label);
  if (!m) return null;
  const company = normalizeText(m[1]).replace(/\b(group|groupe|sa|inc|plc|llc|ltd|cib|bank|banque|and|its|affiliates|subsidiaries)\b/g, "").trim();
  if (!company) return null;
  const past = (getByKey(profile, "experience[*].company") ?? []).map((c) => normalizeText(c));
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
  [/\bbachelor of science\b/, ["BSc", "BS", "B.Sc.", "Bachelor of Science"]],
  [/\bbachelor of arts\b/, ["BA", "Bachelor of Arts"]],
  [/\bbachelor of business\b/, ["BBA"]],
  [/\bbachelor of engineering\b/, ["BEng", "BE"]],
  [/\bmaster of science\b/, ["MSc", "MS", "Master of Science"]],
  [/\bmaster of arts\b/, ["MA"]],
  [/\bmaster in management\b|\bgrande ecole\b/, ["Grande Ecole de Commerce", "MSc", "Master"]],
  [/\bmba\b/, ["MBA"]],
  [/\bphd\b|\bdoctor/, ["PhD", "Doktor", "Dphil"]],
  [/\bbachelor\b/, ["Bachelor", "BSc", "BA"]],
  [/\bmaster\b/, ["Master", "MSc", "MA"]],
];
// The candidate's own order comes first ("BEng Hons", "BEng", "BSc Hons", "BSc"), then the wordings.
function degreeCandidates(profile, prefix) {
  const prefs = getByKey(profile, `${prefix}.degreePreferences`);
  const texts = ["degree", "officialTitle"].map((k) => getByKey(profile, `${prefix}.${k}`)).filter((v) => !isMissing(v));
  const forms = DEGREE_FORMS.filter(([re]) => texts.some((t) => re.test(normalizeText(t)))).flatMap(([, f]) => f);
  return [...(Array.isArray(prefs) ? prefs : []), ...texts, ...forms];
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

function readValue(profile, key, jobRegion, field = null) {
  const edu = /^(education\[\d+\])\.(studyLevel|degreeStatus)$/.exec(key);
  if (edu && edu[2] === "studyLevel") return { value: studyLevel(profile, edu[1]), inferred: false };
  if (edu && edu[2] === "degreeStatus") {
    const inProgress = getByKey(profile, `${edu[1]}.inProgress`);
    if (isMissing(inProgress)) return { value: null, inferred: false };
    return { value: inProgress ? ["Expected", "In progress", "Pursuing", "En cours"] : ["Obtained", "Completed", "Obtenu"], inferred: false };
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
const SOURCE_FALLBACK = ["website", "career site", "careers site", "careers page", "site internet", "site web", "internet site",
  "internet", "online", "job board", "linkedin"];
function synonyms(key, candidates) {
  if (key !== "answers.howDidYouHear") return candidates;
  return [...candidates, ...SOURCE_FALLBACK];
}

// Sources that leave a trace the company can check (attendance lists, referrals): never claimed.
const TRACEABLE_SOURCE = /\b(event|events|fair|forum|conference|webinar|meetup|salon|referral|referred|ambassador|recruiter|agency|diversity|program|society|association|newsletter|government)\b/;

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
  if (/DD\W*MM\W*(YYYY|AAAA)/.test(hint) || /JJ\W*MM\W*(YYYY|AAAA)/.test(hint)) return "DD/MM/YYYY";
  if (/MM\W*DD\W*(YYYY|AAAA)/.test(hint)) return "MM/DD/YYYY";
  if (/(YYYY|AAAA)\W*MM\W*DD/.test(hint)) return "YYYY-MM-DD";
  if (/(YYYY|AAAA)\W*MM/.test(hint)) return "YYYY-MM";
  if (/MM\W*(YYYY|AAAA)/.test(hint)) return "MM/YYYY";
  if (/^\W*(YYYY|AAAA)\W*$/.test(hint)) return "YYYY";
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
  }
  if (!format) {
    // No hint: guess a French-style format and ask the user to check it.
    format = date.d ? "DD/MM/YYYY" : "MM/YYYY";
    review = true;
  }
  const needsDay = format.includes("DD");
  const needsMonth = format.includes("MM");
  if ((needsMonth && !date.m) || (needsDay && !date.d)) review = true;
  const value = format
    .replace("YYYY", date.y)
    .replace("MM", date.m ?? "01")
    .replace("DD", date.d ?? "01");
  return { value, review };
}

const MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTHS_FR = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];

// "year" or "month" when the label asks for only that part of a date, else null.
function datePartAsked(label, name = "") {
  const byName = /--?(month|year)$/i.exec(name ?? "");
  if (byName) return byName[1].toLowerCase();
  const l = normalizeText(label);
  const year = /\b(year|annee)\b/.test(l);
  const month = /\b(month|mois)\b/.test(l);
  return year && !month ? "year" : month && !year ? "month" : null;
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
  const full = date.m ? [`${date.y}-${date.m}`, `${date.m}/${date.y}`, `${MONTHS_EN[monthIndex]} ${date.y}`, `${MONTHS_FR[monthIndex]} ${date.y}`] : [];
  return [...full, date.y];
}

const isDateKey = (key) => /(Date|Graduation|Start)$/.test(key);

// --- Option picking for select / radio ---

// `strict`: no "candidate contains the option" fallback. Preference lists use it: "White and Black"
// must not pick "Black" when the list has no mixed option.
function pickOption(options, candidates, booleanAnswer, strict = false) {
  const opts = options.map(normalizeText);
  const wanted = candidates.map(normalizeText).filter(Boolean);
  for (const w of wanted) {
    const exact = opts.indexOf(w);
    if (exact >= 0) return exact;
  }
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

// --- Plan ---

// A long select listing countries, labelled like a place ("Location", "Pays de résidence").
function isCountryList(field, label) {
  if (field.kind !== "select" || field.options.length < 100) return false;
  if (!/\b(location|country|pays|residence|region)\b/.test(label)) return false;
  const opts = new Set(field.options.map(normalizeText));
  return ["france", "germany", "spain", "italy"].filter((c) => opts.has(c)).length >= 3;
}

const LIST_KEY = /^(languages|education|experience|activities)\[0\]\./;

// Which profile entry a repeated block uses. Block 2 of the education is the partner school of a
// joint degree when there is one and the candidate presents it as an additional degree.
function entryKey(profile, key, n) {
  if (n <= 1) return key;
  const edu = /^education\[0\]\.(\w+)$/.exec(key);
  const joint = !isMissing(getByKey(profile, "education[0].jointSchool")) && getByKey(profile, "answers.studyingAdditionalDegree") === true;
  if (edu && joint) {
    if (n === 2) return /^school/.test(edu[1]) ? "education[0].jointSchool" : key;
    return key.replace("[0]", `[${n - 2}]`);
  }
  return key.replace("[0]", `[${n - 1}]`);
}

function resolveKey(field) {
  // Fields the site marks as internal ("HIDDEN FOR USE IN AUTOSCORES, DO NOT DELETE").
  if (/\bhidden\b|\bdo not (delete|use|fill)\b/i.test(field.label)) return null;
  const byAutocomplete = matchAutocomplete(field.autocomplete);
  if (byAutocomplete) return { key: byAutocomplete, source: "autocomplete" };
  if (field.kind === "email") return { key: "identity.email", source: "type" };
  if (field.kind === "tel") return { key: "identity.phone", source: "type" };
  // "Language instance 2" -> languages[1]. Other repeated blocks beyond the first (a second address)
  // are secondary: leave them alone.
  let label = normalizeText(field.label);
  const instance = /\binstance (\d+)\b/.exec(label);
  const n = instance ? Number(instance[1]) : 1;
  // "Start date (month)": the rules work on "start date", the part is read later from the label.
  label = label.replace(/\binstance \d+\b/, "").replace(/\s*\b(month|year|day|mois|annee|jour)$/, "").trim();
  const byRule = matchRule(label, normalizeText(field.section ?? ""), field.kind);
  // List entries keep "[0]" here: planFill picks the entry from the instance and the repetitions.
  if (byRule && n > 1) return LIST_KEY.test(byRule) ? { key: byRule, source: "rule", instance: n } : null;
  if (byRule) return { key: byRule, source: "rule", instance: 1 };
  if (n > 1) return null;
  if (isCountryList(field, label)) return { key: "address.country", source: "options" };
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
  ["cv", /\b(resume|cv|curriculum vitae|curriculum)\b/],
];
export function documentKind(label) {
  const l = normalizeText(label);
  return DOCUMENT_LABELS.find(([, re]) => re.test(l))?.[0] ?? null;
}

function planFile(entry, documents) {
  const kind = documentKind(entry.field.label);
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

function planOne(field, profile, overwrite, jobRegion, resolved, documents) {
  const entry = { field, status: "unknown", profileKey: null, source: null, value: null, optionIndex: -1, note: null };

  if (field.currentValue && !overwrite) return { ...entry, status: "skip", note: "already-filled" };
  if (field.kind === "file") return planFile(entry, documents);

  if (!resolved) return entry;
  entry.profileKey = resolved.key;
  entry.source = resolved.source;

  const read = readValue(profile, resolved.key, jobRegion, field);
  const raw = read.value;
  if (isMissing(raw)) {
    if (read.dependsOnCountry) {
      entry.status = "review";
      entry.note = "depends-on-country";
    } else entry.note = "missing-in-profile";
    return entry;
  }

  if (field.kind === "select" || field.kind === "radio") {
    const dated = isDateKey(resolved.key) ? dateCandidates(Array.isArray(raw) ? raw[0] : raw, field.label, field.name) : null;
    let { candidates, boolean } = dated ? { candidates: dated, boolean: false } : toCandidates(raw);
    candidates = synonyms(resolved.key, candidates);
    if (/^languages\[\d+\]\.level$/.test(resolved.key)) candidates = levelCandidates(raw, getByKey(profile, resolved.key.replace("level", "cefr")));
    if (/^education\[\d+\]\.degree$/.test(resolved.key)) candidates = degreeCandidates(profile, resolved.key.replace(/\.degree$/, ""));
    if (/^education\[\d+\]\.gpa$/.test(resolved.key)) candidates = gpaCandidates(raw, field.label);
    if (resolved.key === "diversity.ethnicityPreferences") candidates = ethnicityCandidates(raw);
    if (["identity.gender", "diversity.genderIdentity", "diversity.sexualOrientation", "diversity.pronouns"].includes(resolved.key)) {
      candidates = [...candidates, ...(SELF_ID_FORMS[normalizeText(raw)] ?? [])];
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
    // For sources, hide the traceable options from the picker (an empty text never matches).
    const options = resolved.key === "answers.howDidYouHear"
      ? field.options.map((o) => (TRACEABLE_SOURCE.test(normalizeText(o)) ? "" : o))
      : field.options;
    // Sources and degrees: candidates are a preference list, each one is tried fully before the
    // next ("BSc" must find "BSc / BS" before the generic "BA" finds "BA").
    const ordered = resolved.key === "answers.howDidYouHear" || /^education\[\d+\]\.(degree|studyLevel|degreeStatus)$/.test(resolved.key)
      || /^(diversity\.|identity\.gender$)/.test(resolved.key);
    entry.optionIndex = ordered
      ? candidates.reduce((found, c) => (found >= 0 ? found : pickOption(options, [c], false, true)), -1)
      : pickOption(options, candidates, boolean);
    entry.status = entry.optionIndex >= 0 && !read.inferred ? "filled" : "review";
    if (read.inferred) entry.note = "from-job-location";
    if (entry.optionIndex < 0) entry.note = "no-matching-option";
    return entry;
  }

  if (field.kind === "checkboxes") {
    // Tick every option matching one of the profile values (each language, for example).
    const values = Array.isArray(raw) ? raw : [raw];
    entry.optionIndexes = [...new Set(values.map((v) => pickOption(field.options, [String(v)], false)).filter((i) => i >= 0))];
    entry.status = entry.optionIndexes.length ? "filled" : "review";
    if (!entry.optionIndexes.length) entry.note = "no-matching-option";
    return entry;
  }

  if (field.kind === "checkbox") {
    // Only consents are ticked, and only when the profile says yes. Nothing is ever unticked.
    if (resolved.key === "answers.acceptConsents" && raw === true) {
      entry.status = "filled";
      entry.check = true;
      return entry;
    }
    entry.note = "unsupported-kind";
    return entry;
  }

  if (field.kind === "combobox") {
    entry.status = "unknown";
    entry.note = "unsupported-kind";
    return entry;
  }

  // Text-like fields.
  const first = Array.isArray(raw) ? raw[0] : raw;
  if (isDateKey(resolved.key) || field.kind === "date" || /date|naissance|birth/.test(normalizeText(field.label))) {
    const formatted = formatDate(first, field);
    if (formatted) {
      entry.value = formatted.value;
      entry.status = formatted.review ? "review" : "filled";
      return entry;
    }
  }
  if (typeof first === "boolean") entry.value = first ? "Yes" : "No";
  else entry.value = String(first);
  entry.status = read.inferred ? "review" : "filled";
  return entry;
}

// `documents`: stored files by kind ({ cv: { name, type, data }, coverLetter: ... }), may be absent.
export function planFill(fields, profile, { overwrite = false, jobRegion = null, documents = null } = {}) {
  // Repetitions count as instances for education and experience: the second "University/School"
  // of the page belongs to the second block even when its label has no number. Fields already
  // filled count too, so the numbering follows the page.
  const counts = new Map();
  return fields.map((field) => {
    let resolved = field.kind === "file" ? null : resolveKey(field);
    if (resolved && LIST_KEY.test(resolved.key)) {
      let n = resolved.instance;
      if (/^(education|experience)\[0\]/.test(resolved.key)) {
        const slot = `${resolved.key}|${datePartAsked(field.label, field.name) ?? ""}`;
        const seen = counts.get(slot) ?? 0;
        counts.set(slot, Math.max(seen + 1, n));
        n = Math.max(n, seen + 1);
      }
      resolved = { ...resolved, key: entryKey(profile, resolved.key, n) };
    }
    return planOne(field, profile, overwrite, jobRegion, resolved, documents);
  });
}
