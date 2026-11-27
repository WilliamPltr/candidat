// Conservative navigation helpers for the test runner; never used by the filling extension.
import { normalizeText } from "../../src/shared/normalize.js";

const FINAL = /\b(submit|send|envoyer|soumettre|postuler|apply|withdraw|retirer|delete|supprimer|purchase|payer|register|sign up|creer un compte|inscrire)\b/;
const LABELS = {
  next: /^(next|continue|save and continue|suivant|suivante|continuer|enregistrer et continuer|review|review application|verifier)$/,
  back: /^(back|previous|retour|precedent|precedente)$/,
  login: /^(sign in|log in|login|se connecter|connexion)$/,
};

export function allowedAction(action, label) {
  const text = normalizeText(label);
  return Boolean(LABELS[action]?.test(text)) && !FINAL.test(text);
}

export function finalReviewHeading(text) {
  const heading = normalizeText(text);
  return /^(review|final review|recapitulatif|verification finale)$/.test(heading)
    || /\b(review (your )?application|application review|review and submit|verifier votre candidature)\b/.test(heading);
}

export async function navigateStep(page, action) {
  if (!LABELS[action]) throw new Error("Action de navigation inconnue.");
  // Review screens are a stopping point, even when their final action says only "Continue".
  const headings = await page.locator("h1,h2,h3,[role=heading]").allTextContents();
  if (action !== "back" && headings.some(finalReviewHeading)) {
    throw new Error("Arrêt sur l’étape de relecture finale.");
  }
  const buttons = page.getByRole("button");
  const candidates = [];
  for (const button of await buttons.all()) {
    if (!(await button.isVisible()) || !(await button.isEnabled())) continue;
    const label = await button.getAttribute("aria-label") || await button.innerText() || await button.getAttribute("value") || "";
    if (allowedAction(action, label)) candidates.push(button);
  }
  if (candidates.length !== 1) throw new Error(`Navigation arrêtée : ${candidates.length} boutons compatibles, inspection nécessaire.`);
  if (action === "login" && !(await page.locator('input[type="password"]:visible').count())) {
    throw new Error("Connexion arrêtée : aucun formulaire de mot de passe visible.");
  }
  await candidates[0].click();
  await page.waitForLoadState("domcontentloaded");
}

export async function login(page, credentials) {
  const origin = new URL(page.url()).origin;
  const account = credentials[origin];
  if (!account?.username || !account?.password) throw new Error(`Identifiants absents pour ${origin}.`);
  const password = page.locator('input[type="password"]:visible');
  if (await password.count() !== 1) throw new Error("Formulaire de connexion ambigu, inspection nécessaire.");
  const form = password.locator('xpath=ancestor::form[1]');
  const scope = await form.count() === 1 ? form : page;
  let username = scope.locator('input[type="email"]:visible, input[autocomplete="username"]:visible');
  // Older portals label a single plain text field "Email"/"User" without autocomplete.
  if (await username.count() === 0) username = scope.locator('input[type="text"]:visible');
  if (await password.count() !== 1 || await username.count() !== 1) throw new Error("Formulaire de connexion ambigu, inspection nécessaire.");
  try {
    await username.fill(account.username);
    await password.fill(account.password);
    await navigateStep(page, "login");
  } catch {
    // Playwright's action logs may contain the filled value; never expose a credential in errors.
    throw new Error("Connexion interrompue : inspecter le formulaire, la validation ou la demande d’authentification.");
  }
}
