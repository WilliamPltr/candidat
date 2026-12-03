// What Claude (or anyone driving the page) reads after "Remplir", and the guarded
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
    if (node.closest?.(`#${PANEL_ID}, [data-candidat]`)) return true;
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
  if (!run) reasons.push("Candidat n'a pas encore rempli cette page (cliquer « Remplir »)");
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
  const final = !next.length && sends.length ? buttonText(sends[0]) : review ? cut(review, 60) : null;
  return { fields, left, toCheck, reasons, final, button: !reasons.length ? distinct[0] : null };
}

// Words of a company name that say nothing about which company it is ("Capital", "Group"...).
const GENERIC_COMPANY_WORD = /^(the|and|et|de|du|des|la|le|of|ltd|limited|llc|inc|plc|sa|sas|sarl|gmbh|ag|group|groupe|capital|partners|asset|assets|management|investment|investments|bank|banque|global|international|holding|holdings|company|corp|corporation|fund|funds|advisors|advisers|securities|financial|finance|services|solutions|technologies|technology|careers|jobs)$/;

// A document's file name names the company of the page ("…_CV_Capula.pdf" for Capula Investment
// Management). Null when the company is unknown.
export function namesCompany(fileName, company) {
  const name = company?.name ?? company;
  if (!name || !fileName) return null;
  const file = ` ${normalizeText(String(fileName).replace(/\.[a-z0-9]{2,4}$/i, ""))} `;
  const squashed = file.replace(/ /g, "");
  const variants = [normalizeText(name), ...(company?.variants ?? [])].filter(Boolean);
  for (const v of variants) if (v.length >= 3 && (file.includes(` ${v} `) || (v.length >= 5 && squashed.includes(v.replace(/ /g, ""))))) return true;
  const words = normalizeText(name).split(" ").filter((w) => w.length >= 3 && !GENERIC_COMPANY_WORD.test(w));
  return words.some((w) => file.includes(` ${w} `) || (w.length >= 5 && squashed.includes(w)));
}

// Alerts about this application's files: the CV (or letter) attached is the general one of the
// options (the master CV, by mistake), or its name does not name the page's company.
// `documents`: { cv, coverLetter, storedCv, storedLetter } (file names), `company`: detectCompany().
export function documentAlerts({ documents = {}, company = null } = {}) {
  const alerts = [];
  const check = (kind, given, stored, what) => {
    const used = given ?? stored;
    if (!used) return;
    if (!given || (stored && normalizeText(given) === normalizeText(stored))) {
      alerts.push(`${kind} : « ${cut(used, 60)} » est ${what} des options de Candidat (général, pas adapté à cette offre)${kind === "CV" ? " : déposer le CV adapté dans la case CV du panneau, puis Remplir à nouveau" : ""}`);
      return;
    }
    if (namesCompany(given, company) === false) alerts.push(`${kind} : « ${cut(given, 60)} » ne contient pas le nom de l'entreprise (« ${cut(company.name ?? company, 40)} ») : vérifier que c'est le bon fichier`);
  };
  check("CV", documents.cv, documents.storedCv, "le CV");
  check("LETTRE", documents.coverLetter, documents.storedLetter, "la lettre");
  return alerts;
}

// A cookie banner left open on the page (it can hide buttons or fields): its buttons, or null.
const COOKIE_CONTAINER = '[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="onetrust" i], [id*="didomi" i], [id*="cookiebot" i], [id*="axeptio" i], [class*="gdpr" i], [id*="gdpr" i], [aria-label*="cookie" i]';
const COOKIE_BUTTON = /\b(accept|accepter|tout accepter|reject|refuser|tout refuser|decline|deny|only necessary|necessary only|strictly necessary|essential only|manage|preferences|param[eé]trer|personnaliser|continuer sans accepter|agree|allow)\b/i;
export function cookieBanner(doc = document) {
  for (const el of deepQuery(doc, COOKIE_CONTAINER)) {
    if (inPanel(el) || !isVisible(el)) continue;
    const rect = el.getBoundingClientRect?.();
    if (rect && rect.width * rect.height < 2000 && rect.width + rect.height > 0) continue;
    const buttons = [...el.querySelectorAll('button, a[role="button"], [role="button"], input[type="button"], input[type="submit"]')]
      .filter((b) => isVisible(b) && COOKIE_BUTTON.test(buttonText(b))).map((b) => cut(buttonText(b), 30));
    if (buttons.length) return [...new Set(buttons)].slice(0, 4);
  }
  return null;
}

const plural = (n, one, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

// The first line of the report: where the application stands, in a few words.
function stateLine(check, { run, acknowledged, errors }) {
  if (!run) return "ÉTAT : page pas encore remplie · cliquer « Remplir »";
  const required = check.left.filter((f) => f.required).length;
  const optional = check.left.length - required;
  const unconfirmed = check.toCheck.length && acknowledged !== run.at ? check.toCheck.length : 0;
  const extra = optional ? ` · ${plural(optional, "facultatif")} sans réponse` : "";
  if (check.button) return `ÉTAT : page complète · étape suivante possible (« ${cut(buttonText(check.button), 30)} »)${extra}`;
  const blocking = [];
  if (required) blocking.push(`${plural(required, "obligatoire")} ${required > 1 ? "restants" : "restant"}`);
  if (unconfirmed) blocking.push(`${plural(unconfirmed, "champ")} à vérifier`);
  if (errors.length) blocking.push("erreur affichée par la page");
  if (blocking.length) return `ÉTAT : ${blocking.join(" · ")} · étape suivante refusée${extra}`;
  if (check.final) return `ÉTAT : PRÊT, seul le bouton d'envoi reste (« ${cut(check.final, 30)} »)${extra}`;
  return `ÉTAT : étape suivante refusée (${check.reasons[0] ?? "raison inconnue"})${extra}`;
}

// The report as plain text, for Claude first: the state on the first line, then the action that
// produced it (numbered, timed: a new number means a fresh report), alerts, what is left, what to
// check, the next step, and last what was filled.
// `action`: { n, name } of the panel click; `documents`: see documentAlerts.
export function reportText({ run, acknowledged, step = 1, cv = null, note = null, action = null, documents = null, company = null, doc = document }) {
  const check = stepCheck({ run, acknowledged, doc });
  const time = new Date().toTimeString().slice(0, 5);
  const entries = (run?.entries ?? []).filter((e) => e.field.element?.isConnected);
  const byElement = new Map(check.fields.map((f) => [f.element, f]));
  const live = (e) => byElement.get(e.field.element) ?? e.field;
  // Filled and still held by the page (a value the page dropped is listed under RESTE instead).
  const filled = entries.filter((e) => e.status === "filled" && (e.field.kind === "file" || shown(live(e))));
  const files = check.fields.filter((f) => f.kind === "file" && f.currentValue).map((f) => f.currentValue);
  const errors = pageErrors(doc);
  const lines = [stateLine(check, { run, acknowledged, errors })];
  lines.push(`CANDIDAT RAPPORT · ${action ? `action ${action.n} · ${action.name} · ` : ""}${time} · étape ${step} · CV : ${cv ?? files[0] ?? "aucun"}`);
  const alerts = [...documentAlerts({ documents: documents ?? { cv }, company: company ?? (run?.report?.company ? { name: run.report.company } : null) })];
  const cookies = cookieBanner(doc);
  if (cookies) alerts.push(`bannière cookies ouverte (${cookies.map((b) => `« ${b} »`).join(", ")}) : refuser les cookies facultatifs avant de continuer`);
  if (alerts.length) {
    lines.push("ALERTES");
    for (const a of alerts) lines.push(`- ${a}`);
  }
  if (note) lines.push(note);
  lines.push(`RESTE (${check.left.length})`);
  for (const f of check.left) lines.push(`- ${f.required ? "[obligatoire] " : ""}${label(f)} (${kindText(f)}${choices(f)})`);
  if (!check.left.length) lines.push("- rien");
  lines.push(`À VÉRIFIER (${check.toCheck.length})`);
  for (const e of check.toCheck) {
    const why = e.status === "ai" ? "réponse de l'IA" : { "school-not-listed": "école absente de la liste", "search": "choisie dans une recherche", replaced: "valeur de la page remplacée" }[e.note] ?? "à relire";
    lines.push(`- ${label(live(e))} = ${shown(live(e)) || "(vide)"} (${why}${acknowledged === run?.at ? ", confirmé" : ""})`);
  }
  if (!check.toCheck.length) lines.push("- rien");
  if (errors.length) {
    lines.push("ERREURS DE LA PAGE");
    for (const e of errors) lines.push(`- ${e}`);
  }
  lines.push("ÉTAPE SUIVANTE");
  lines.push(check.button ? `- possible : « ${cut(buttonText(check.button), 40)} »` : `- refusée : ${check.reasons.join(" ; ")}`);
  lines.push(`REMPLI (${filled.length})`);
  for (const e of filled.slice(0, 40)) lines.push(`- ${cut(label(live(e)), 50)} = ${cut(shown(live(e)) || "(fait)", 40)}`);
  if (filled.length > 40) lines.push(`- … et ${filled.length - 40} autres`);
  if (!filled.length) lines.push("- rien");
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
