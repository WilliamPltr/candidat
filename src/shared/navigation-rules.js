// Which buttons move a form to its next step, and which ones would send it. Shared by the extension's
// "Étape suivante vérifiée" (content/next-step.js) and the test pilot (scripts/chromium/navigation.js).
import { normalizeText } from "./normalize.js";

// Anything that sends, deletes, pays or creates an account. Never clicked by the extension.
export const FINAL = /\b(submit|send|envoyer|soumettre|postuler|apply|withdraw|retirer|delete|supprimer|purchase|payer|register|sign up|creer un compte|inscrire|valider (ma|la|votre) candidature|confirm (and|&) submit|finish|terminer|transmettre)\b/;

export const LABELS = {
  next: /^(next|next step|continue|save and continue|save & continue|save and next|suivant|suivante|etape suivante|continuer|enregistrer et continuer|sauvegarder et continuer|review|review application|verifier|weiter)$/,
  back: /^(back|previous|retour|precedent|precedente)$/,
  login: /^(sign in|log in|login|se connecter|connexion)$/,
};

export function allowedAction(action, label) {
  const text = normalizeText(label);
  return Boolean(LABELS[action]?.test(text)) && !FINAL.test(text);
}

// The page that recaps the application before sending it: a stopping point, even when its only
// button says "Continue".
export function finalReviewHeading(text) {
  const heading = normalizeText(text);
  return /^(review|final review|recapitulatif|verification finale|summary|resume de (ma|votre) candidature)$/.test(heading)
    || /\b(review (your )?application|application review|review and submit|verifier votre candidature|recapitulatif de (votre|ma) candidature)\b/.test(heading);
}
