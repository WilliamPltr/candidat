// Levels on a list's own scale (languages, programming languages, tools): the highest option not
// above the profile's level. Real case: "Please select your level of proficiency in Python" with
// No Experience / Basic / Intermediate / Full Proficiency, profile "Python (Advanced)".
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHtml, profile } from "./helpers.js";

const { scaleOption, levelRank, profileRank, planFill } = await import("../src/content/match.js");
const { extractFields } = await import("../src/content/extract.js");

test("ranks of the usual level words", () => {
  assert.deepEqual(["No Experience", "Basic", "Intermediate", "Full Proficiency", "Expert", "Native or bilingual", "Limited working proficiency", "Professional working proficiency", "Very good", "None"].map(levelRank),
    [0, 1, 2, 3, 4, 4, 1, 2, 3, 0]);
  assert.equal(profileRank("Advanced", null), 3);
  assert.equal(profileRank("Fluent", "B2"), 2);
  assert.equal(profileRank("Native", null), 4);
});

test("the highest option not above the profile's level", () => {
  assert.equal(scaleOption(["Select an option", "No Experience", "Basic", "Intermediate", "Full Proficiency"], 3), 4);
  assert.equal(scaleOption(["Beginner", "Intermediate", "Advanced", "Expert"], 3), 2);
  assert.equal(scaleOption(["Basic", "Intermediate", "Expert"], 3), 1);
  assert.equal(scaleOption(["Basic", "Intermediate", "Fluent"], 4), 2);
  assert.equal(scaleOption(["1", "2", "3", "4", "5"], 3), 3);
  assert.equal(scaleOption(["Yes", "No"], 3), -1);
  assert.equal(scaleOption(["London", "Paris"], 3), -1);
});

function plan(html, prof = profile) {
  loadHtml(html, { scripts: false });
  return planFill(extractFields(document), prof, {});
}

test("a select asking the level of a programming language the profile lists", () => {
  const prof = structuredClone(profile);
  prof.programming = [{ language: "Python", level: "Advanced" }, { language: "SQL", level: "Intermediate" }];
  const [python, sql] = plan(`<label for="p">Please select your level of proficiency in Python: *</label>
    <select id="p"><option value="">Select an option…</option><option>No Experience</option><option>Basic</option><option>Intermediate</option><option>Full Proficiency</option></select>
    <label for="s">How would you rate your SQL skills?</label>
    <select id="s"><option value="">Select</option><option>Beginner</option><option>Intermediate</option><option>Advanced</option><option>Expert</option></select>`, prof);
  assert.equal(python.profileKey, "skills.named.level");
  assert.equal(python.field.options[python.optionIndex], "Full Proficiency");
  assert.equal(python.status, "filled");
  assert.equal(sql.field.options[sql.optionIndex], "Intermediate");
});

test("a spoken language named in the question, a skill the profile does not rate, years asked", () => {
  const prof = structuredClone(profile);
  prof.languages = [{ language: "English", level: "Fluent", cefr: "C1" }];
  prof.programming = [];
  const [english, excel, years] = plan(`<label for="e">Level of proficiency in English</label>
    <select id="e"><option value="">Select</option><option>Elementary proficiency</option><option>Limited working proficiency</option><option>Professional working proficiency</option><option>Full professional proficiency</option><option>Native or bilingual proficiency</option></select>
    <label for="x">Level of proficiency in Excel</label>
    <select id="x"><option value="">Select</option><option>Basic</option><option>Advanced</option></select>
    <label for="y">Years of experience with Python</label>
    <select id="y"><option value="">Select</option><option>0-1</option><option>2-3</option></select>`, prof);
  assert.equal(english.field.options[english.optionIndex], "Full professional proficiency");
  assert.notEqual(excel.status, "filled");
  assert.notEqual(years.profileKey, "skills.named.level");
});
