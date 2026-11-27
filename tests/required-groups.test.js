import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';

test('radio group keeps required legend and ARIA requirements instead of reporting an optional unknown', () => {
  loadHtml(`<fieldset><legend>Please let us know if you have worked for Example before. *</legend>
    <div aria-required="true"><label><input type="radio" name="prior" value="yes">Yes</label><label><input type="radio" name="prior" value="no">No</label></div>
  </fieldset><fieldset><legend>Optional choice</legend><label><input name="optional" type="radio">A</label><label><input name="optional" type="radio">B</label></fieldset>`, {scripts:false});
  const fields=extractFields(document);
  assert.equal(fields[0].required,true);
  assert.equal(fields[1].required,false);
  const [entry]=planFill(fields,{experience:[{company:'Another company'}]});
  assert.equal(entry.profileKey,'answers.previouslyEmployedHere');
  assert.equal(entry.field.options[entry.optionIndex],'No');
});

test('group aria-required and input aria-required count even without a star', () => {
  loadHtml(`<fieldset><legend>Question one</legend><div aria-required="true"><label><input type="radio" name="one">A</label></div></fieldset>
    <fieldset><legend>Question two</legend><label><input type="radio" name="two" aria-required="true">A</label></fieldset>`, {scripts:false});
  assert.deepEqual(extractFields(document).map(f=>f.required),[true,true]);
});
