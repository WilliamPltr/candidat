// Select2 lists that load their options from a search (BNP Paribas "Langue 1", "Compétences").
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill } from "../src/content/match.js";
import { applyEntry } from "../src/content/fill.js";

test("searchable lists: language found by its French name, missing skills added, held ones kept", async () => {
  const win = loadPage("select2-search.html");
  const profile = { languages: [{ language: "French", level: "Native" }], skills: ["Python (pandas, NumPy)", "Excel", "SQL", "Bloomberg Terminal"] };
  const plan = planFill(extractFields(win.document), profile);
  const lang = plan.find((e) => e.field.name === "lang1");
  const skills = plan.find((e) => e.field.name === "skills[]");
  assert.equal(lang.field.label, "Langue 1", "the screen-reader placeholder glued to the label is dropped");
  assert.equal(lang.searchStatus, "filled");
  assert.deepEqual(lang.search[0].slice(0, 2), ["Français", "French"], "French page: French name first");
  assert.deepEqual(skills.search.map((terms) => terms[0]), ["Python", "SQL", "Bloomberg"], "Excel is held as Microsoft Excel");
  assert.equal(await applyEntry(lang), true);
  assert.equal(win.document.getElementById("lang1").selectedOptions[0].text, "Français");
  assert.equal(await applyEntry(skills), true);
  const held = [...win.document.getElementById("skills").selectedOptions].map((o) => o.text);
  assert.deepEqual(held, ["Microsoft Excel", "Python", "SQL"], "Excel already held, Bloomberg not in the catalogue");
  assert.equal(win.document.querySelector(".select2-container--open"), null, "the list is closed afterwards");
});

test("catalogue matching: synonyms first, whole words only, the shortest entry", async () => {
  const { bestMatch, skillTerms } = await import("../src/content/match.js");
  const catalogue = ["Framework .NET", "Langage de programmation R", "Google Standard SQL", "Transact-SQL", "Programmation en Python",
    "Apprentissage machine", "Visual Basic", "Visual Basic for Applications", "Bloomberg"];
  const pick = (skill) => catalogue[bestMatch(catalogue, skillTerms(skill))] ?? null;
  assert.equal(pick("R"), "Langage de programmation R", "never an entry that merely contains the letter");
  assert.equal(pick("Python (pandas, NumPy)"), "Programmation en Python");
  assert.equal(pick("Machine Learning"), "Apprentissage machine");
  assert.equal(pick("VBA"), "Visual Basic for Applications");
  assert.equal(pick("SQL"), "Transact-SQL");
  assert.equal(pick("Bloomberg Terminal"), "Bloomberg");
  assert.equal(pick("Google Earth Engine"), null, "no entry about it: nothing rather than Google Standard SQL");
});

test("a list of tags with nothing left in its catalogue to add is complete, not a failure", async () => {
  const win = loadPage("select2-search.html");
  const profile = { skills: ["Excel", "Python", "Bloomberg Terminal"] };
  const plan = () => planFill(extractFields(win.document), profile).find((e) => e.field.name === "skills[]");

  const first = plan();
  assert.equal(await applyEntry(first), true, "Python is added");
  // Excel and Python are held now; Bloomberg Terminal is not in the catalogue.
  const second = plan();
  assert.ok(second.search, "Bloomberg Terminal is still to look for");
  assert.equal(await applyEntry(second), "complete");
  assert.equal(second.unverified, false);
  assert.deepEqual([...win.document.getElementById("skills").selectedOptions].map((o) => o.text), ["Microsoft Excel", "Python"]);
});
