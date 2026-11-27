import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {extractFields} from '../src/content/extract.js';
import {planFill} from '../src/content/match.js';
import {applyEntry} from '../src/content/fill.js';

test('a catalogue text without its hidden identifier is left for selection, never written as ordinary text',async()=>{
  loadHtml('<label for="school">School or University</label><input id="school" class="sugInput-input" value="Unconfirmed typed text"><input type="hidden" id="school-hidden">',{scripts:false});
  const [field]=extractFields(document);assert.equal(field.currentValue,null);
  const [entry]=planFill([field],{education:[{school:'Example School'}]});
  assert.equal(entry.status,'review');assert.equal(entry.note,'catalog-selection-required');
  assert.equal(await applyEntry(entry),false);assert.equal(document.getElementById('school').value,'Unconfirmed typed text');
  document.getElementById('school-hidden').value='known-catalogue-id';
  assert.equal(planFill(extractFields(document),{education:[{school:'Example School'}]})[0].status,'skip');
});

test('Degree Program is a subject catalogue and secondary career-site source remains safe',()=>{
  const fields=[{fieldId:'program',label:'Degree Program (if applicable)',kind:'text',currentValue:null},
    {fieldId:'source',label:'Our Company Web / Career Site',kind:'select',options:['Career Section','Intranet','Employee Referral'],currentValue:null}];
  const [program,source]=planFill(fields,{education:[{degree:'BSc',field:'Finance'}],answers:{howDidYouHear:'Company website'}});
  assert.equal(program.profileKey,'education[0].field');assert.equal(program.value,'Finance');
  assert.equal(source.field.options[source.optionIndex],'Career Section');
});
