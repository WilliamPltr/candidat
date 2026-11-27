// Matching checks on real pages saved in fixtures/ (git-ignored, may be absent: tests are then skipped).
// Each fixture was saved by copy(document.documentElement.outerHTML) or by the "Enregistrer la page" link.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { loadHtml, profile } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill } from "../src/content/match.js";
import { detectJobRegion } from "../src/content/job-context.js";

const fixture = (name) => new URL(`../fixtures/${name}`, import.meta.url);
// First existing file among the candidate names (fixtures get renamed between .md and .html).
const firstExisting = (...names) => names.find((n) => existsSync(fixture(n)));
const LEVER = firstExisting("lever.co.html", "lever.co.md");
const MORGAN = firstExisting("morganStanley.html", "morganStanley.md");

function planOf(name) {
  loadHtml(readFileSync(fixture(name), "utf8"), { scripts: false });
  return planFill(extractFields(document), profile, { jobRegion: detectJobRegion(document) });
}

const find = (plan, re) => plan.find((e) => re.test(e.field.label));

test("lever.co", { skip: !LEVER }, () => {
  const plan = planOf(LEVER);
  assert.equal(find(plan, /^Full name/).value, "Alex Martin");
  assert.equal(find(plan, /^Email/).value, "alex@example.com");
  assert.equal(find(plan, /^Phone/).value, "0600000000");
  assert.equal(find(plan, /^LinkedIn/).value, "https://linkedin.com/in/alex");
  const year = find(plan, /graduation year/);
  assert.equal(year.field.options[year.optionIndex], "2027");
  const month = find(plan, /graduation month/);
  assert.equal(month.field.options[month.optionIndex], "June");
  // Questions are read from the block above the options, not from the "Yes" option label.
  assert.ok(find(plan, /legally authorized to work/), "radio question label");
  assert.equal(detectJobRegion(document), "EU", "Paris, France read from the posting header");
  const sponsorship = find(plan, /sponsorship/);
  assert.equal(sponsorship.field.options[sponsorship.optionIndex], "No", "EU answer, job is in Paris");
  assert.equal(sponsorship.status, "review", "inferred from the job location: to be checked");
  const auth = find(plan, /legally authorized to work/);
  assert.equal(auth.field.options[auth.optionIndex], "Yes");
  const location = find(plan, /^Current location/);
  assert.equal(location.value, "Paris, France");
  assert.equal(location.status, "review", "typeahead: the suggestion must be clicked by hand");
  const heard = find(plan, /how you heard/);
  const consentProfile = { ...profile, answers: { ...profile.answers, acceptConsents: true } };
  loadHtml(readFileSync(fixture(LEVER), "utf8"), { scripts: false });
  const withConsent = planFill(extractFields(document), consentProfile, { jobRegion: "EU" });
  const ai = find(withConsent, /AI notetakers/);
  assert.equal(ai.field.options[ai.optionIndex], "Yes, I consent");
  const marketing = find(withConsent, /has my consent to contact me/);
  assert.equal(marketing.profileKey, "answers.consentMarketing");
  assert.equal(marketing.status, "unknown", "general privacy consent does not opt into future job contacts");
  assert.equal(heard.field.options[heard.optionIndex], "Palantir Website", "company website synonym");
});

test("morgan stanley campus", { skip: !MORGAN }, () => {
  const plan = planOf(MORGAN);
  assert.equal(find(plan, /^Secondary Email/).status, "unknown");
  assert.equal(find(plan, /^Phone number \(Home\)/).status, "unknown");
  assert.equal(find(plan, /^Phone number \(Mobile/).value, "0600000000");
  const dial = find(plan, /dialing code \(Mobile/);
  assert.equal(dial.profileKey, "identity.phoneCountryCode");
  assert.match(dial.field.options[dial.optionIndex], /France/);
  assert.equal(find(plan, /^Have you started college/).profileKey, "answers.startedUniversity");
  assert.equal(find(plan, /^Do you have a campus address/).profileKey, "answers.hasCampusAddress");
  assert.equal(find(plan, /^Region - HIDDEN/).profileKey, null, "internal field left alone");
  assert.equal(find(plan, /^Address Line 1 Instance 1/).value, "1 rue Test");
  assert.equal(find(plan, /^Address Line 1 Instance 2/).status, "unknown");
  assert.equal(find(plan, /^City\/Town Instance 2/).status, "unknown");
  assert.equal(find(plan, /^Location Instance 1/).profileKey, "address.country");
  assert.equal(find(plan, /^Location Instance 2/).profileKey, null);
});

const MS_STEP2 = firstExisting("morganstanley-additional-information.html");

test("morgan stanley additional information: declarations, languages, zone", { skip: !MS_STEP2 }, () => {
  loadHtml(readFileSync(fixture(MS_STEP2), "utf8"), { scripts: false });
  const p = { ...profile, languages: [{ language: "French", level: "Native" }, { language: "English", level: "Fluent" }, { language: "Spanish", level: "Conversational", cefr: "B2" }],
    experience: [{ company: "Acme Bank" }, { company: "Initech" }],
    answers: { ...profile.answers, knowsSomeoneAtCompany: false, governmentOfficial: false, registeredRepresentative: false, holdsUsStudentVisa: false } };
  const plan = planFill(extractFields(document), p, { jobRegion: "EU" });
  const choice = (re) => { const e = find(plan, re); return e.field.options[e.optionIndex]; };
  assert.equal(choice(/previously been employed by Morgan Stanley/), "No");
  assert.equal(choice(/registered representative/), "No");
  assert.equal(choice(/familial relationship with any employee/), "No");
  assert.equal(choice(/referred or recommended/), "No");
  assert.equal(choice(/^In a capacity as a Government Official/), "N/A");
  assert.equal(choice(/^On the basis of employment as a Government Official/), "N/A");
  assert.equal(choice(/Optional Practical Training/), "No");
  assert.equal(choice(/number of languages/), "3");
  assert.equal(choice(/^Language Instance 3/), "Spanish");
  assert.equal(choice(/^Proficiency Instance 3/), "Intermediate", "B2 -> Intermediate");
  assert.equal(choice(/prompted you to apply/), "MS Career Site");
  assert.equal(detectJobRegion(document), "US", "Seattle read from the page heading, not from the menu");
  assert.equal(choice(/authorized to work for Morgan Stanley/), "Yes");
  // Acme Bank was an employer: the same question there gets "Yes".
  const former = { ...find(plan, /previously been employed/).field, label: "Have you previously been employed by Acme Bank?" };
  const again = planFill([former], p, { jobRegion: "EU" })[0];
  assert.equal(again.field.options[again.optionIndex], "Yes");
});

const MS_EDU = firstExisting("morganstanley-education.html");

test("morgan stanley education: level, split start date, degree, GPA, expected", { skip: !MS_EDU }, () => {
  loadHtml(readFileSync(fixture(MS_EDU), "utf8"), { scripts: false });
  const p = { ...profile, education: [{ school: "Ecole Alpha & Beta Business School", degree: "Bachelor of Science", field: "Data Science & Finance",
    level: "Bac+4", startDate: "2023-09", expectedGraduation: "2027-06", inProgress: true, gpa: "4.0 / 4.0" }],
    answers: { ...profile.answers, studyingAdditionalDegree: false, previousUniversityEducation: false } };
  const plan = planFill(extractFields(document), p, { jobRegion: "US" });
  const choice = (re) => { const e = find(plan, re); return e.field.options[e.optionIndex]; };
  assert.equal(choice(/^Education Level/), "Undergraduate");
  assert.equal(choice(/^Start Date \(Month\)/), "September");
  assert.equal(choice(/^Start Date \(Year\)/), "2023", "year preselected by the page next to an empty month is not an answer");
  assert.equal(find(plan, /^Start Date \(Month\)/).field.required, true, "required mark read from the fieldset legend");
  assert.equal(choice(/^Degree Type/), "BSc / BS", "no preference list: the BSc wording");
  const prefs = { ...p, education: [{ ...p.education[0], degreePreferences: ["BEng Hons", "BEng", "BSc Hons", "BSc"] }] };
  const withPrefs = planFill(extractFields(document), prefs, { jobRegion: "US" });
  const d = find(withPrefs, /^Degree Type/);
  assert.equal(d.field.options[d.optionIndex], "BEng Hons", "first available preference");
  assert.equal(choice(/cumulative GPA/), "GPA 4.0 /4");
  assert.equal(choice(/^Degree Expected/), "Expected");
  assert.equal(choice(/additional degree/), "No");
  assert.equal(choice(/previous university education/), "No");
  assert.equal(find(plan, /^Degree Type/).field.section, "Current / Most Recent Education", "a date legend is not the section of the next fields");
});
