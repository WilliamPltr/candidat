// Generalization check: labels from portals the rules were NOT written from (Greenhouse, Workday,
// SmartRecruiters, Taleo, French/UK/Swiss banks), including labels that must match nothing.
// Set 1 was used once to fix gaps; set 2 was written afterwards and measured untouched (98 %).
// A failure here means a rule change broke a label that used to be handled correctly.
import { test } from "node:test";
import assert from "node:assert/strict";
import { matchRule } from "../src/content/rules.js";
import { normalizeText } from "../src/shared/normalize.js";

const S = "select", T = "text";

// Same preparation as match.js (instance numbers and date parts are handled there).
const prepare = (label) => normalizeText(label).replace(/\binstance \d+\b/, "").replace(/\s*\b(month|year|day|mois|annee|jour)$/, "").trim();

function check(cases) {
  const errors = cases
    .map(([label, kind, expected, section = ""]) => ({ label, expected, got: matchRule(prepare(label), normalizeText(section), kind) }))
    .filter((r) => r.got !== r.expected)
    .map((r) => `${r.label} -> ${r.got} (expected ${r.expected})`);
  assert.deepEqual(errors, []);
}

test("generalization set 1 (other portals)", () => {
  check([
  // Greenhouse
  ["First Name", T, "identity.firstName"], ["Last Name", T, "identity.lastName"], ["Preferred First Name", T, "identity.firstName"],
  ["Email", T, "identity.email"], ["Phone", T, "identity.phone"], ["Location (City)", T, "address.location"],
  ["LinkedIn Profile", T, "links.linkedin"], ["Website", T, "links.website"], ["School", S, "education[0].school"],
  ["Degree", S, "education[0].degree"], ["Discipline", S, "education[0].field"], ["Start date year", S, "education[0].startDate", "Education"],
  ["End date month", S, "education[0].endDate", "Education"], ["Are you legally authorized to work in the United States?", S, "answers.workAuthorizationUS"],
  ["Will you now or in the future require sponsorship for employment visa status (e.g. H-1B visa status)?", S, "answers.requiresSponsorship"],
  ["How did you hear about this job?", S, "answers.howDidYouHear"], ["Gender", S, "identity.gender"], ["Are you Hispanic/Latino?", S, "diversity.hispanicOrLatino"],
  ["Veteran Status", S, "diversity.militaryService"], ["Disability Status", S, "diversity.disability"],
  ["Why do you want to work at Stripe?", "textarea", null], ["Cover Letter", T, null], ["What is your desired salary?", T, null],
  // Workday
  ["Given Name(s)", T, "identity.firstName"], ["Family Name", T, "identity.lastName"], ["Address Line 1", T, "address.street"],
  ["City", T, "address.city"], ["Postal Code", T, "address.postalCode"], ["Country", S, "address.country"], ["State", S, "address.region"],
  ["Phone Device Type", S, null], ["Country Phone Code", S, "identity.phoneCountryCode"], ["Phone Number", T, "identity.phone"],
  ["Phone Extension", T, null], ["Job Title", T, "experience[0].title", "Work Experience"], ["Company", T, "experience[0].company", "Work Experience"],
  ["Location", T, "experience[0].location", "Work Experience"], ["I currently work here", "checkbox", "experience[0].current", "Work Experience"], ["Role Description", "textarea", "experience[0].description", "Work Experience"],
  ["School or University", S, "education[0].school"], ["Field of Study", S, "education[0].field"], ["Overall Result (GPA)", T, "education[0].gpa"],
  ["Language", S, "languages[0].language"], ["Fluent", "checkbox", null], ["Comprehension", S, null],
  ["Have you previously worked for Goldman Sachs?", S, "answers.previouslyEmployedHere"],
  ["Are you currently employed by Rothschild & Co?", S, "answers.previouslyEmployedHere"],
  ["Have you ever attended a Rothschild & Co event?", S, "answers.attendedCompanyEvent"],
  ["What pre-university education system did you follow?", S, "secondary.system"],
  ["Do you have any employment experience?", S, "experience.any"], ["Avez-vous une expérience professionnelle ?", S, "experience.any"],
  ["Is this your current employer?", S, "experience[0].current", "Employment Experience"], ["Can we contact this employer?", S, "answers.canContactEmployer", "Employment Experience"],
  ["Employment type", S, "experience[0].type", "Employment Experience"], ["Industry", S, "experience[0].industry", "Employment Experience"],
  ["Reason for leaving", "textarea", "experience[0].reasonForLeaving", "Employment Experience"], ["Who is your current employer?", T, "experience.current.company", "Employment Experience"],
  ["Do you have legal authorization to work in the country work location (where the role is based)?", S, "answers.workAuthorization"],
  ["I affirm I will be able to provide documentation to evidence my legal authorization to work for BlackRock in the country", S, "answers.workAuthorization"],
  ["Will you need to obtain, renew, extend or transfer a visa or work permit in order to commence work?", S, "answers.requiresSponsorship"],
  ["When is the earliest date you can commence employment?", S, "answers.availabilityStart"],
  ["Do you have an alternative address? (term time / college address)", S, "answers.hasCampusAddress"],
  ["City / Town of Current University", T, "education[0].city"], ["Result Scale", S, "education[0].gpaScale"], ["GPA Scale Out Of", S, "education[0].gpaScaleMax"],
  ["Languages", S, "languages[0].language"], ["Please detail your spoken proficiency language skills", S, "languages[0].level"],
  ["Please detail your written proficiency language skills", S, "languages[0].level"], ["Languages spoken", "checkboxes", "languages[*].language"],
  ["Do you have a Personal Relationship* with a current BlackRock employee or contingent worker?", S, "answers.knowsSomeoneAtCompany"],
  ["Please select your gender.", S, "identity.gender"], ["What is your gender?", S, "identity.gender"],
  ["I understand that upon submitting my application, I will be required to complete a pre-interview assessment or coding test", "checkbox", "answers.acceptConsents"],
  ["Deuxième prénom", T, "identity.middleName"], ["Prénom", T, "identity.firstName"],
  ["Quelle a été l'origine de votre candidature ? Source :", "radio", "answers.howDidYouHear"], ["Niveau de Formation visé :", "radio", "education[0].degree"],
  ["Travailleur en situation de handicap : Disposez-vous d'un titre de reconnaissance administrative de votre situation de handicap ?", "radio", "diversity.disability"],
  ["University email address", "textarea", "identity.schoolEmail"], ["Email address", T, "identity.email"],
  ["In the past two years, have you donated to, or engaged in volunteer work for a state or local political campaign?", S, "answers.politicalContributions"],
  ["Are any of your relatives or members of your household employed by the Firm?", S, "answers.knowsSomeoneAtCompany"],
  ["If yes, please outline the details of your current visa (Tier, expiration date, sponsor, etc.)", "textarea", null],
  ["Graduation Month", S, "education[0].expectedGraduation"],
  ["Which level of degree are you currently completing?", "radio", "education[0].degree"],
  ["Have you graduated?", S, "education[0].graduated"], ["Would you like to include any previous universities or degrees?", S, "answers.previousUniversityEducation"],
  ["Are you considering taking a Masters?", S, "answers.considersMasters"], ["Do you plan to pursue an MBA?", S, "answers.considersMasters"], ["Name of your university", T, "education[0].school"],
  ["Have you ever been interviewed by Rothschild & Co?", S, "answers.previouslyApplied"], ["Have you previously applied to Goldman Sachs?", S, "answers.previouslyApplied"],
  ["Do you currently hold, or have you held in the past five years, a position with a government or regulatory entity?", S, "answers.governmentOfficial"],
  ["Do you knowingly have any connections to anyone that is currently a Client of Rothschild & Co?", S, "answers.knowsSomeoneAtCompany"], ["Are you at least 18 years of age?", S, "answers.over18"],
  ["Do you have a relative who works for the company?", S, "answers.knowsSomeoneAtCompany"],
  ["Do you have any non-compete or non-solicitation agreements?", S, null],
  // SmartRecruiters / Taleo / Oracle
  ["Confirm your email", T, "identity.email"], ["Mobile phone number", T, "identity.phone"], ["Message to the Hiring Manager", "textarea", null],
  ["Date Available", T, "answers.availabilityStart"], ["Earliest start date", T, "answers.availabilityStart"], ["Salary expectations", T, null],
  ["Have you ever been convicted of a criminal offence?", S, null], ["Do you hold a valid driving licence?", S, null],
  ["Are you a citizen of the European Union?", S, "answers.workAuthorizationEU"], ["Nationality", S, "identity.nationality"],
  ["Date of Birth", T, "identity.dateOfBirth"], ["Middle Name", T, "identity.middleName"], ["Suffix", S, null], ["Title", S, "identity.title"],
  ["Pronouns", S, "diversity.pronouns"], ["Sexual Orientation", S, "diversity.sexualOrientation"], ["Ethnic Origin", S, "diversity.ethnicityPreferences"],
  ["Are you currently enrolled in a degree programme?", S, "education[0].inProgress"],
  // French portals (banks, WTTJ)
  ["Prénom", T, "identity.firstName"], ["Nom", T, "identity.lastName"], ["Adresse e-mail", T, "identity.email"], ["Téléphone portable", T, "identity.phone"],
  ["Code postal", T, "address.postalCode"], ["Ville", T, "address.city"], ["Pays", S, "address.country"], ["Date de naissance", T, "identity.dateOfBirth"],
  ["Nationalité", S, "identity.nationality"], ["École / Université", S, "education[0].school"], ["Niveau d'études", S, "education[0].studyLevel"],
  ["Spécialité", T, "education[0].field"], ["Date de début souhaitée", T, "answers.availabilityStart"], ["Durée du stage", S, "answers.internshipDurationMonths"],
  ["Comment avez-vous connu notre entreprise ?", S, "answers.howDidYouHear"], ["Lettre de motivation", "textarea", null],
  ["Profil LinkedIn", T, "links.linkedin"], ["Êtes-vous mobile géographiquement ?", S, "answers.willingToRelocate"],
  ["Avez-vous déjà travaillé chez BNP Paribas ?", S, "answers.previouslyEmployedHere"], ["Prétentions salariales", T, null],
  ["Civilité", S, "identity.title"], ["Langues parlées", "checkboxes", "languages[*].language"], ["Niveau d'anglais", S, null],
  // UK / CH banks
  ["Forename", T, "identity.firstName"], ["Surname", T, "identity.lastName"], ["Postcode", T, "address.postalCode"], ["County", S, "address.region"],
  ["Do you have the right to work in the UK?", S, "answers.workAuthorizationUK"], ["Do you require a work permit to work in Switzerland?", S, "answers.workAuthorizationSwitzerland"],
  ["Predicted degree classification", S, null], ["A-level results", T, null], ["University", S, "education[0].school"],
  ["Year of graduation", S, "education[0].expectedGraduation"], ["Which division are you applying to?", S, null],
  ["Please confirm you have read the privacy notice", "checkbox", "answers.acceptConsents"], ["I agree to the terms and conditions", "checkbox", "answers.acceptConsents"],
  ["Subscribe to our newsletter", "checkbox", null], ["Are you a politically exposed person?", S, "answers.governmentOfficial"],
  ]);
});

test("generalization set 2 (written after the fixes)", () => {
  check([
  ["Legal first name", T, "identity.firstName"], ["Last name / Surname", T, "identity.lastName"], ["Your full name", T, "identity.fullName"],
  ["E-mail address", T, "identity.email"], ["Work email", T, null], ["Emergency contact phone", T, null], ["Cell phone", T, "identity.phone"],
  ["Personal website / portfolio", T, "links.website"], ["GitHub profile", T, "links.github"], ["Twitter", T, null],
  ["Street address", T, "address.street"], ["Town / City", T, "address.city"], ["ZIP code", T, "address.postalCode"], ["Province", S, "address.region"],
  ["Country of residence", S, "address.country"], ["Citizenship", S, "identity.nationality"],
  ["Name of university", S, "education[0].school"], ["Major", S, "education[0].field"], ["Degree type", S, "education[0].degree"],
  ["Graduation date", T, "education[0].expectedGraduation"], ["Month of graduation", S, "education[0].expectedGraduation"],
  ["Cumulative GPA", T, "education[0].gpa"], ["Employer", T, "experience[0].company", "Employment history"], ["Position title", T, "experience[0].title", "Employment history"],
  ["When can you start?", T, "answers.availabilityStart"], ["Availability date", T, "answers.availabilityStart"], ["Notice period", T, "answers.noticePeriod"],
  ["Are you willing to relocate?", S, "answers.willingToRelocate"], ["Do you now, or will you in the future, need visa sponsorship to work in the UK?", S, "answers.requiresSponsorshipUK"],
  ["Are you eligible to work in Switzerland?", S, "answers.workAuthorizationSwitzerland"], ["Right to work", S, "answers.workAuthorization"],
  ["Where did you hear about this opportunity?", S, "answers.howDidYouHear"], ["Referral source", S, "answers.howDidYouHear"],
  ["Were you referred by an employee?", S, "answers.knowsSomeoneAtCompany"], ["Do you know anyone who works here?", S, "answers.knowsSomeoneAtCompany"],
  ["Have you worked for us before?", S, "answers.previouslyEmployedHere"], ["Have you applied to this company before?", S, null],
  ["Race", S, "diversity.ethnicityPreferences"], ["Gender identity", S, "diversity.genderIdentity"], ["Do you identify as transgender?", S, "diversity.transgender"],
  ["Protected veteran status", S, "diversity.militaryService"], ["Do you consider yourself to have a disability?", S, "diversity.disability"],
  ["Résumé", "file", null], ["Tell us about a project you are proud of", "textarea", null], ["Additional comments", "textarea", null],
  ["Prénom usuel", T, "identity.firstName"], ["Nom de naissance", T, null], ["Numéro de téléphone fixe", T, null],
  ["Département", S, "address.region"], ["J'accepte la politique de confidentialité", "checkbox", "answers.acceptConsents"],
  ]);
});
