// Where is the job? Answers such as work authorization depend on it (EU / UK / Switzerland / US).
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
    "baltimore", "purchase", "jersey city", "houston", "dallas", "atlanta", "miami", "denver", "philadelphia", "salt lake city"],
};

const LOCATION_SELECTOR = [
  '[class*="location" i]', '[data-qa*="location" i]', '[data-automation-id*="location" i]',
  '[itemprop="jobLocation"]', '[id*="location" i]',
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
  }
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

// "EU" | "UK" | "Switzerland" | "US" | null when unknown or ambiguous.
export function detectJobRegion(doc = document) {
  const scores = Object.fromEntries(Object.keys(REGIONS).map((r) => [r, 0]));
  for (const text of locationTexts(doc)) {
    const t = ` ${normalizeText(text)} `;
    for (const [region, names] of Object.entries(REGIONS)) {
      if (names.some((n) => t.includes(` ${n} `))) scores[region]++;
    }
  }
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  if (ranked[0][1] === 0 || ranked[0][1] === ranked[1][1]) return null;
  return ranked[0][0];
}
