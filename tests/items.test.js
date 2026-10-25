// Repeatable items added one at a time (Oracle "Ajouter une langue").
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { addMissingLanguages } from "../src/content/items.js";

test("missing languages added through the block's own form, never a step or cancel button", async () => {
  const win = loadPage("language-tiles.html");
  const profile = { languages: [
    { language: "French", level: "Native", cefr: "C2" }, { language: "English", level: "Fluent", cefr: "C1" }, { language: "Spanish", level: "Proficient", cefr: "B2" },
  ] };
  // French is already there.
  const tile = win.document.createElement("div");
  tile.className = "tile";
  tile.textContent = "Français C2/C2/C2";
  win.document.getElementById("tiles").append(tile);

  const added = await addMissingLanguages(profile, win.document);
  const tiles = [...win.document.querySelectorAll(".tile")].map((t) => t.textContent);
  assert.equal(added, 2);
  assert.deepEqual(tiles, ["Français C2/C2/C2", "Anglais C1/C1/C1", "Espagnol B2/B2/B2"]);
  assert.deepEqual({ ...win.clicks }, { next: 0, cancel: 0 }, "never the step or cancel button");
  assert.equal(await addMissingLanguages(profile, win.document), 0, "nothing left to add");
});

test("Workday experiences: one block per profile entry, filled in priority order, other sections untouched", async () => {
  const win = loadPage("workday-experience.html");
  const { addMissingBlocks } = await import("../src/content/items.js");
  const { extractFields } = await import("../src/content/extract.js");
  const { planFill } = await import("../src/content/match.js");
  const profile = { experience: [
    { company: "Lab", title: "Researcher", priority: 3, current: true, city: "Paris", country: "France", description: "Climate ML." },
    { company: "Bank", title: "Intern", priority: 1, current: false, city: "Paris", country: "France", description: "Markets." },
    { company: "Startup", title: "Co-Founder", priority: 2, current: true, city: "Paris", country: "France" },
  ] };
  assert.equal(await addMissingBlocks(profile, win.document), 3);
  assert.equal(win.siteClicks, 0, "no link in this profile: the Websites section's Add is never pressed");
  assert.equal(await addMissingBlocks(profile, win.document), 0, "one block per entry, no more");
  const plan = planFill(extractFields(win.document), profile);
  const value = (label, n) => plan.filter((e) => e.field.label === label)[n - 1];
  assert.deepEqual([1, 2, 3].map((n) => value("Company", n).value), ["Bank", "Startup", "Lab"]);
  assert.equal(value("Location", 1).value, "Paris, France");
  assert.equal(value("Role Description", 1).value, "Markets.");
  assert.equal(value("I currently work here", 1).check, undefined, "not current");
  assert.equal(value("I currently work here", 2).check, true);
});

test("Workday education and websites: the partner school's block, one block per link", async () => {
  const win = loadPage("workday-experience.html");
  const { addMissingBlocks } = await import("../src/content/items.js");
  const { extractFields } = await import("../src/content/extract.js");
  const { planFill } = await import("../src/content/match.js");
  const profile = {
    education: [{ school: "Alpha School", field: "Data Science & Finance", jointSchool: "Beta Business School", jointField: "Finance" }, { school: "Past University" }],
    answers: { studyingAdditionalDegree: true },
    links: { linkedin: "https://linkedin.com/in/x", github: "https://github.com/x" },
  };
  assert.equal(await addMissingBlocks(profile, win.document), 3, "one education block (not the past ones), two websites");
  const plan = planFill(extractFields(win.document), profile);
  const values = (label) => plan.filter((e) => e.field.label === label).map((e) => e.value);
  assert.deepEqual(values("School or University"), ["Alpha School", "Beta Business School"]);
  assert.deepEqual(values("Field of Study"), ["Data Science & Finance", "Finance"]);
  assert.deepEqual(values("URL"), ["https://linkedin.com/in/x", "https://github.com/x"]);
});
