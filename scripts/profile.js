// Sends the project's profile.json to the extension of the dev Firefox (replaces the import in the
// options). Needs `npm run dev:debug`, `npm run watch`, and the options page open with the access
// granted ("Pilotage de développement"), which is the case after a reload on its own.
let data;
try {
  const res = await fetch("http://127.0.0.1:9333", { method: "POST", body: JSON.stringify({ command: "profile" }) });
  data = await res.json();
} catch {
  console.error("Le relais est introuvable. Lance d'abord : npm run dev:debug, puis npm run watch.");
  process.exit(1);
}
if (data.error || !data.result?.ok) {
  console.error(data.error ?? `Échec : ${data.result?.error}`);
  process.exit(1);
}
console.log(`Profil enregistré dans l'extension (${data.result.saved} sections).`);
