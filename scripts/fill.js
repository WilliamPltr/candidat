// Development trigger: runs "Remplir" on a tab of the dev Firefox, as the popup button does, and
// prints the report. Fills only: nothing on the page is clicked.
//   node scripts/fill.js [--url <part of the tab's address>] [--open <public page>] [--close]
// --open opens the page in a background tab first (nothing is clicked in it); --close closes the
// pages opened that way once the fill is done.
// Needs `npm run dev:debug`, `npm run watch`, and the access granted once in Options >
// "Pilotage de développement".
const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : null);
let url = arg("--url");
const toOpen = arg("--open"); // a public page to open in a background tab first
const relay = async (body) => (await fetch("http://127.0.0.1:9333", { method: "POST", body: JSON.stringify(body) })).json();

let data;
try {
  if (toOpen) {
    const opened = await relay({ command: "open", url: toOpen });
    if (opened.error) throw new Error(opened.error);
    url = opened.result.url; // this exact tab, whatever --url says
  }
  data = await relay({ command: "fill", url });
  if (process.argv.includes("--close")) await relay({ command: "close" });
} catch {
  console.error("Le relais est introuvable. Lance d'abord : npm run dev:debug, puis npm run watch.");
  process.exit(1);
}
if (data.error) {
  console.error(data.error);
  process.exit(1);
}
const r = data.result ?? {};
if (r.error === "permission") {
  console.error("Accès non accordé : Options > Pilotage de développement > Autoriser.");
  process.exit(1);
}
if (r.error) {
  console.error(`Échec : ${r.error}`);
  process.exit(1);
}
const rep = r.report ?? {};
console.log(`${r.url}\n${rep.filled} remplis, ${rep.review} à vérifier, ${rep.unknown} à compléter, ${rep.replaced ?? 0} remplacés, ${rep.blocksAdded ?? 0} blocs et ${rep.itemsAdded ?? 0} langues ajoutés.`);
