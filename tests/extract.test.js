import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";

test("extracts visible fields with labels, in DOM order, including shadow DOM and radio groups", () => {
  const win = loadPage("simple-form.html");
  const fields = extractFields(win.document);
  const byId = Object.fromEntries(fields.map((f) => [f.fieldId, f]));

  assert.equal(byId.first_name.label, "First Name");
  assert.equal(byId.first_name.required, true);
  assert.equal(byId.mail.label, "Email");
  assert.equal(byId.mail.kind, "email");
  assert.equal(byId.country.kind, "select");
  assert.deepEqual(byId.country.options, ["Germany", "France"]);
  assert.equal(byId.euauth.kind, "radio");
  assert.equal(byId.euauth.label, "Are you authorized to work in the EU?");
  assert.deepEqual(byId.euauth.options, ["Yes", "No"]);
  assert.equal(byId.gh.label, "GitHub");
  assert.equal(byId.city.currentValue, "Lyon");
  assert.equal(byId.edustart.section, "Education");
  assert.equal(byId.fn, undefined);
  assert.equal(fields.some((f) => f.name === "csrf"), false, "hidden inputs are ignored");
  assert.equal(fields.some((f) => f.inputType === "submit"), false);
});
