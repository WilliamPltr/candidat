// The company the page is hiring for, and the ways a question or an answer can name it.
// Several sources vote: the job posting's structured data, the site name, the tenant or slug an
// ATS puts in its address, the page title, the logo.
import { normalizeText } from "../shared/normalize.js";

// Legal forms and generic words that are not the name itself ("Acme Group plc" -> "acme").
const SUFFIX = /\b(group|groupe|holdings?|sa|sas|sarl|se|ag|gmbh|kg|nv|bv|spa|ab|as|oy|plc|llc|llp|lp|ltd|limited|inc|incorporated|corp|corporation|co|company|cie|et cie|and co|international|global|careers?|jobs?|recrutement|recruiting|talent)\b/g;
// Words too common to stand for the company on their own (a variant made of one of them is dropped).
const COMMON = new Set(["the", "bank", "banque", "capital", "partners", "asset", "management", "investment", "investments",
  "financial", "finance", "services", "consulting", "securities", "private", "wealth", "markets", "advisors", "advisory",
  "solutions", "technologies", "technology", "digital", "energy", "health", "group", "us", "our", "de", "la", "le", "les",
  "des", "du", "et", "and", "of", "for", "new", "one", "first", "general", "national", "european", "france", "paris",
  "london", "apply", "job", "jobs", "career", "careers", "home", "portal", "candidate", "recruitment", "login", "sign"]);

// Hosts of the ATS and job boards themselves: their name is never the employer.
const ATS_NAMES = /^(workday|myworkdayjobs|myworkdaysite|greenhouse|lever|ashby|ashbyhq|smartrecruiters|icims|taleo|oracle|oraclecloud|successfactors|sapsf|jobvite|workable|bamboohr|teamtailor|recruitee|welcometothejungle|wttj|jobteaser|linkedin|indeed|glassdoor|avature|eightfold|phenom|phenompeople|brassring|kenexa|cornerstone|csod|personio|softgarden|jobs|careers|apply|boards|job boards|www|recruiting|talent|hr|fa|wd\d+|eu|us|em\d*|emea|career\d*)$/;

const ATS_DOMAIN = /(^|\.)(oraclecloud|successfactors|sapsf|taleo|icims|myworkdayjobs|myworkdaysite|myworkday|workday|greenhouse|lever|ashbyhq|smartrecruiters|jobvite|avature|eightfold|phenompeople|brassring|csod|cornerstoneondemand|workable|recruitee|teamtailor|bamboohr|personio|softgarden|welcometothejungle|jobteaser|linkedin|indeed|glassdoor|hrmos|beetween|flatchr|digitalrecruiters|talent-soft|talentsoft|cegid)\./;

// Tenant or slug an ATS puts in its address.
const HOST_RULES = [
  [/^([a-z0-9-]+)\.wd\d+\.myworkday(?:jobs|site)\.com$/, (h) => h[1]],
  [/^(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io$/, (h, path) => path[0]],
  [/^jobs\.(?:eu\.)?lever\.co$/, (h, path) => path[0]],
  [/^jobs\.ashbyhq\.com$/, (h, path) => path[0]],
  [/^(?:jobs|careers)\.smartrecruiters\.com$/, (h, path) => path[0]],
  [/^apply\.workable\.com$/, (h, path) => path[0]],
  [/^([a-z0-9-]+)\.(?:bamboohr|teamtailor|recruitee|jobvite|workable|breezy|personio)\.(?:com|de|co)$/, (h) => h[1]],
  [/^(?:careers-)?([a-z0-9-]+)\.icims\.com$/, (h) => h[1]],
  [/^([a-z0-9-]+)\.taleo\.net$/, (h) => h[1]],
  [/(?:^|\.)welcometothejungle\.com$/, (h, path) => (path[1] === "companies" ? path[2] : null)],
  [/(?:^|\.)jobteaser\.com$/, (h, path) => (path.includes("companies") ? path[path.indexOf("companies") + 1] : null)],
];

const squash = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
const words = (t) => normalizeText(t).split(" ").filter(Boolean);

// "credit-agricole" -> "Credit Agricole"
const unslug = (slug) => squash(String(slug).replace(/[-_+]+/g, " ").replace(/([a-z])([A-Z])/g, "$1 $2"));

// The part of a name that identifies it: legal forms and generic words removed.
export function coreName(name) {
  return normalizeText(name).replace(SUFFIX, " ").replace(/\s+/g, " ").trim();
}

function fromStructuredData(doc) {
  const names = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (Array.isArray(node)) return node.forEach(visit);
    const type = [].concat(node["@type"] ?? []).join(" ");
    if (/JobPosting/i.test(type)) {
      const org = node.hiringOrganization;
      const name = typeof org === "string" ? org : org?.name;
      if (name) names.push(name);
    }
    if (node["@graph"]) visit(node["@graph"]);
  };
  for (const script of doc.querySelectorAll('script[type="application/ld+json"]')) {
    try {
      visit(JSON.parse(script.textContent));
    } catch {}
  }
  return names;
}

function fromHost(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return [];
  }
  const host = parsed.hostname.toLowerCase();
  const path = parsed.pathname.split("/").filter(Boolean).map((p) => decodeURIComponent(p));
  for (const [re, pick] of HOST_RULES) {
    const m = re.exec(host);
    if (!m) continue;
    const slug = pick(m, path);
    return slug && !ATS_NAMES.test(slug.toLowerCase()) ? [unslug(slug)] : [];
  }
  // SAP SuccessFactors: "career5.successfactors.eu/career?company=acmeP".
  const sfCompany = /successfactors|sapsf/.test(host) ? parsed.searchParams.get("company") : null;
  if (sfCompany) return [unslug(sfCompany.replace(/(?:P|T|D)\d*$/, ""))];
  // Workday tenant in the path of a shared host ("wd3.myworkdaysite.com/recruiting/acme/...").
  const recruiting = path.indexOf("recruiting");
  if (/myworkdaysite\.com$/.test(host) && recruiting >= 0 && path[recruiting + 1]) return [unslug(path[recruiting + 1])];
  // Any other address of an ATS or job board says nothing about the employer.
  if (ATS_DOMAIN.test(host)) return [];
  // The employer's own career site: "careers.acme.com", "acme.com/careers", "jobs.acme.fr".
  const labels = host.split(".").filter((l) => !ATS_NAMES.test(l));
  const registrable = labels.length >= 2 ? labels[labels.length - 2] : null;
  return registrable && registrable.length > 2 && !/^(co|com|gouv|ac)$/.test(registrable) ? [unslug(registrable)] : [];
}

// "Job Application for Analyst at Acme" / "Analyst - Acme" / "Careers at Acme" / "Acme Careers".
function fromTitle(title) {
  const t = squash(title);
  const out = [];
  const at = /\b(?:at|chez|@)\s+([^|–—\-:]+?)\s*(?:$|[|–—:]|\s-\s)/i.exec(t);
  if (at) out.push(at[1]);
  const careers = /^(.+?)\s+(?:careers?|jobs|recrutement|carrieres?)\b/i.exec(t) ?? /\b(?:careers?|jobs|carrieres?|recrutement)\s+(?:at|chez|-|\|)\s+(.+?)$/i.exec(t);
  if (careers) out.push(careers[1]);
  for (const part of t.split(/\s+[|–—-]\s+/).slice(1)) if (part.split(" ").length <= 4) out.push(part);
  return out;
}

function fromLogo(doc) {
  const out = [];
  for (const img of doc.querySelectorAll('header img[alt], img[alt*="logo" i], [class*="logo" i] img[alt]')) {
    const alt = squash(img.getAttribute("alt")).replace(/\b(logo|company logo|home|accueil)\b/gi, "").trim();
    if (alt && alt.split(" ").length <= 5) out.push(alt);
    if (out.length >= 3) break;
  }
  return out;
}

const meta = (doc, name) => doc.querySelector(`meta[property="${name}"], meta[name="${name}"]`)?.getAttribute("content") ?? null;

// { name, variants } or null. `variants`: normalized forms a question may use (full name, core
// name, acronym), longest first so the longest one is replaced in a sentence.
export function detectCompany(doc = globalThis.document, url = globalThis.location?.href ?? "") {
  if (!doc) return null;
  const votes = new Map(); // core name -> { score, names }
  const vote = (names, weight) => {
    for (const raw of names) {
      const name = squash(raw);
      const core = coreName(name);
      if (!core || core.length < 2 || ATS_NAMES.test(core) || COMMON.has(core)) continue;
      // "BNP Paribas" and the host's "bnpparibas" are one vote.
      const key = core.replace(/ /g, "");
      const v = votes.get(key) ?? { score: 0, names: [] };
      v.score += weight;
      v.names.push(name);
      votes.set(key, v);
    }
  };
  vote(fromStructuredData(doc), 6);
  vote([meta(doc, "og:site_name"), meta(doc, "application-name"), meta(doc, "author")].filter(Boolean), 3);
  vote(fromHost(url), 3);
  vote(fromTitle(doc.title), 2);
  vote(fromLogo(doc), 1);
  // Votes for "Acme" and "Acme Corporate and Investment Banking" are for the same company.
  const cores = [...votes.keys()];
  for (const core of cores) {
    for (const other of cores) {
      if (core !== other && core.length >= 3 && other.startsWith(core)) votes.get(core).score += votes.get(other).score / 2;
    }
  }
  const best = [...votes.entries()].sort((a, b) => b[1].score - a[1].score)[0];
  if (!best) return null;
  const [, { names }] = best;
  // Display form: one with spaces and capitals ("BNP Paribas" over the host's "Bnpparibas").
  const name = [...names].sort((a, b) => (b.includes(" ") - a.includes(" ")) || (/[a-z][A-Z]|[A-Z]{2}/.test(b) - /[a-z][A-Z]|[A-Z]{2}/.test(a)))[0];
  return { name, variants: variantsOf(name, names) };
}

export function variantsOf(name, others = []) {
  const set = new Set();
  for (const n of [name, ...others]) {
    const full = normalizeText(n);
    const core = coreName(n);
    for (const v of [full, core]) if (v && !COMMON.has(v) && v.length >= 2) set.add(v);
    const w = words(core).filter((x) => !COMMON.has(x));
    // "Boston Consulting Group" -> "bcg"; "Credit Agricole CIB" -> "ca cib" is not made.
    const initials = words(n).filter((x) => !/^(of|the|and|et|de|du|des|la|le)$/.test(x)).map((x) => x[0]).join("");
    if (words(n).length >= 3 && initials.length >= 3) set.add(initials);
    if (w.length === 1 && w[0].length >= 4) set.add(w[0]);
  }
  return [...set].sort((a, b) => b.length - a.length);
}

// "have you worked at acme before" -> "have you worked at {company} before". Also "us", "this
// company", "our firm": they name the same employer.
const SELF_REFERENCE = /\b(this (company|firm|organi[sz]ation|bank|employer)|our (company|firm|organi[sz]ation|bank|group)|the (company|firm|bank)|cette (entreprise|societe|banque)|notre (entreprise|societe|banque|groupe))\b/g;
export function templateQuestion(normalizedQuestion, company) {
  let q = ` ${normalizedQuestion} `;
  for (const v of company?.variants ?? []) q = q.split(` ${v} `).join(" {company} ");
  q = q.replace(SELF_REFERENCE, "{company}");
  return q.trim().replace(/\s+/g, " ");
}

// An answer written for one company, kept with a placeholder so it serves the next one.
export function templateAnswer(value, company) {
  if (typeof value !== "string" || !company?.name) return value;
  const names = [company.name, ...company.variants.filter((v) => v.length >= 3)];
  let out = value;
  for (const n of names.sort((a, b) => b.length - a.length)) {
    const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"), "{company}");
  }
  return out;
}

export function renderAnswer(value, company) {
  if (typeof value !== "string" || !value.includes("{company}")) return value;
  return company?.name ? value.replaceAll("{company}", company.name) : null;
}
