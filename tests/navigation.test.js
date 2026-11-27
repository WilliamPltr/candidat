import { test } from "node:test";
import assert from "node:assert/strict";
import { allowedAction, finalReviewHeading } from "../scripts/chromium/navigation.js";

test("navigation only accepts known intermediate and login actions", () => {
  for (const label of ["Next", "Suivant", "Save and continue", "Review application"]) assert.equal(allowedAction("next", label), true);
  for (const label of ["Submit", "Submit application", "Continue and submit", "Apply", "Postuler", "Envoyer", "Create account", "Sign up", "Delete", "Finish", "Confirm", "Next: submit application"]) {
    assert.equal(allowedAction("next", label), false, label);
  }
  assert.equal(allowedAction("login", "Se connecter"), true);
  assert.equal(allowedAction("back", "Précédent"), true);
  assert.equal(allowedAction("next", "Sign in"), false);
  assert.equal(allowedAction("submit", "Submit"), false);
});

test("standalone Workday Review is a final screen, not an intermediate Continue", () => {
  for (const heading of ["Review", "Final Review", "Review your application", "Récapitulatif", "Vérification finale"]) assert.equal(finalReviewHeading(heading), true, heading);
  for (const heading of ["My Information", "My Experience", "Application Questions", "Review your education dates below"]) assert.equal(finalReviewHeading(heading), false, heading);
});
