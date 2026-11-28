import { MSG } from "../shared/messages.js";

const $ = (id) => document.getElementById(id);
const ATS_LABELS = { generic: "Générique" };
const REGION_LABELS = { EU: "UE", UK: "Royaume-Uni", Switzerland: "Suisse", US: "États-Unis", Other: "reste du monde" };
const ERRORS = {
  "no-profile": "Profil vide. Remplis-le dans les options.",
  "page-unavailable": "Impossible de lire cette page. Ouvre un formulaire de candidature.",
};

let frameOrigin = null;
function showReport(report) {
  frameOrigin = report.frameNeedsAccess ?? null;
  $("next-btn").hidden = !(report.unknown + report.review + report.ai);
  $("frame-hint").hidden = !frameOrigin;
  if (frameOrigin) $("frame-origin").textContent = new URL(frameOrigin).hostname;
  $("ats").textContent = ATS_LABELS[report.ats] ?? report.ats;
  $("n-filled").textContent = report.filled;
  $("n-ai").textContent = report.ai;
  $("n-review").textContent = report.review;
  $("n-unknown").textContent = report.unknown;
  const bar = $("progress");
  bar.replaceChildren();
  for (const [status, cls] of [["filled", "c-lime"], ["ai", "c-grape"], ["review", "c-tan"], ["unknown", "c-straw"]]) {
    if (!report[status]) continue;
    const seg = document.createElement("span");
    seg.className = cls;
    seg.style.width = `${(report[status] / report.total) * 100}%`;
    bar.append(seg);
  }
  bar.setAttribute("aria-label", `${report.total} champs : ${report.filled} remplis, ${report.ai} par IA, ${report.review} à vérifier, ${report.unknown} non reconnus`);
  const blocks = report.blocksAdded ? ` ${report.blocksAdded} bloc${report.blocksAdded > 1 ? "s" : ""} ajouté${report.blocksAdded > 1 ? "s" : ""}.` : "";
  const items = report.itemsAdded ? ` ${report.itemsAdded} langue${report.itemsAdded > 1 ? "s" : ""} ajoutée${report.itemsAdded > 1 ? "s" : ""}.` : "";
  const replaced = report.replaced ? ` ${report.replaced} valeur${report.replaced > 1 ? "s" : ""} de la page remplacée${report.replaced > 1 ? "s" : ""} par ton profil.` : "";
  const kept = report.skipped ? ` ${report.skipped} déjà rempli${report.skipped > 1 ? "s" : ""}, laissé${report.skipped > 1 ? "s" : ""} tel${report.skipped > 1 ? "s" : ""} quel${report.skipped > 1 ? "s" : ""}.` : "";
  // Many unrecognised or doubtful fields: suggest saving the page so its structure can be analysed.
  $("hint").hidden = !(report.total >= 4 && (report.unknown + report.review) / report.total > 0.4);
  $("n-unknown").parentElement.title = "Champs obligatoires que l'extension n'a pas su remplir";
  const zone = report.jobRegion
    ? ` Zone du poste : ${REGION_LABELS[report.jobRegion]}${report.jobRegionManual ? "" : " (détectée)"}.`
    : " Zone du poste inconnue : choisis-la pour les questions de visa.";
  const remembered = report.memory ? ` ${report.memory} réponse${report.memory > 1 ? "s" : ""} reprise${report.memory > 1 ? "s" : ""} de la mémoire.` : "";
  const AI_ERRORS = { "no-key": "ajoute une clé API dans les options pour que l'IA réponde aux questions restantes",
    "bad-key": "clé API refusée", "rate-limited": "quota atteint, réessaie plus tard", "provider-down": "service indisponible",
    timeout: "pas de réponse à temps", network: "réseau injoignable", refused: "requête refusée", "bad-request": "requête rejetée" };
  const aiNote = report.aiError && AI_ERRORS[report.aiError] ? ` IA : ${AI_ERRORS[report.aiError]}.` : "";
  const company = report.company ? ` Entreprise : ${report.company}.` : "";
  const ignored = report.ignored ? ` ${report.ignored} facultatif${report.ignored > 1 ? "s" : ""} ignoré${report.ignored > 1 ? "s" : ""}.` : "";
  const blocking = report.unknown ? ` ${report.unknown} obligatoire${report.unknown > 1 ? "s" : ""} à compléter.` : "";
  $("step").textContent = report.total ? `${report.total} champs analysés.${blocking}${remembered}${blocks}${items}${replaced}${kept}${ignored}${aiNote}${company}${zone}${report.inFrame ? " Formulaire rempli dans son cadre." : ""}` : `Aucun champ à remplir sur cette page.${kept}${ignored}`;
}

async function send(type, extra = {}) {
  const response = await browser.runtime.sendMessage({ type, ...extra });
  if (!response?.ok) {
    $("step").textContent = ERRORS[response?.error] ?? "Une erreur est survenue. Réessaie.";
    return null;
  }
  return response;
}

$("fill-btn").addEventListener("click", async () => {
  $("fill-btn").disabled = true;
  $("progress").classList.add("busy");
  $("step").textContent = "Remplissage en cours...";
  const response = await send(MSG.FILL_PAGE);
  $("progress").classList.remove("busy");
  $("fill-btn").disabled = false;
  if (response) showReport(response.report);
});

$("clear-btn").addEventListener("click", async () => {
  if (await send(MSG.CLEAR_MARKS)) {
    showReport({ ats: "generic", total: 0, filled: 0, ai: 0, review: 0, unknown: 0, skipped: 0, ignored: 0 });
    $("step").textContent = "Repères effacés.";
  }
});

$("save-link").addEventListener("click", async (e) => {
  e.preventDefault();
  $("step").textContent = "Enregistrement de la page...";
  const response = await send(MSG.SAVE_FIXTURE);
  if (response) $("step").textContent = `Page enregistrée dans fixtures/ (${response.filename}, ${response.kilobytes} Ko).`;
});

const STATUS_WORDS = { unknown: "à compléter", review: "à vérifier", ai: "rempli par l'IA, à vérifier" };
$("next-btn").addEventListener("click", async () => {
  const response = await send(MSG.NEXT_FIELD);
  if (!response) return;
  $("step").textContent = response.left
    ? `${response.position}/${response.left} : « ${response.label} » (${STATUS_WORDS[response.status]}).`
    : "Plus rien à compléter ni à vérifier.";
});

// Access to the site of an embedded form: asked for that site only, from the user's click.
$("frame-grant").addEventListener("click", async (e) => {
  e.preventDefault();
  if (!frameOrigin) return;
  const granted = await browser.permissions.request({ origins: [`${frameOrigin}/*`] }).catch(() => false);
  $("step").textContent = granted ? "Accès accordé. Clique sur Remplir." : "Accès refusé : le cadre ne peut pas être rempli.";
  if (granted) $("frame-hint").hidden = true;
});

$("learn-link").addEventListener("click", async (e) => {
  e.preventDefault();
  $("step").textContent = "Mémorisation des réponses...";
  const response = await send(MSG.LEARN_PAGE);
  if (!response) return;
  $("step").textContent = response.seen
    ? `${response.seen} réponse${response.seen > 1 ? "s" : ""} mémorisée${response.seen > 1 ? "s" : ""}. Elles seront proposées sur les prochains formulaires.`
    : "Rien de nouveau à retenir : les réponses de cette page viennent déjà de ton profil.";
});

// Visa check of the posting, as soon as the popup opens (shared with the badge on the page).
const VISA = { yes: ["c-lime", "Visa : tu peux postuler."], no: ["c-straw", "Visa : cette offre t'exclut."], maybe: ["c-tan", "Visa : à vérifier."] };
const ZONES = { EU: "UE", UK: "Royaume-Uni", Switzerland: "Suisse", US: "États-Unis", Other: "reste du monde" };
browser.runtime.sendMessage({ type: MSG.CHECK_ELIGIBILITY }).then((r) => {
  if (!r?.ok || !r.verdict) return;
  const [dot, title] = VISA[r.verdict];
  $("visa-dot").className = `dot ${dot}`;
  $("visa-title").textContent = title;
  const why = r.reasons?.[0]?.text;
  const silent = !why && r.authorized === false ? "Il te faut un visa dans cette zone et l'offre n'en parle pas." : "";
  $("visa-reason").textContent = [r.region ? `Zone : ${ZONES[r.region]}.` : "", silent, why ? `« ${why.length > 140 ? `${why.slice(0, 140)}…` : why} »` : ""].filter(Boolean).join(" ");
  $("visa").hidden = false;
}, () => {});

// Zone of the job, remembered per site. "Automatique" lets the page tell (or a previous step).
send(MSG.GET_JOB_REGION).then((r) => {
  if (r?.manual) $("job-region").value = r.region;
});
$("job-region").addEventListener("change", async (e) => {
  if (await send(MSG.SET_JOB_REGION, { region: e.target.value })) {
    $("step").textContent = e.target.value ? "Zone enregistrée pour ce site. Clique sur Remplir." : "Zone automatique pour ce site.";
  }
});

$("options-link").addEventListener("click", (e) => {
  e.preventDefault();
  browser.runtime.openOptionsPage();
  window.close();
});
