// Analyses the pages saved in fixtures/ against profile.json: what the extension cannot fill and why.
// Usage: npm run analyze [-- fixtures/file.html]   (default: every fixture, newest first)
// Prints labels and profile keys only, never profile values.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { JSDOM } from "jsdom";
import { normalizeProfile } from "../src/shared/profile-schema.js";

const root = new URL("../", import.meta.url);
const profilePath = new URL("profile.json", root);
const profile = normalizeProfile(JSON.parse(readFileSync(
  existsSync(profilePath) ? profilePath : new URL("context/profile.example.json", root), "utf8")));

const args = process.argv.slice(2);
const files = args.length ? args : readdirSync(new URL("fixtures/", root))
  .filter((f) => /\.(html|md)$/.test(f) && f !== "README.md")
  .map((f) => `fixtures/${f}`)
  .sort((a, b) => statSync(new URL(b, root)).mtimeMs - statSync(new URL(a, root)).mtimeMs);

const short = (text, n = 70) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

for (const file of files) {
  const dom = new JSDOM(readFileSync(new URL(file, root), "utf8"));
  globalThis.window = dom.window;
  globalThis.document = dom.window.document;
  const { extractFields } = await import("../src/content/extract.js");
  const { planFill } = await import("../src/content/match.js");
  const { detectJobRegion } = await import("../src/content/job-context.js");
  const jobRegion = detectJobRegion(document);
  const plan = planFill(extractFields(document), profile, { jobRegion });

  // Statuses recorded by the extension in Firefox (when the snapshot was taken after a fill).
  const embedded = document.getElementById("candidat-fill-report");
  const real = embedded ? JSON.parse(embedded.textContent) : null;
  const realById = new Map((real?.fields ?? []).map((f) => [f.fieldId, f]));

  const required = [];
  const review = [];
  const optional = [];
  for (const e of plan) {
    if (e.status === "skip") continue;
    const status = realById.get(e.field.fieldId)?.status ?? e.status;
    const label = short(e.field.label || `(sans libellé, ${e.field.fieldId})`);
    const kind = `[${e.field.kind}${e.field.options ? `, ${e.field.options.length} options : ${short(e.field.options.slice(0, 4).join(" / "), 50)}` : ""}]`;
    const missing = e.note === "missing-in-profile";
    if (status === "unknown" || status === "ignored" || missing) {
      if (!e.field.required) {
        optional.push(label);
        continue;
      }
      required.push(missing ? `${label}  -> ajoute « ${e.profileKey} » au profil` : `${label}  ${kind}  -> aucune règle`);
    } else if (status === "review") {
      review.push(`${label}  -> ${e.profileKey ?? "?"}${e.note === "depends-on-country" ? " (dépend du pays du poste, zone inconnue)" : e.note === "from-job-location" ? ` (réponse ${jobRegion}, d'après le lieu du poste)` : ""}${e.note === "no-matching-option" ? ` (aucune option ne correspond : ${short(e.field.options.slice(0, 4).join(" / "), 50)})` : ""}`);
    }
  }

  console.log(`\n=== ${file}  (${document.title})  zone du poste : ${jobRegion ?? "inconnue"}`);
  if (real) console.log(`Rapport Firefox du ${real.at} : ${real.report.filled} remplis, ${real.report.review} à vérifier, ${real.report.unknown} à compléter, ${real.report.ignored ?? 0} facultatifs ignorés`);
  else console.log("Pas de rapport Firefox dans ce fichier : statuts recalculés ici.");
  console.log(`\nObligatoires à compléter (${required.length}) :`);
  required.forEach((r) => console.log(`  - ${r}`));
  console.log(`\nÀ vérifier (${review.length}) :`);
  review.forEach((r) => console.log(`  - ${r}`));
  console.log(`\nFacultatifs ignorés (${optional.length}) : ${short(optional.join(" | "), 300)}`);
}
