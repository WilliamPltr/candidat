// Label layouts borrowed from Bitwarden's autofill (inline text, <dt>/<dd>, tables, label[for=name],
// text after a checkbox, field ids), and the guard against taking another field's label.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill } from "../src/content/match.js";
import { typeText } from "../src/content/fill.js";

test("labels found without <label for>, never borrowed from another field", () => {
  const win = loadPage("label-patterns.html");
  const fields = extractFields(win.document);
  const label = (name) => fields.find((f) => f.name === name)?.label;
  assert.equal(label("f1"), "First name:");
  assert.equal(label("f2"), "Last name");
  assert.equal(label("f3"), "Email");
  assert.equal(label("f4"), "Phone");
  assert.equal(label("f5"), "City");
  assert.equal(label("f6"), "Postal code");
  assert.equal(label("f7"), "I agree to the privacy policy");
  assert.equal(label("f9"), "", "the block above holds another field: its text is not this field's label");
  const share = fields.find((f) => f.kind === "radio");
  assert.equal(share.label, "Je suis d'accord pour partager mes données", "group named by aria-labelledby, hidden input ignored");
  const plan = planFill(fields, { identity: { middleName: "Lee" }, answers: { acceptConsents: true } });
  const shared = plan.find((e) => e.field === share);
  assert.equal(shared.field.options[shared.optionIndex], "International au sein du groupe", "every consent accepted: widest sharing");
  const middle = plan.find((e) => e.field.automationId === "legalNameSection_middleName");
  assert.equal(middle.profileKey, "identity.middleName");
  assert.equal(middle.source, "name");
});

test("rich-text editor: found as a text area and filled through an input event", async () => {
  const win = loadPage("label-patterns.html");
  const editor = extractFields(win.document).find((f) => f.element.classList?.contains("editor"));
  assert.equal(editor.kind, "textarea");
  assert.equal(editor.label, "Cover letter");
  assert.equal(editor.currentValue, null);
  let inputs = 0;
  editor.element.addEventListener("input", () => inputs++);
  await typeText(editor.element, "Dear team,");
  assert.equal(editor.element.textContent, "Dear team,");
  assert.ok(inputs >= 1);
});
