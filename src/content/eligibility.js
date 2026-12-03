// Can I apply? Reads the job posting for what decides it legally (visa sponsorship, right to work,
// citizenship, security clearance) and compares it with the profile's work authorization for the
// job's region. The popup shows the verdict and a badge goes on the page.
import { detectJobRegionContext } from "./job-context.js";
import { getByKey } from "../shared/profile-path.js";

const REGION_WORDS = [
  ["UK", /\b(uk|u\.k\.|united kingdom|great britain|britain|british|england|scotland|london|edinburgh|royaume uni)\b/i],
  // "US" in capitals only: "us" is a word ("join us").
  ["US", { test: (t) => /\b(US|USA|U\.S\.A?\.?)(?=\W|$)/.test(t) || /\b(united states|american|new york|etats unis|états-unis)\b/i.test(t) }],
  ["Switzerland", /\b(switzerland|swiss|suisse|schweiz|geneva|geneve|zurich|lausanne|basel)\b/i],
  ["EU", /\b(eu|e\.u\.|eea|european union|union europeenne|france|french|paris|germany|frankfurt|luxembourg|netherlands|amsterdam|ireland|dublin|spain|madrid|italy|milan|belgium|brussels)\b/i],
];

// What a sentence of the posting says. Order matters: a sentence gets the first kind that fits.
const SIGNALS = [
  // Only some nationals, or a clearance only they can get.
  ["citizens-only", /\b(must|need to|required to|should) (be|hold) (a |an )?(us|u\.s\.|american|uk|british|swiss|french|eu) (citizen|national|person|passport)s?\b|\b(us|u\.s\.|uk|british) (citizens?|nationals?) only\b|\b(citizenship|nationality) (is )?(required|mandatory)\b|\bnationalite (francaise|europeenne) (exigee|requise|obligatoire)\b/i],
  ["clearance", /\b(security clearance|sc clearance|dv clearance|developed vetting|bpss|itar|export control\w*|us person|u\.s\. person|habilitation (secret|defense|confidentiel)\w*)\b/i],
  // No sponsorship, or the right to work must already be there.
  ["no-sponsorship", /\b(unable to|cannot|can ?not|can't|do(es)? not|don't|doesn't|will not|won't|not (be )?able to|not in a position to|no)\b[^.]{0,50}\b(sponsor\w*|visa sponsorship|work permits?|work visas?)\b|\bwithout (the need for |requiring )?(current or future |any )?(visa |work permit |employer )?sponsorship\b|\bsponsorship (is )?not (available|offered|provided|possible)\b|\bne (pouvons|sommes) pas (en mesure de )?(sponsoriser|parrainer)\b|\baucun (parrainage|sponsoring) de visa\b|\b(require|need) a (work )?visa\b[^.]{0,80}\b(won't|will not|unable to|cannot|can't|not be able to)\b|\bdoes not qualify for (a |the )?[^.]{0,40}\bvisa\b/i],
  ["right-to-work", /\b(must|need to|should|required to|will need to)\b[^.]{0,30}\b(already )?(have|hold|possess|be granted)\b[^.]{0,30}\b(full |existing |valid |permanent |unrestricted )?(right to work|work authori[sz]ation|work permit|permission to work)\b|\bmust be (legally )?(authori[sz]ed|eligible|entitled) to work\b|\b(right to work|work authori[sz]ation) (is )?(required|essential|mandatory)\b|\bautorisation de travail (valide )?(en france )?(obligatoire|requise|exigee)\b/i],
  // The visa is the candidate's business: possible, but worth a look.
  ["visa-on-you", /\b(you will need to|you must|you are responsible for|candidates (must|need to)|vous devrez) (obtain|secure|arrange|obtenir)\w*\b[^.]{0,30}\b(visa|work permit|permit|permis)\b|\bunable to (proceed with|accept|consider) applications from candidates who (are unable to obtain|require|need)\b/i],
  // Sponsorship offered.
  ["sponsorship-offered", /\b(visa )?sponsorship (is |will be )?(available|offered|provided|possible|considered)\b|\bwe (can |will |are able to |do |may )?sponsor (work |employment )?(visas?|permits?)\b|\bwe (can|will|are able to|do|may) sponsor\b|\b(open to|happy to|willing to) sponsor\b|\bsponsor(ship)? (for|of) (a |the )?(skilled worker |tier 2 |h ?1 ?b |work )?visas?\b|\bskilled worker (visa )?sponsor(ship)?\b/i],
];

// Visible text of the posting: forms (the application itself) and the page chrome are left out, so a
// question such as "Will you require sponsorship?" is not read as the employer's policy.
function postingText(doc) {
  const body = doc.body;
  if (!body) return "";
  const clone = body.cloneNode(true);
  for (const el of clone.querySelectorAll("form, fieldset, label, select, input, textarea, button, nav, header, footer, script, style, noscript, template, [aria-hidden='true'], #candidat-marks-host, #candidat-eligibility-host, [data-candidat]")) el.remove();
  // Blocks end a sentence even without a full stop ("...this opening.</p><p>The salary").
  for (const el of clone.querySelectorAll("p, li, div, br, h1, h2, h3, h4, h5, h6, tr, td, dd, dt, section, article, blockquote")) el.append("\n");
  return String(clone.textContent ?? "").replace(/[ \t\r\f\v\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").slice(0, 80_000);
}

// A new sentence starts with a capital: "a U.S. citizen" stays one sentence.
const sentencesOf = (text) => text.split(/\n+|(?<=[.!?;])\s+(?=[A-ZÀ-Ý0-9«"(])|\s+[•·▪]\s+/).map((s) => s.trim()).filter((s) => s.length > 5 && s.length < 600);
const regionOf = (sentence) => REGION_WORDS.find(([, re]) => re.test(sentence))?.[0] ?? null;

// The demonyms a nationality answers "must be a ... citizen" with.
const NATIONALS = { US: /\b(american|us|united states)\b/i, UK: /\b(british|uk|united kingdom|english|scottish)\b/i,
  Switzerland: /\b(swiss|suisse)\b/i, EU: /\b(french|francais|german|italian|spanish|belgian|dutch|irish|portuguese|polish|austrian|luxembourgish|swedish|danish|finnish|greek|european)\b/i };

export function readPosting(doc = document) {
  const found = [];
  const regions = new Map();
  for (const sentence of sentencesOf(postingText(doc))) {
    const region = regionOf(sentence);
    if (region) regions.set(region, (regions.get(region) ?? 0) + 1);
    const kind = SIGNALS.find(([, re]) => re.test(sentence))?.[0];
    if (kind) found.push({ kind, region, text: sentence.slice(0, 220) });
  }
  found.regions = regions;
  return found;
}

// The region the posting is about when the page does not say it in a structured way: the only
// one it names, or the one it names much more than the others.
function mainRegion(regions) {
  const sorted = [...regions.entries()].sort((a, b) => b[1] - a[1]);
  if (!sorted.length) return null;
  return sorted.length === 1 || sorted[0][1] >= 2 * sorted[1][1] ? sorted[0][0] : null;
}

// { verdict: "yes" | "no" | "maybe" | null, region, authorized, reasons: [{ kind, text }] }.
// null: nothing in the posting and nothing known about the region: nothing to show.
export function checkEligibility({ profile, doc = document, jobRegion = null }) {
  const signals = readPosting(doc);
  const context = detectJobRegionContext(doc, []);
  const region = jobRegion ?? context.region ?? mainRegion(signals.regions);
  const relevant = signals.filter((s) => !s.region || !region || s.region === region);
  const auth = region ? getByKey(profile, `answers.workAuthorization${region}`) : null;
  const needs = region ? getByKey(profile, `answers.requiresSponsorship${region}`) : null;
  const authorized = auth === true || needs === false ? true : auth === false || needs === true ? false : null;
  const nationality = [].concat(getByKey(profile, "identity.nationality") ?? []).join(" ");
  const has = (kind) => relevant.filter((s) => s.kind === kind);
  const reasons = [];
  let verdict = null;

  const citizens = has("citizens-only");
  if (citizens.length) {
    const ok = citizens.every((s) => s.region && NATIONALS[s.region]?.test(nationality));
    verdict = ok ? "yes" : "no";
    reasons.push(...citizens);
  }
  const clearance = has("clearance");
  if (clearance.length && verdict !== "no") {
    // A clearance depends on more than the profile says: whoever is cleared decides.
    const national = region && NATIONALS[region]?.test(nationality);
    verdict = national ? verdict ?? "maybe" : "maybe";
    reasons.push(...clearance);
  }
  if (verdict !== "no") {
    const blocking = [...has("no-sponsorship"), ...has("right-to-work")];
    const offered = has("sponsorship-offered");
    const onYou = has("visa-on-you");
    if (authorized === true) {
      verdict = verdict ?? (blocking.length || offered.length || region ? "yes" : null);
      if (blocking.length) reasons.push(...blocking);
    } else if (authorized === false) {
      if (blocking.length) {
        verdict = "no";
        reasons.push(...blocking);
      } else if (offered.length) {
        verdict = verdict ?? "yes";
        reasons.push(...offered);
      } else {
        verdict = verdict ?? (region || onYou.length ? "maybe" : null);
        reasons.push(...onYou);
      }
    } else if (blocking.length || offered.length || onYou.length) {
      // Work authorization for this region not in the profile: show what the posting says.
      verdict = verdict ?? "maybe";
      reasons.push(...blocking, ...offered, ...onYou);
    }
  }
  // Nothing in the posting: only worth saying when the candidate needs a visa there.
  if (!reasons.length && !(verdict === "maybe" && authorized === false)) verdict = null;
  return { verdict, region, authorized, reasons: reasons.slice(0, 4).map(({ kind, text }) => ({ kind, text })) };
}

// --- Badge on the page (Shadow DOM, status colours of the wp.css kit) ---

const HOST_ID = "candidat-eligibility-host";
const LOOK = { yes: ["#18753c", "#fff", "Visa : OK"], no: ["#ce0500", "#fff", "Visa : non"], maybe: ["#b34000", "#fff", "Visa : à vérifier"] };

export function showBadge(result, doc = document) {
  doc.getElementById(HOST_ID)?.remove();
  // Only a sentence of the posting earns a badge: a verdict from the region alone stays in the popup.
  if (!result?.verdict || !result.reasons?.length) return false;
  const [background, color, title] = LOOK[result.verdict];
  const host = doc.createElement("div");
  host.id = HOST_ID;
  host.style.cssText = "all: initial; position: fixed; top: 12px; right: 12px; z-index: 2147483647;";
  const root = host.attachShadow({ mode: "open" });
  const box = doc.createElement("div");
  box.style.cssText = "font: 13px/1.5 'Public Sans', system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; color: #3a3a3a; background: #fff;"
    + " border: 1px solid #ddd; box-shadow: 0 6px 18px rgba(0,0,18,.16); width: 280px;";
  const bar = doc.createElement("div");
  bar.style.cssText = `display: flex; align-items: center; gap: 6px; padding: 6px 10px; background: ${background}; color: ${color}; font-weight: 700;`;
  const label = doc.createElement("span");
  label.textContent = title + (result.region ? ` (${{ EU: "UE", UK: "Royaume-Uni", Switzerland: "Suisse", US: "États-Unis", Other: "autre" }[result.region]})` : "");
  label.style.flex = "1";
  const close = doc.createElement("button");
  close.type = "button";
  close.textContent = "×";
  close.setAttribute("aria-label", "Fermer");
  close.style.cssText = `all: unset; cursor: pointer; padding: 0 4px; color: ${color}; font-weight: 700;`;
  close.addEventListener("click", () => host.remove());
  bar.append(label, close);
  const body = doc.createElement("div");
  body.style.cssText = "padding: 8px 10px 10px; display: grid; gap: 6px;";
  const lead = doc.createElement("div");
  lead.textContent = result.authorized === true ? "Ton profil dit que tu peux travailler dans cette zone."
    : result.authorized === false ? "Ton profil dit qu'il te faut un visa dans cette zone."
      : "Ton profil ne dit pas si tu peux travailler dans cette zone.";
  body.append(lead);
  for (const r of result.reasons.slice(0, 2)) {
    const quote = doc.createElement("div");
    quote.textContent = `« ${r.text} »`;
    quote.style.cssText = "color: #666; font-style: italic; border-left: 2px solid #ddd; padding-left: 8px;";
    body.append(quote);
  }
  box.append(bar, body);
  root.append(box);
  doc.documentElement.append(host);
  return true;
}
