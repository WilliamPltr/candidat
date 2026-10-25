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

test("rest of the world zone, unlabelled source list, current employer, written-out date", async () => {
  const { JSDOM } = await import("jsdom");
  const page = new JSDOM("<h1>Application 2027 Global Advisory Summer Internship Programme - Hong Kong</h1>").window.document;
  assert.equal(detectJobRegion(page), "Other");
  const field = (label, kind, options = []) => ({ fieldId: label, label, kind, options, optionEls: [], required: true, section: null, currentValue: null });
  const p = { ...profile, experience: [{ company: "Globex", current: true }, { company: "Acme Bank", current: false }],
    answers: { ...profile.answers, requiresSponsorshipOther: true, availabilityStart: "2027-01", howDidYouHear: "Company website" } };
  const [visa, source, current, start] = planFill([
    field("Do you need sponsorship for the current role you are applying for?", "select", ["Select", "Yes", "No"]),
    field("", "select", ["Select", "Advertisement", "Careers Fair", "Employee Referral", "LinkedIn", "Acme Careers Website", "Word of Mouth"]),
    field("Are you currently employed by Acme Bank?", "select", ["Select", "Yes", "No"]),
    field("When would you be available to start?", "textarea"),
  ], p, { jobRegion: "Other" });
  assert.equal(visa.field.options[visa.optionIndex], "Yes");
  assert.equal(source.field.options[source.optionIndex], "Acme Careers Website", "never a fair or a referral");
  assert.equal(current.field.options[current.optionIndex], "No", "a past employer is not the current one");
  assert.equal(start.value, "January 2027");
});

test("secondary education: system by nationality, closest baccalauréat series to check, grade band", () => {
  const p = { education: [
    { school: "Alpha School", degree: "Bachelor of Science", level: "Bac+4", country: "Spain" },
    { school: "Lycée Exemple", degree: "Baccalauréat général", level: "Bac", field: "Mathématiques, Sciences économiques et sociales", country: "France", gpa: "15.5/20" },
  ] };
  const field = (label, options) => ({ fieldId: label, label, kind: "select", options, optionEls: [], required: true, section: null, currentValue: null });
  const [system, track, result] = planFill([
    field("What pre-university education system did you follow?", ["Select", "British", "French", "Spanish", "Other"]),
    field("Baccalauréat taken", ["Select", "ES", "L", "S", "Other"]),
    field("Baccalauréat result", ["Select", "Baccalauréat - 20", "Baccalauréat - 16", "Baccalauréat - 14", "Baccalauréat - 8 or less"]),
  ], p);
  assert.equal(system.field.options[system.optionIndex], "French", "the baccalauréat entry, not the current studies");
  assert.equal(track.field.options[track.optionIndex], "S", "mathematics as a speciality counts as S");
  assert.equal(track.status, "review");
  const given = planFill([field("Baccalauréat taken", ["Select", "Economique", "Scientifique", "Other"])],
    { education: [{ ...p.education[1], series: "S" }] })[0];
  assert.equal(given.field.options[given.optionIndex], "Scientifique");
  assert.equal(given.status, "filled", "the series given in the profile needs no check");
  assert.equal(result.field.options[result.optionIndex], "Baccalauréat - 14", "15.5 falls in the 14 band");
});

test("experience blocks: by priority, questions about the block do not shift the numbering", () => {
  const p = { experience: [
    { company: "Lab", type: "Research", current: true, startDate: "2026-09" },
    { company: "Bank A", type: "Internship", industry: "Banking", priority: 1, current: false, startDate: "2026-01", endDate: "2026-02" },
    { company: "Bank B", type: "Internship", priority: 3, current: false, startDate: "2024-07", endDate: "2024-08" },
    { company: "Startup", type: "Entrepreneurship", priority: 2, current: true, startDate: "2022-08" },
  ], answers: { canContactEmployer: true } };
  const field = (label, kind = "select", options = ["Select", "Yes", "No"]) => ({ fieldId: label, label, kind, options, optionEls: [], required: true, section: "Employment Experience", currentValue: null });
  const entries = planFill([
    field("Employer name Instance 1", "text"), field("Employment type Instance 1", "select", ["Select", "Full time", "Internship", "Other"]),
    field("Is this your current employer?"), field("Reason for leaving / wanting to leave", "textarea"),
    field("Can we contact this employer? Instance 1"),
    field("Employer name Instance 2", "text"), field("Employer type other", "text"), field("Can we contact this employer? Instance 2"),
    field("Current company", "text"),
  ], p);
  const [name1, type1, current1, reason1, contact1, name2, typeOther2, contact2, currentCompany] = entries;
  assert.equal(typeOther2.value, "Entrepreneurship", "an unnumbered field belongs to the block before it");
  assert.equal(name1.value, "Bank A");
  assert.equal(type1.field.options[type1.optionIndex], "Internship");
  assert.equal(current1.field.options[current1.optionIndex], "No");
  assert.equal(reason1.value, "End of internship (fixed-term)");
  assert.equal(name2.value, "Startup", "priority 2; the employer questions of block 1 are not employer names");
  assert.equal(contact1.field.options[contact1.optionIndex], "Yes");
  assert.equal(contact2.field.options[contact2.optionIndex], "Yes");
  assert.equal(currentCompany.value, "Startup", "the current position with the best priority");
});

test("job zone from the form: region and city chosen for the position, never the candidate's own location", async () => {
  const { JSDOM } = await import("jsdom");
  const doc = new JSDOM("<h1>Application For 2027 Summer Internship Program</h1>").window.document;
  const field = (label, currentValue, section) => ({ label, kind: "select", currentValue, section });
  assert.equal(detectJobRegion(doc, [field("Please select a City", "Princeton", "Position Preference")]), "US");
  assert.equal(detectJobRegion(doc, [field("What Region are you applying to?", "Americas", "Application")]), "US");
  assert.equal(detectJobRegion(doc, [field("Current location", "London", "Position Preference")]), null, "the candidate's location");
  assert.equal(detectJobRegion(doc, [field("City", "London", "Personal Details")]), null, "an address field");
  const amers = new JSDOM("<h1>Application For 2027 Summer Internship Program - AMERS</h1>").window.document;
  assert.equal(detectJobRegion(amers), "US");
});

test("split date with a day part: a month-only answer starts on the 1st", () => {
  const field = (part, options) => ({ fieldId: part, label: `When is the earliest date you can commence employment? (${part})`, name: `d--${part.toUpperCase()}`, kind: "select", options, optionEls: [], required: true, section: null, currentValue: null });
  const days = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, "0"));
  const [day, month, year] = planFill([field("Day", days), field("Month", ["January", "February"]), field("Year", ["2026", "2027"])],
    { answers: { availabilityStart: "2027-01" } });
  assert.deepEqual([day, month, year].map((e) => e.field.options[e.optionIndex]), ["01", "January", "2027"]);
});

test("double major: each speciality of the field, broad family lists, city and grade scale of the studies", () => {
  const p = { address: { city: "Lyon", country: "Spain" },
    education: [{ field: "Data Science & Finance", city: "Paris", country: "France", gpa: "3.8 / 4.0" }, { field: "Engineering" }] };
  const families = ["Economics", "Computer Science/Tech", "Math", "Finance", "Engineering", "Science"];
  const subjects = ["Accountancy", "Data Science", "Engineering - General", "Finance"];
  const field = (label, options = null) => ({ fieldId: label, label, kind: options ? "select" : "text", options, optionEls: [], required: true, section: "Current / Most Recent University Education", currentValue: null });
  const entries = planFill([
    field("Country of Study", ["Spain", "France"]), field("City / Town of Current University"),
    field("Result Scale Instance 1", ["GPA", "0.0 to 20.0", "Numeric scale out of 4"]),
    field("Major 1 - Most Relevant Field of Study", families), field("Major 1 - Subject / Major", subjects),
    field("Major 2 - Most Relevant Field of Study", families), field("Major 2 - Subject/Major", subjects),
  ], p);
  const shown = entries.map((e) => (e.optionIndex >= 0 ? e.field.options[e.optionIndex] : e.value));
  assert.deepEqual(shown, ["France", "Paris", "GPA", "Computer Science/Tech", "Data Science", "Finance", "Finance"],
    "Major 2 is the second speciality, not the second degree");
});

test("language levels: C1 is fluent even where a native speaker falls back on the top level", () => {
  const field = (label, options) => ({ fieldId: label, label, kind: "select", options, optionEls: [], required: true, section: null, currentValue: null });
  const p = { languages: [{ language: "French", level: "Native", cefr: "C2" }, { language: "English", level: "Fluent", cefr: "C1" }, { language: "Spanish", level: "Proficient", cefr: "B2" }] };
  const english = ["Basic", "Intermediate", "Fluent", "Native"];
  const french = ["Débutant", "Intermédiaire", "Avancé", "Courant"];
  const picks = planFill([field("Proficiency Instance 1", english), field("Proficiency Instance 2", english), field("Proficiency Instance 3", english),
    field("Niveau de langue 1", french), field("Niveau de langue 2", french)], p).map((e) => e.field.options[e.optionIndex]);
  assert.deepEqual(picks, ["Native", "Fluent", "Intermediate", "Courant", "Courant"]);
});

test("computer languages: programming entries, never the spoken languages", () => {
  const field = (label, options) => ({ fieldId: label, label, kind: "select", options, optionEls: [], required: false, section: "Computer Languages", currentValue: null });
  const code = ["C/C++", "Matlab", "Java/Java Servlets/JSP", "SQL/Database Programming", "Python", "Other"];
  const level = ["Basic", "Intermediate", "Advanced"];
  const p = { languages: [{ language: "French", level: "Native", cefr: "C2" }], programming: [{ language: "Python", level: "Advanced" }, { language: "SQL", level: "Intermediate" }] };
  const picks = planFill([field("Computer Languages Instance 1", code), field("Proficiency Instance 1", level),
    field("Computer Languages Instance 2", code), field("Proficiency Instance 2", level)], p).map((e) => e.field.options[e.optionIndex]);
  assert.deepEqual(picks, ["Python", "Advanced", "SQL/Database Programming", "Intermediate"]);
  const none = planFill([field("Proficiency", level)], { languages: p.languages })[0];
  assert.equal(none.profileKey, "programming[0].level", "without programming entries the level stays empty");
  assert.equal(none.optionIndex, -1);
});

test("school lists: own name first, other names next, excluded campuses never, partner school last", () => {
  const p = { education: [{ school: "AlphaPolytechnique", schoolAliases: ["Alpha Polytechnique", "Alpha Paris", "Alpha"], schoolExcludes: ["Lyon", "Nantes", "Méditerranée"],
    jointSchool: "Beta Business School", jointSchoolAliases: ["Beta"] }], answers: { studyingAdditionalDegree: true } };
  const pick = (options) => {
    const [e] = planFill([{ fieldId: "s", label: "University / School", kind: "select", options, optionEls: [], required: true, section: "Education", currentValue: null }], p);
    return e.field.options[e.optionIndex] ?? null;
  };
  assert.equal(pick(["Alpha Lyon", "Alpha Nantes", "Alpha Paris", "AlphaPolytechnique", "Beta"]), "AlphaPolytechnique");
  assert.equal(pick(["Alpha Lyon", "Alpha Nantes", "Alpha Paris", "Beta"]), "Alpha Paris");
  assert.equal(pick(["Alpha Lyon", "Alpha Méditerranée", "Beta Business School"]), "Beta Business School", "no Alpha campus but Paris: the partner school");
});

test("business groups: the box named in the job's title is ticked, the others are left alone", () => {
  const box = (label) => ({ fieldId: label, label, kind: "checkbox", question: "Opportunities are available in our below business groups, please select those you are most interested in applying to.", options: null, optionEls: [], required: true, section: null, currentValue: null });
  const [credit, finance, tech] = planFill([box("Credit"), box("Finance"), box("Technology")], {}, { title: "2027 Blackstone Global Fund Finance Summer Analyst" });
  assert.equal(finance.check, true);
  assert.equal(credit.status, "skip");
  assert.equal(tech.status, "skip");
});

test("a free-text answer says N/A when the label asks for it, No otherwise", () => {
  const field = (label) => ({ fieldId: label, label, kind: "text", options: null, optionEls: [], required: true, section: null, currentValue: null });
  const p = { answers: { knowsSomeoneAtCompany: false } };
  const [referred, related] = planFill([field("If you were referred by a Graham employee, please enter their name. If not, write N/A."), field("Are you related to anyone working for the firm?")], p);
  assert.equal(referred.value, "N/A");
  assert.equal(related.value, "No");
});

test("open questions answered with facts from the profile: languages known, distinctions and roles", () => {
  const field = (label, kind = "textarea") => ({ fieldId: label, label, kind, options: null, optionEls: [], required: false, section: null, currentValue: null });
  const p = { programming: [{ language: "Python", level: "Advanced" }, { language: "SQL", level: "Intermediate" }],
    awards: [{ title: "1st out of 74 at a trading challenge" }], activities: [{ organization: "Finance Club", role: "Treasurer", startDate: "2023-11", endDate: "2024-11" }] };
  const [langs, honours, essay] = planFill([
    field("Please note any other computer programming languages that you have experience with"),
    field("Please note any positions of responsibility / awards / accomplishments relevant to this role"),
    field("In 300 words or less, please state why you are interested in this programme"),
  ], p);
  assert.equal(langs.value, "Python (Advanced), SQL (Intermediate)");
  assert.equal(honours.value, "Treasurer, Finance Club (2023-2024); 1st out of 74 at a trading challenge");
  assert.equal(essay.status, "unknown", "a motivation essay is not a fact: left for the user");
});
