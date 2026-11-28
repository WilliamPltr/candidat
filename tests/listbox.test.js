// Lists opened by a button (Workday): options read once open, sub-lists followed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill } from "../src/content/match.js";
import { applyEntry } from "../src/content/fill.js";

test("listbox button: the career site through the Website sub-list, never a fair or a referral", async () => {
  const win = loadPage("listbox.html");
  const fields = extractFields(win.document);
  assert.deepEqual(fields.map((f) => [f.label, f.kind, f.currentValue]), [
    ["How Did You Hear About Us?", "listbox", null], ["Phone Device Type", "listbox", "Mobile"],
  ]);
  const [source] = planFill(fields, { answers: { howDidYouHear: "Company website" } });
  assert.equal(await applyEntry(source), true);
  assert.equal(win.document.getElementById("source--source").textContent, "Blackstone Careers Website");
});

test("div combobox (Crédit Agricole civility): found, labelled, and set from the profile", async () => {
  const win = loadPage("custom-select.html");
  const fields = extractFields(win.document);
  assert.deepEqual(fields.map((f) => [f.label, f.kind, f.currentValue]), [
    ["Civilité", "listbox", null], ["Prénom", "text", null], ["Pays", "text", null],
  ]);
  assert.equal(fields[0].required, true);
  const [civility] = planFill(fields, { identity: { title: "Mr." } });
  assert.equal(civility.field.label, "Civilité");
  assert.equal(await applyEntry(civility), true);
  assert.equal(win.document.querySelector(".summary").textContent, "Monsieur");
});

test("div combobox: a list the page only hides once closed is not waited on as a sub-list", async () => {
  const win = loadPage("custom-select.html");
  const [civility] = planFill(extractFields(win.document), { identity: { title: "Ms." } });
  const start = Date.now();
  assert.equal(await applyEntry(civility), true);
  assert.equal(win.document.querySelector(".summary").textContent, "Madame");
  assert.ok(Date.now() - start < 1500, `took ${Date.now() - start} ms`);
});

test("div combobox: clicked before the page reacts, the hidden list is still chosen in", async () => {
  const win = loadPage("custom-select.html");
  // The page has not bound its opener yet: clicks on it go nowhere.
  win.document.addEventListener("click", (e) => { if (e.target.closest?.(".summary")) e.stopPropagation(); }, true);
  const [civility] = planFill(extractFields(win.document), { identity: { title: "Mr." } });
  const start = Date.now();
  assert.equal(await applyEntry(civility), true);
  assert.equal(win.document.querySelector(".summary").textContent, "Monsieur");
  assert.ok(Date.now() - start < 1500, `took ${Date.now() - start} ms`);
});
