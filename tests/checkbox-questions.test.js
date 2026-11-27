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
