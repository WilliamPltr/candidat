import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { emptyProfile, normalizeProfile, normalizeSettings, DEFAULT_SETTINGS } from "../src/shared/profile-schema.js";

test("empty profile normalizes to itself", () => {
  assert.deepEqual(normalizeProfile(emptyProfile()), emptyProfile());
});

test("example profile imports, drops comments and documents, keeps other keys", () => {
  const example = JSON.parse(readFileSync(new URL("../context/profile.example.json", import.meta.url)));
  const profile = normalizeProfile(example);
  assert.equal(profile.identity.firstName, "Alex");
  assert.equal(profile._comment, undefined);
  assert.equal(profile.documents, undefined);
  assert.equal(profile.education.length, 3);
  assert.deepEqual(profile.identity.nationality, ["French"]);
  assert.deepEqual(normalizeProfile({ answerBank: [1] }).answerBank, [1]);
});

test("invalid shapes are rejected with a French message", () => {
  assert.throws(() => normalizeProfile([]), /profil Candidat/);
  assert.throws(() => normalizeProfile({ education: "x" }), /invalide/);
});

test("settings default to Mistral and migrate the phase 1 shape to Anthropic", () => {
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS);
  const migrated = normalizeSettings({ apiKey: "k", model: "claude-haiku-5-5" });
  assert.equal(migrated.provider, "anthropic");
  assert.equal(migrated.keys.anthropic, "k");
  assert.equal(migrated.keys.mistral, "");
});

test("settings ignore unknown providers and empty models", () => {
  const s = normalizeSettings({ provider: "nope", keys: { mistral: "m" }, models: { mistral: "" } });
  assert.equal(s.provider, DEFAULT_SETTINGS.provider);
  assert.equal(s.keys.mistral, "m");
  assert.equal(s.models.mistral, DEFAULT_SETTINGS.models.mistral);
});

test("declaration defaults fill profiles saved before the fields existed, explicit null is kept", () => {
  const old = normalizeProfile({ answers: { workAuthorizationEU: true } });
  assert.equal(old.answers.knowsSomeoneAtCompany, false);
  assert.equal(old.answers.workAuthorizationEU, true);
  assert.equal(normalizeProfile({ answers: { governmentOfficial: null } }).answers.governmentOfficial, null);
});
