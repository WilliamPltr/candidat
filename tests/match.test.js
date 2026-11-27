import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage, profile } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill, formatDate } from "../src/content/match.js";
import { RULES, matchRule } from "../src/content/rules.js";
import { normalizeText } from "../src/shared/normalize.js";

const planById = () => {
  const win = loadPage("simple-form.html");
  const plan = planFill(extractFields(win.document), profile);
  return Object.fromEntries(plan.map((e) => [e.field.fieldId, e]));
};

test("rules dictionary covers at least 40 FR/EN labels", () => {
  const count = RULES.reduce((n, r) => n + r.patterns.length, 0);
  assert.ok(count >= 40, `only ${count} patterns`);
});

test("rule examples", () => {
  const cases = [
    ["First name", "identity.firstName"], ["Prénom", "identity.firstName"], ["Last Name", "identity.lastName"],
    ["Nom", "identity.lastName"], ["Full name", "identity.fullName"], ["Adresse e-mail", "identity.email"],
    ["Numéro de téléphone", "identity.phone"], ["Country code", "identity.phoneCountryCode"],
    ["Date de naissance", "identity.dateOfBirth"], ["Code postal", "address.postalCode"],
    ["LinkedIn profile", "links.linkedin"], ["School or University", "education[0].school"],
    ["Field of study", "education[0].field"], ["Êtes-vous mobile géographiquement ?", "answers.willingToRelocate"],
    ["Do you require visa sponsorship?", "answers.requiresSponsorship"],
    ["Why do you want to work with us?", null],
    ["How did you hear about us?", "answers.howDidYouHear"],
    ["Are you authorized to work in the UK?", "answers.workAuthorizationUK"],
    ["Do you require visa sponsorship to work in the United States?", "answers.requiresSponsorshipUS"],
    ["Are you legally authorized to work in the country for which you are applying?", "answers.workAuthorization"],
    ["Have you started college/university?", "answers.startedUniversity"],
    ["Legal Middle Name", "identity.middleName"], ["Title", "identity.title"],
    ["How do you pronounce your name?", "answers.namePronunciation"],
  ];
  for (const [label, key] of cases) assert.equal(matchRule(normalizeText(label), ""), key, label);
  assert.equal(matchRule("preferred desk location", ""), null);
  assert.equal(matchRule(normalizeText("County/State"), ""), "address.region");
  assert.equal(matchRule(normalizeText("State"), ""), "address.region");
  assert.equal(matchRule(normalizeText("Do you have a campus address?"), ""), "answers.hasCampusAddress");
  assert.equal(matchRule(normalizeText("Statement of purpose"), ""), null);
  assert.equal(matchRule("start date", "education"), "education[0].startDate");
  assert.equal(matchRule("start date", ""), "answers.availabilityStart");
});

test("plan: simple fields, selects, radios, dates", () => {
  const p = planById();
  assert.equal(p.first_name.value, "Alex");
  assert.equal(p.lastname.value, "Martin");
  assert.equal(p.mail.value, "alex@example.com");
  assert.equal(p.ph.value, "0600000000");
  assert.equal(p["urls[LinkedIn]"].value, "https://linkedin.com/in/alex");
  assert.equal(p.dob.value, "2003-05-17");
  assert.equal(p.grad.value, "06/2027");
  assert.equal(p.grad.status, "filled");
  assert.equal(p.country.field.options[p.country.optionIndex], "France");
  assert.equal(p.nat.field.options[p.nat.optionIndex], "French");
  assert.equal(p.euauth.field.options[p.euauth.optionIndex], "Yes");
  assert.equal(p.edustart.value, "2023-09");
  assert.equal(p.school.value, "Test School");
  assert.equal(p.gh.value, "https://github.com/alex");
});

test("plan: already filled, unknown and file fields", async () => {
  const p = planById();
  assert.equal(p.city.status, "filled");
  assert.equal(p.city.note, "replaced", "Lyon on the page, Paris in the profile");
  const { planFill } = await import("../src/content/match.js");
  const field = (label, kind, currentValue, options = null) => ({ fieldId: label, label, kind, options, optionEls: [], required: true, section: null, currentValue });
  const [phone, country, guess] = planFill([
    field("Phone number", "tel", "+33 6 00 00 00 00"),
    field("Country", "select", "France", ["Spain", "France"]),
    field("Current location", "text", "Lyon, France"),
  ], { identity: { phone: "0600000000", phoneCountryCode: "+33" }, address: { country: "France", city: "Paris" } });
  assert.equal(phone.status, "skip", "same number, other format");
  assert.equal(country.status, "skip", "same option");
  assert.equal(guess.status, "skip", "a guessed answer never replaces the page's value");
  assert.equal(p.desk.status, "unknown");
  assert.equal(p.why.status, "unknown");
  assert.equal(p.resume.status, "unknown", "a file field without a CV label is left to the user");
});

test("formatDate guesses a format and flags it for review when there is no hint", () => {
  assert.deepEqual(formatDate("2027-06", { placeholder: "MM/YYYY" }), { value: "06/2027", review: false });
  assert.deepEqual(formatDate("2027-06", { inputType: "month" }), { value: "2027-06", review: false });
  assert.deepEqual(formatDate("2003-05-17", {}), { value: "17/05/2003", review: true });
  assert.deepEqual(formatDate("2027-06", { placeholder: "DD/MM/YYYY" }), { value: "01/06/2027", review: true });
  assert.equal(formatDate("not a date", {}), null);
});

test("sources: generic online source preferred, traceable ones never picked", async () => {
  const { planFill } = await import("../src/content/match.js");
  const field = (label, options) => ({ fieldId: label, label, kind: "select", options, optionEls: [], required: true, section: null, currentValue: null });
  const p = { answers: { howDidYouHear: "Company website" } };
  const [secondary, primary] = planFill([
    field("Secondary Source Instance 1", ["Morgan Stanley Virtual Event Series", "MS Career Site"]),
    field("What prompted you to apply?", ["Advertisement", "Campus Event/Job Fair/Career Site", "Employee Referral", "Internet Site", "MS Career Site"]),
  ], p);
  assert.equal(secondary.field.options[secondary.optionIndex], "MS Career Site");
  assert.equal(primary.field.options[primary.optionIndex], "MS Career Site");
  const [onlyEvents] = planFill([field("How did you hear about us?", ["Career Fair", "Internet Site", "Employee Referral"])], p);
  assert.equal(onlyEvents.field.options[onlyEvents.optionIndex], "Internet Site");
});

test("language level: CEFR decides", async () => {
  const { planFill } = await import("../src/content/match.js");
  const level = { fieldId: "p3", label: "Proficiency Instance 3", kind: "select", options: ["Beginner", "Intermediate", "Fluent", "Native"], optionEls: [], required: true, section: null, currentValue: null };
  const p = { languages: [{}, {}, { language: "Spanish", level: "Proficient", cefr: "B2" }] };
  const [e] = planFill([level], p);
  assert.equal(e.field.options[e.optionIndex], "Intermediate");
});

test("degree: Bachelor of Science -> the BSc option, even when it reads \"BSc / BS\"", async () => {
  const { planFill } = await import("../src/content/match.js");
  const options = ["Other", "Associate", "BA", "BA Hons", "BBA", "BSc / BS", "BSc Hons", "MSc"];
  const p = { education: [{ degree: "Bachelor of Science", inProgress: true }] };
  const field = (label, opts) => ({ fieldId: label, label, kind: "select", options: opts, optionEls: [], required: true, section: "Education", currentValue: null });
  const [degree, level, status] = planFill([
    field("Degree Type Instance 1", options),
    field("Education Level (Highest Level Pursuing / Received)", ["Graduate", "Undergraduate"]),
    field("Degree Expected / Obtained", ["Expected", "Obtained"]),
  ], p);
  assert.equal(degree.field.options[degree.optionIndex], "BSc / BS");
  assert.equal(level.field.options[level.optionIndex], "Undergraduate");
  assert.equal(status.field.options[status.optionIndex], "Expected");
});

test("joint degree: the second education block gets the partner school, numbering follows the page", async () => {
  const { planFill } = await import("../src/content/match.js");
  const sel = (label, options, currentValue = null) => ({ fieldId: label + Math.random(), label, kind: "select", options, optionEls: [], required: true, section: "Current / Most Recent Education", currentValue });
  const schools = ["Ecole Alpha", "Beta Business School", "Gamma University"];
  const degrees = ["BSc / BS", "BEng", "BEng Hons", "MSc"];
  const p = {
    education: [{ school: "Ecole Alpha & Beta Business School", jointSchool: "Beta Business School", degree: "Bachelor of Science",
      degreePreferences: ["BEng Hons", "BEng", "BSc Hons", "BSc"], country: "France", inProgress: true }],
    answers: { studyingAdditionalDegree: true },
  };
  const plan = planFill([
    sel("Location of Study Instance 1", ["France", "Germany"]),
    sel("University / School", schools, "Ecole Alpha"), // already filled by hand: still counts
    sel("Degree Type Instance 1", degrees),
    sel("Are you currently studying for an additional degree?", ["Yes", "No"]),
    sel("Location of Study Instance 2", ["France", "Germany"]),
    sel("University/School", schools),
    sel("Degree Type Instance 2", degrees),
  ], p);
  const pick = (i) => plan[i].field.options[plan[i].optionIndex];
  assert.equal(pick(0), "France");
  assert.equal(plan[1].status, "skip");
  assert.equal(pick(2), "BEng Hons");
  assert.equal(pick(3), "Yes");
  assert.equal(pick(4), "France");
  assert.equal(pick(5), "Beta Business School");
  assert.equal(pick(6), "BEng Hons");
});

test("file fields: CV and cover letter by label, other uploads left to the user", async () => {
  const { planFill, documentKind } = await import("../src/content/match.js");
  assert.equal(documentKind("Attach Résumé/CV File upload field, to activate press space bar"), "cv");
  assert.equal(documentKind("Cover Letter"), "coverLetter");
  assert.equal(documentKind("Lettre de motivation"), "coverLetter");
  assert.equal(documentKind("Transcript"), null);
  const file = (label) => ({ fieldId: label, label, kind: "file", options: null, required: true, section: null, currentValue: null });
  const [cv, letter, transcript] = planFill([file("Resume/CV"), file("Cover letter"), file("Transcript")], {}, { documents: { cv: { name: "CV.pdf" } } });
  assert.equal(cv.status, "filled");
  assert.equal(letter.note, "missing-in-profile", "no cover letter stored");
  assert.equal(transcript.profileKey, null);
});

test("self-identification: gender, ethnicity preference order, military", async () => {
  const { planFill } = await import("../src/content/match.js");
  const sel = (label, options) => ({ fieldId: label, label, kind: "select", options, optionEls: [], required: true, section: null, currentValue: null });
  const p = { identity: { gender: "Male" }, diversity: { ethnicityPreferences: ["White and Black Caribbean", "White and Black", "White"], militaryService: false, disability: false, sexualOrientation: "Heterosexual" } };
  const us = ["American Indian or Alaska Native (not Hispanic or Latino)", "Black or African American (not Hispanic or Latino)", "Hispanic or Latino", "Two or More Races (not Hispanic or Latino)", "White (not Hispanic or Latino)", "Prefer not to disclose"];
  const uk = ["White - British", "Mixed - White and Black African", "Mixed - White and Black Caribbean", "Black - Caribbean", "Prefer not to say"];
  const plan = planFill([
    sel("Gender", ["Female", "Male", "Prefer not to say"]),
    sel("Race/Ethnicity", us),
    sel("Ethnic origin", uk),
    sel("Ethnicity", ["Asian", "Black", "White", "Other"]),
    sel("Current Military Status", ["I prefer not to answer", "Member of the military reserves", "No military service", "Prior military service, but not U.S."]),
    sel("Sexual orientation", ["Bisexual", "Gay or lesbian", "Heterosexual or straight", "Prefer not to say"]),
    sel("Do you have a disability?", ["Yes, I have a disability (or previously had a disability)", "No, I do not have a disability", "I do not want to answer"]),
  ], p);
  const pick = (i) => plan[i].field.options[plan[i].optionIndex];
  assert.equal(pick(0), "Male");
  assert.equal(pick(1), "Two or More Races (not Hispanic or Latino)", "no Caribbean mix in US lists: the mixed option");
  assert.equal(pick(2), "Mixed - White and Black Caribbean");
  assert.equal(pick(3), "White", "no mixed option at all: White");
  assert.equal(pick(4), "No military service");
  assert.equal(pick(5), "Heterosexual or straight");
  assert.equal(pick(6), "No, I do not have a disability");
});

test("a field showing the right value but flagged invalid by the page is typed again", async () => {
  const { planFill } = await import("../src/content/match.js");
  const field = (invalid) => ({ fieldId: "f", label: "Given Name(s)", kind: "text", options: null, optionEls: [], required: true, section: null, currentValue: "Alex", invalid });
  const p = { identity: { firstName: "Alex" } };
  assert.equal(planFill([field(false)], p)[0].status, "skip");
  const again = planFill([field(true)], p)[0];
  assert.equal(again.status, "filled");
  assert.equal(again.note, "retyped");
});
