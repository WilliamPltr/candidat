// Structures met on real portals, rebuilt synthetically so they stay tested without the
// git-ignored fixtures (see tests/pages/portal-patterns.html).
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill } from "../src/content/match.js";
import { detectJobRegion } from "../src/content/job-context.js";

const profile = {
  experience: [{ company: "Acme Bank" }, { company: "Initech" }],
  education: [{ degree: "Bachelor of Science", startDate: "2023-09", inProgress: true }],
  languages: [{ language: "French", level: "Native", cefr: "C2" }, { language: "Spanish", level: "Proficient", cefr: "B2" }],
  answers: { knowsSomeoneAtCompany: false, governmentOfficial: false, requiresSponsorshipEU: false, requiresSponsorshipUS: true },
};

function plan() {
  const win = loadPage("portal-patterns.html");
  const region = detectJobRegion(win.document);
  const entries = planFill(extractFields(win.document), profile, { jobRegion: region });
  const by = (re) => entries.find((e) => re.test(e.field.label));
  const choice = (re) => { const e = by(re); return e.field.options[e.optionIndex]; };
  return { region, by, choice };
}

test("job zone read from the page heading, not from the menu of other applications", () => {
  assert.equal(plan().region, "US");
});

test("declarations: employer compared with the experiences, relationships and officials -> No, follow-up -> N/A", async () => {
  const { choice } = plan();
  const former = planFill([{ fieldId: "x", label: "Have you ever worked for Acme Bank?", kind: "select", options: ["Yes", "No"], optionEls: [], required: true, section: null, currentValue: null }], profile)[0];
  assert.equal(former.field.options[former.optionIndex], "Yes", "a past employer gets Yes");
  assert.equal(choice(/previously been employed by Globex/), "No");
  assert.equal(choice(/familial relationship/), "No");
  assert.equal(choice(/^Are you currently, or have you been/), "No");
  assert.equal(choice(/^In a capacity as a Government Official/), "N/A");
});

test("repeated language blocks and CEFR levels", () => {
  const { choice } = plan();
  assert.equal(choice(/number of languages/), "2");
  assert.equal(choice(/^Language Instance 2/), "Spanish");
  assert.equal(choice(/^Proficiency Instance 2/), "Intermediate");
});

test("split date in a fieldset: composed label, required from the block, preselected year ignored", () => {
  const { by, choice } = plan();
  assert.equal(choice(/^Start Date \(Month\)/), "September");
  assert.equal(choice(/^Start Date \(Year\)/), "2023");
  assert.equal(by(/^Start Date \(Month\)/).field.required, true);
  assert.equal(by(/^Degree Type/).field.section, "Current / Most Recent Education");
  assert.equal(choice(/^Degree Type/), "BSc / BS");
});

test("radio question read from the block above its options, answer for the job zone", () => {
  const { by, choice } = plan();
  const e = by(/require sponsorship/);
  assert.equal(e.field.kind, "radio");
  assert.equal(choice(/require sponsorship/), "Yes", "US job, US answer");
  assert.equal(e.status, "review", "inferred from the job location");
});
