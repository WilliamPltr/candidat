// What Claude (or anyone driving the page) reads after "Remplir avec Candidat", and the guarded
// "Étape suivante vérifiée": the extension moves to the next step of a form only when the page is
// complete, and never sends anything (src/shared/navigation-rules.js).
import { deepQuery, extractFields, isVisible } from "./extract.js";
import { FINAL, allowedAction, finalReviewHeading } from "../shared/navigation-rules.js";
import { normalizeText } from "../shared/normalize.js";

export const PANEL_ID = "candidat-bridge";
const squash = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const cut = (text, n = 90) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

// Elements of the Candidat panel itself are never part of the form.
function inPanel(el) {
  for (let node = el; node; node = node.getRootNode?.()?.host ?? null) {
    if (node.closest?.(`#${PANEL_ID}`)) return true;
    if (node.getRootNode?.() === node) break;
  }
  return false;
}

// Fields of the form as the page holds them now (the panel's own boxes excluded).
function liveFields(doc) {
  return extractFields(doc).filter((f) => !inPanel(f.element) && (f.kind === "file" || f.kind === "radio" || f.kind === "checkboxes" || isVisible(f.element)));
}

function shown(field) {
  const v = field.currentValue;
  if (v === null || v === undefined || v === "") return "";
  if (field.kind === "checkbox") return v === "true" ? "coché" : "";
  return cut(squash(v), 70);
}

const label = (field) => cut(squash(field.label || field.placeholder || field.question || "(sans libellé)"), 80);
const kindText = (field) => ({ select: "choix", radio: "choix", combobox: "liste", listbox: "liste", checkbox: "case", checkboxes: "cases", file: "fichier", textarea: "texte" })[field.kind] ?? "texte";

function choices(field) {
  const options = (field.options ?? []).map(squash).filter((o) => o && !/^(select|choose|s[ée]lectionner|choisir|--|please select)/i.test(o));
  if (!options.length || options.length > 12) return "";
  return ` : ${options.map((o) => cut(o, 40)).join(" | ")}`;
}

// Errors the page shows: fields it marks invalid, alert boxes, error messages next to fields.
export function pageErrors(doc = document) {
  const found = [];
  for (const f of liveFields(doc)) if (f.invalid && isVisible(f.element)) found.push(`${label(f)} : valeur refusée par la page`);
  const seen = new Set();
  for (const el of deepQuery(doc, '[role="alert"], [aria-live="assertive"], .error, .errors, .error-message, .field-error, .invalid-feedback, [class*="error-message"], [class*="errorMessage"], [class*="field-error"], [data-automation-id="errorMessage"]')) {
    if (inPanel(el) || !isVisible(el)) continue;
    const text = squash(el.textContent);
    if (!text || text.length > 200 || seen.has(text)) continue;
    seen.add(text);
    found.push(cut(text, 120));
  }
  return found.slice(0, 8);
}

function headings(doc) {
  return deepQuery(doc, 'h1, h2, h3, [role="heading"]').filter((h) => !inPanel(h) && isVisible(h)).map((h) => squash(h.textContent)).filter(Boolean);
}

const buttonText = (el) => squash(el.textContent || el.value || el.getAttribute("aria-label") || "");

function pageButtons(doc) {
  return deepQuery(doc, 'button, input[type="submit"], input[type="button"], a[role="button"], [role="button"]')
    .filter((el) => !inPanel(el) && isVisible(el) && !el.disabled && el.getAttribute("aria-disabled") !== "true");
}

// The fields left: empty and asked by the page (required), or met by the fill without an answer.
function leftFields(fields, unknownElements) {
  return fields.filter((f) => {
    if (f.kind === "checkbox" && !f.required) return false;
    if (f.currentValue) return false;
    if (f.kind === "file") return f.required;
    return f.required || unknownElements.has(f.element);
  });
}

// State of the page against the guard of "Étape suivante vérifiée". `run` is the content script's
// last fill ({ entries, at }), `acknowledged` the run whose fields to check were confirmed.
export function stepCheck({ run, acknowledged, doc = document }) {
  const fields = liveFields(doc);
  const unknown = new Set((run?.entries ?? []).filter((e) => e.status === "unknown").map((e) => e.field.element));
  const left = leftFields(fields, unknown);
  const toCheck = (run?.entries ?? []).filter((e) => ["review", "ai"].includes(e.status) && e.field.element?.isConnected && isVisible(e.field.element));
  const reasons = [];
  const required = left.filter((f) => f.required);
  if (!run) reasons.push("Candidat n'a pas encore rempli cette page (cliquer « Remplir avec Candidat »)");
  if (required.length) reasons.push(`${required.length} champ${required.length > 1 ? "s" : ""} obligatoire${required.length > 1 ? "s" : ""} vide${required.length > 1 ? "s" : ""} (${required.slice(0, 4).map(label).join(", ")}${required.length > 4 ? ", …" : ""})`);
  if (toCheck.length && acknowledged !== run?.at) reasons.push(`${toCheck.length} champ${toCheck.length > 1 ? "s" : ""} « À vérifier » non confirmé${toCheck.length > 1 ? "s" : ""} (cliquer « Champs vérifiés » après les avoir relus)`);
  const errors = pageErrors(doc);
  if (errors.length) reasons.push(`la page affiche une erreur : ${errors[0]}`);
  const heads = headings(doc);
  const review = heads.find(finalReviewHeading);
  if (review) reasons.push(`page de relecture finale (« ${cut(review, 60)} ») : l'envoi n'est jamais fait par l'extension`);
  const buttons = pageButtons(doc);
  const next = buttons.filter((b) => allowedAction("next", buttonText(b)));
  // The same label twice (a button at the top and at the bottom of the page) is one action.
  const distinct = [...new Map(next.map((b) => [buttonText(b).toLowerCase(), b])).values()];
  const sends = buttons.filter((b) => FINAL.test(normalizeText(buttonText(b))));
  if (!next.length) reasons.push(sends.length ? `dernière étape : seul un bouton d'envoi est présent (« ${cut(buttonText(sends[0]), 40)} »)` : "aucun bouton « Suivant » ou « Continuer » trouvé");
  else if (distinct.length > 1) reasons.push(`plusieurs boutons possibles (${distinct.map((b) => `« ${cut(buttonText(b), 30)} »`).join(", ")})`);
  return { fields, left, toCheck, reasons, button: !reasons.length ? distinct[0] : null };
}

// The report as plain text: what was filled, what to check, what is left, and the next-step state.
export function reportText({ run, acknowledged, step = 1, cv = null, note = null, doc = document }) {
  const check = stepCheck({ run, acknowledged, doc });
  const time = new Date().toTimeString().slice(0, 5);
  const entries = (run?.entries ?? []).filter((e) => e.field.element?.isConnected);
  const byElement = new Map(check.fields.map((f) => [f.element, f]));
  const live = (e) => byElement.get(e.field.element) ?? e.field;
  // Filled and still held by the page (a value the page dropped is listed under RESTE instead).
  const filled = entries.filter((e) => e.status === "filled" && (e.field.kind === "file" || shown(live(e))));
  const files = check.fields.filter((f) => f.kind === "file" && f.currentValue).map((f) => f.currentValue);
  const lines = [`CANDIDAT RAPPORT · étape ${step} · ${time}`];
  lines.push(`Rempli ${filled.length} · À vérifier ${check.toCheck.length} · Reste ${check.left.length} · CV : ${cv ?? files[0] ?? "aucun"}`);
  if (note) lines.push(note);
  lines.push("REMPLI");
  for (const e of filled.slice(0, 60)) lines.push(`- ${label(live(e))} = ${shown(live(e)) || "(fait)"}`);
  if (!filled.length) lines.push("- rien");
  lines.push("À VÉRIFIER");
  for (const e of check.toCheck) {
    const why = e.status === "ai" ? "réponse de l'IA" : { "school-not-listed": "école absente de la liste", "search": "choisie dans une recherche", replaced: "valeur de la page remplacée" }[e.note] ?? "à relire";
    lines.push(`- ${label(live(e))} = ${shown(live(e)) || "(vide)"} (${why}${acknowledged === run?.at ? ", confirmé" : ""})`);
  }
  if (!check.toCheck.length) lines.push("- rien");
  lines.push("RESTE");
  for (const f of check.left) lines.push(`- ${f.required ? "[obligatoire] " : ""}${label(f)} (${kindText(f)}${choices(f)})`);
  if (!check.left.length) lines.push("- rien");
  const errors = pageErrors(doc);
  if (errors.length) {
    lines.push("ERREURS DE LA PAGE");
    for (const e of errors) lines.push(`- ${e}`);
  }
  lines.push("ÉTAPE SUIVANTE");
  lines.push(check.button ? `- possible : « ${cut(buttonText(check.button), 40)} »` : `- refusée : ${check.reasons.join(" ; ")}`);
  return lines.join("\n");
}

// Clicks the single "next" button when the guard passes. Returns { moved, label, reasons }.
export function guardedNext({ run, acknowledged, doc = document }) {
  const check = stepCheck({ run, acknowledged, doc });
  if (!check.button) return { moved: false, reasons: check.reasons };
  const text = buttonText(check.button);
  // Last safety net: the label is checked again right before the click.
  if (!allowedAction("next", text)) return { moved: false, reasons: ["bouton non reconnu"] };
  check.button.click();
  return { moved: true, label: text, reasons: [] };
}
