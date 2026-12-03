// Visa check of a job posting from the command line, with the extension's own rules (src/content/eligibility.js).
// Used by the candidat-apply skill (posting.py) on postings fetched as text.
//
//   node scripts/eligibility.mjs <posting.md|.html|.txt> <profile.json> [--region UK|EU|US|Switzerland]
//
// Prints { verdict: "yes" | "no" | "maybe" | null, region, authorized, reasons: [{ kind, text }] }.
import { readFile } from "node:fs/promises";
import { JSDOM } from "jsdom";
import { checkEligibility } from "../src/content/eligibility.js";
import { normalizeProfile } from "../src/shared/profile-schema.js";

const [postingPath, profilePath] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const regionArg = process.argv.includes("--region") ? process.argv[process.argv.indexOf("--region") + 1] : null;
if (!postingPath || !profilePath) {
  console.error("Usage: node scripts/eligibility.mjs <posting> <profile.json> [--region UK|EU|US|Switzerland]");
  process.exit(2);
}
const raw = await readFile(postingPath, "utf8");
const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const html = /<\/(p|div|li|body)>/i.test(raw) ? raw : `<body>${raw.split(/\n/).map((l) => `<p>${escape(l)}</p>`).join("")}</body>`;
const { window } = new JSDOM(html);
const profile = normalizeProfile(JSON.parse(await readFile(profilePath, "utf8")));
const result = checkEligibility({ profile, doc: window.document, jobRegion: regionArg });
console.log(JSON.stringify(result, null, 1));
