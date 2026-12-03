// Errors seen on real forms (Workable, Ashby) during a comparison bench, reproduced on synthetic pages.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHtml, profile as base } from "./helpers.js";

const profile = {
  ...base,
  education: [
    { school: "Test School of Business", degree: "Bachelor of Science", field: "Data Science & Finance", startDate: "2023-09", endDate: "2027-06", expectedGraduation: "2027-06", inProgress: true },
    { school: "Universidad Ejemplo", degree: "Exchange semester", field: "Economics", startDate: "2026-03", endDate: "2026-07" },
  ],
  answers: { ...base.answers, knowsSomeoneAtCompany: false },
};

async function plan(html) {
  loadHtml(html, { scripts: false });
  const { extractFields } = await import("../src/content/extract.js");
  const { planFill } = await import("../src/content/match.js");
  return planFill(extractFields(document), profile, { overwrite: true });
}
const byLabel = (entries, re) => entries.find((e) => re.test(e.field.label));

test("the 'if you selected Other' box under the current school is the same school, not the next degree", async () => {
  const entries = await plan(`
    <label for="s">What school are you currently attending? *</label><input id="s" required>
    <label for="o">If you have selected 'Other' from the options in the question above, please enter the name of your university *</label><textarea id="o" required></textarea>
    <label for="b">Please select your broad degree subject *</label><input id="b" required>
    <label for="m">Please enter the specific name of your degree course/ major *</label><textarea id="m" required></textarea>`);
  assert.equal(byLabel(entries, /selected 'Other'/).value, "Test School of Business");
  assert.equal(byLabel(entries, /specific name/).profileKey, "education[0].field");
});

test("Ashby's 'Full Legal Name' is the full name", async () => {
  const entries = await plan(`<label for="n">Full Legal Name</label><input id="n" required>`);
  assert.equal(byLabel(entries, /Full Legal Name/).value, "Alex Martin");
});

test("a month list and a year list under one 'Start Date' label take the same degree's dates", async () => {
  const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const select = (prompt, options) => `<select><option value="">${prompt}</option>${options.map((o) => `<option>${o}</option>`).join("")}</select>`;
  const years = Array.from({ length: 30 }, (_, i) => String(2030 - i));
  const entries = await plan(`<h3>Education</h3>
    <label for="sd">Start Date</label><div id="sd">${select("Month...", months)}${select("Year...", years)}</div>
    <label for="ed">End Date</label><div id="ed">${select("Month...", months)}${select("Year...", years)}</div>`);
  const pick = (e) => e.field.options[e.optionIndex];
  assert.deepEqual(entries.map((e) => [e.field.label, e.profileKey, pick(e)]), [
    ["Start Date (month)", "education[0].startDate", "September"],
    ["Start Date (year)", "education[0].startDate", "2023"],
    ["End Date (month)", "education[0].endDate", "June"],
    ["End Date (year)", "education[0].endDate", "2027"],
  ]);
});

test("'if you were referred, give their name' is never answered 'No'", async () => {
  const entries = await plan(`<label for="r">If you were referred by an Acme employee, please give their name below *</label><textarea id="r" required></textarea>`);
  assert.equal(byLabel(entries, /referred/).value, "N/A");
  profile.answers.knowsSomeoneAtCompany = true;
  try {
    const known = await plan(`<label for="r">If you were referred by an Acme employee, please give their name below *</label><textarea id="r" required></textarea>`);
    assert.equal(byLabel(known, /referred/).status, "unknown", "the name is not in the profile: left for the user");
  } finally {
    profile.answers.knowsSomeoneAtCompany = false;
  }
});

test("a suggestion laid out in blocks (name, country, domain) is read by its name; a highlighted name stays whole", async () => {
  loadHtml(`<div role="option" id="a"><div><div><span>ESSEC Business School</span><span>Singapore</span></div><span>essec.edu</span></div></div>
    <div role="option" id="b"><mark>ESS</mark>EC Business School</div>`, { scripts: false });
  const { optionLabel } = await import("../src/content/drivers/combobox.js");
  assert.equal(optionLabel(document.getElementById("a")), "ESSEC Business School");
  assert.equal(optionLabel(document.getElementById("b")), "ESSEC Business School");
});

// Ramp (Ashby): help text printed between the question and the date picker, and a <label for> that
// points at no element. The question names the field, and the picker gets a US date to check.
test("Ashby: the question above a help text names the date picker, which gets MM/DD/YYYY", async () => {
  const { planFill } = await import("../src/content/match.js");
  const { extractFields } = await import("../src/content/extract.js");
  loadHtml(`<div class="ashby-application-form-field-entry"><label class="ashby-application-form-question-title" for="8de8">What is your graduation date?</label>
    <div class="_description_1jxsh_48 ashby-application-form-question-description"><p><em>The exact day doesn’t need to be accurate, but the month and year are helpful!</em></p></div>
    <div class="react-datepicker-wrapper"><div class="react-datepicker__input-container"><input type="text" placeholder="Pick date..." class="_input_gc9ve_28 ashby-application-form-input-date" required value=""></div></div></div>`, { scripts: false });
  const [field] = extractFields(document);
  assert.equal(field.label, "What is your graduation date?");
  const [e] = planFill([field], { education: [{ school: "Alpha", expectedGraduation: "2027-06", inProgress: true }] });
  assert.equal(e.profileKey, "education[0].expectedGraduation");
  assert.equal(e.value, "06/01/2027");
  assert.equal(e.status, "review");
});
