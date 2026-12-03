import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';
import { applyEntry } from '../src/content/fill.js';

test('different checkbox names under one question are grouped; source chooses one safe option', async () => {
  loadHtml(`<fieldset><label for="question" class="_required_test">How did you hear about Example?</label>
    <label><input type="checkbox" name="Career fair">Career fair</label>
    <label><input type="checkbox" name="Example company website">Example company website</label>
    <label><input type="checkbox" name="LinkedIn">LinkedIn</label>
    <label><input type="checkbox" name="Employee Referral">Employee Referral</label></fieldset>`, {scripts:false});
  const fields=extractFields(document);
  assert.equal(fields.length,1);
  assert.equal(fields[0].kind,'checkboxes');
  assert.equal(fields[0].required,true);
  const [entry]=planFill(fields,{answers:{howDidYouHear:'Company website'}});
  assert.deepEqual(entry.optionIndexes,[1]);
  assert.equal(await applyEntry(entry),true);
  assert.deepEqual([...document.querySelectorAll('input')].map(e=>e.checked),[false,true,false,false]);
});

test('a fieldset containing unrelated controls does not merge its checkboxes', () => {
  loadHtml(`<fieldset><legend>Profile</legend><label>First name<input name="first"></label>
    <label><input type="checkbox" name="consent">I agree</label><label><input type="checkbox" name="current">I currently work here</label></fieldset>`,{scripts:false});
  assert.equal(extractFields(document).filter(f=>f.kind==='checkbox').length,2);
});

// Decision of 2026-12-03: every agreement, consent, certification and privacy box is ticked when the
// profile accepts consents; a box stating a fact about the candidate is not an agreement.
test("certifications, declarations, privacy and 'I have read' boxes are agreements; facts are not", async () => {
  const { planFill } = await import("../src/content/match.js");
  const box = (label, section = null) => ({ fieldId: label, label, kind: "checkbox", currentValue: null, required: true, section });
  const p = { answers: { acceptConsents: true } };
  const agreements = ["I certify that the information in this application is complete and correct.", "I have read and understood the Privacy Notice.",
    "I declare that the above is accurate and complete.", "Je certifie l'exactitude des informations fournies.", "J'atteste avoir pris connaissance de la politique de protection des données.",
    "By checking this box, you agree to our recruitment terms.", "I acknowledge the GDPR notice."];
  for (const label of agreements) {
    const [e] = planFill([box(label)], p);
    assert.equal(e.check, true, label);
    assert.equal(e.profileKey, "answers.acceptConsents", label);
  }
  const [signed] = planFill([box("I accept", "Candidate Agreement")], p);
  assert.equal(signed.check, true);
  for (const label of ["I confirm that I am over 18 years of age.", "I certify that I am authorized to work in the UK.", "I confirm I have no relatives working at the firm."]) {
    const [e] = planFill([box(label)], p);
    assert.notEqual(e.profileKey, "answers.acceptConsents", label);
  }
  const [unset] = planFill([box("I certify that the information in this application is complete and correct.")], { answers: { acceptConsents: null } });
  assert.notEqual(unset.check, true);
});
