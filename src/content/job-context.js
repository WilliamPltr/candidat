// Where is the job? Answers such as work authorization depend on it (EU / UK / Switzerland / US / Other).
// Reads the posting's location blocks and meta tags, never the form itself.
import { normalizeText } from "../shared/normalize.js";

const REGIONS = {
  EU: ["france", "paris", "lyon", "marseille", "bordeaux", "lille", "toulouse", "nice", "germany", "deutschland", "berlin",
    "frankfurt", "munich", "munchen", "hamburg", "spain", "madrid", "barcelona", "italy", "milan", "rome", "netherlands",
    "amsterdam", "belgium", "brussels", "bruxelles", "luxembourg", "ireland", "dublin", "portugal", "lisbon", "austria",
    "vienna", "sweden", "stockholm", "denmark", "copenhagen", "finland", "helsinki", "poland", "warsaw", "greece", "athens",
    "czech republic", "prague"],
  UK: ["united kingdom", "uk", "england", "scotland", "wales", "london", "edinburgh", "manchester", "birmingham", "glasgow"],
  Switzerland: ["switzerland", "suisse", "schweiz", "zurich", "geneva", "geneve", "lausanne", "basel", "bale", "lugano", "zug", "bern", "berne"],
  US: ["united states", "usa", "new york", "san francisco", "chicago", "boston", "los angeles", "seattle", "washington dc",
    "baltimore", "purchase", "jersey city", "houston", "dallas", "atlanta", "miami", "denver", "philadelphia", "salt lake city",
    "princeton", "wilmington", "charlotte", "stamford", "greenwich", "pittsburgh", "minneapolis", "columbus", "phoenix", "austin",
    "detroit", "jacksonville", "nashville", "san jose", "palo alto", "menlo park", "new jersey", "california", "texas",
    // Regions named by employers ("Summer Internship Program - AMERS"): the Americas are mostly US roles.
    "amers", "amer", "americas", "north america"],
  // Rest of the world: one shared answer (usually "needs a visa") for every other financial centre.
  Other: ["apac", "asia pacific", "asia", "hong kong", "singapore", "japan", "tokyo", "china", "beijing", "shanghai", "india", "mumbai", "bangalore",
    "south korea", "seoul", "australia", "sydney", "melbourne", "canada", "toronto", "montreal", "vancouver", "dubai",
    "abu dhabi", "united arab emirates", "saudi arabia", "riyadh", "qatar", "doha", "israel", "tel aviv", "brazil",
    "sao paulo", "mexico", "south africa", "johannesburg"],
};

const LOCATION_SELECTOR = [
  '[class*="location" i]', '[data-qa*="location" i]', '[data-automation-id*="location" i]',
  '[itemprop="jobLocation"]', '[id*="location" i]',
  '[data-ui="job-location-tooltip"]',
].join(", ");

// Menus list other applications ("My applications": London, Paris...): never read them.
const IGNORED = "nav, [role=menu], [role=navigation], .dropdown-menu, form, label";

function locationTexts(doc) {
  const texts = [];
  // Headings often carry the location: "Application For ... Internship - (Seattle)".
  for (const h of doc.querySelectorAll("h1, h2")) {
    if (h.closest(IGNORED)) continue;
    const t = h.textContent.trim();
    if (t && t.length <= 200) texts.push(t);
    // Some posting summaries use "Location" as a heading and the place in the next paragraph.
    if (/^(location|locations|job location|lieu du poste)$/i.test(t)) {
      const place = h.nextElementSibling;
      if (place?.tagName === "P" && !place.querySelector("input, select, textarea") && place.textContent.trim().length <= 120) {
        texts.push(place.textContent.trim());
      }
    }
  }
  // The job's address often names its place: Workday ".../job/Miami/2027-...".
  const path = doc.location?.pathname ?? "";
  for (const m of path.matchAll(/\/job\/([^/]+)\//gi)) texts.push(decodeURIComponent(m[1]).replace(/[-_]+/g, " "));
  for (const meta of doc.querySelectorAll('meta[name^="twitter:label"]')) {
    if (!/location|lieu/i.test(meta.getAttribute("value") ?? meta.content ?? "")) continue;
    const data = doc.querySelector(`meta[name="${meta.getAttribute("name").replace("label", "data")}"]`);
    if (data) texts.push(data.getAttribute("value") ?? data.content ?? "");
  }
  for (const el of doc.querySelectorAll(LOCATION_SELECTOR)) {
    // Form fields ("Current location") describe the candidate, not the job.
    if (el.closest(IGNORED) || el.matches("input, select, textarea")) continue;
    const t = el.textContent.trim();
    if (t && t.length <= 120) texts.push(t);
  }
  return texts;
}

// Answers the candidate already gave about the job itself ("What Region are you applying to?",
// a city in a "Position Preference" section). Fields about the candidate (current location,
// address) never count.
const JOB_FIELD = /\b(applying|apply|applied)\b|\b(position|job|role|work|office|preferred|desired) (location|city|region|country|office)\b|\blocation of (the )?(role|position|job)\b/;
const JOB_SECTION = /\b(position|role|job|poste|preference|opportunit)/;
const CANDIDATE_FIELD = /\b(current|home|residence|address|nationality|citizenship|alternative)\b/;
function chosenJobPlaces(fields) {
  return fields.filter((f) => f.currentValue && ["select", "radio", "combobox", "checkboxes"].includes(f.kind))
    .filter((f) => {
      const label = normalizeText(f.label);
      if (CANDIDATE_FIELD.test(label)) return false;
      return JOB_FIELD.test(label) || (!/\byour\b/.test(label) && /\b(city|region|location|office|country)\b/.test(label) && JOB_SECTION.test(normalizeText(f.section ?? "")));
    })
    .map((f) => f.currentValue);
}

// "EU" | "UK" | "Switzerland" | "US" | "Other" | null when unknown or ambiguous.
// `fields`: the form as extracted, for the job's place chosen in it.
function regionsIn(texts) {
  const scores = Object.fromEntries(Object.keys(REGIONS).map((r) => [r, 0]));
  for (const text of texts) {
    const t = ` ${normalizeText(text)} `;
    for (const [region, names] of Object.entries(REGIONS)) {
      if (names.some((n) => t.includes(` ${n} `))) scores[region]++;
    }
  }
  return Object.keys(scores).filter(region => scores[region] > 0);
}

// Explicit office choices disambiguate a multi-location posting. An ambiguous posting must
// not inherit another job's automatically remembered region from the same ATS hostname.
export function detectJobRegionContext(doc = document, fields = []) {
  const selected = regionsIn(chosenJobPlaces(fields));
  const regions = selected.length ? selected : regionsIn(locationTexts(doc));
  return { region: regions.length === 1 ? regions[0] : null, ambiguous: regions.length > 1 };
}

export function detectJobRegion(doc = document, fields = []) {
  return detectJobRegionContext(doc, fields).region;
}
