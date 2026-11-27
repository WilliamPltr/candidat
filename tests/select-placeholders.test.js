import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {extractFields} from '../src/content/extract.js';
import {planFill} from '../src/content/match.js';

test('a sentinel Select One option is empty even when its value is -1, while valid zero is preserved',()=>{
  loadHtml('<label for="a" title="This field is mandatory">Sources<img class="requiredimg"></label><select id="a"><option value="-1">Select One...</option><option value="0">None</option><option value="4">Career Section</option></select>',{scripts:false});
  const [field]=extractFields(document);
  assert.equal(field.currentValue,null);assert.equal(field.required,true);
  assert.deepEqual(field.options,['None','Career Section']);
  const [entry]=planFill([field],{});assert.equal(entry.status,'unknown');
  document.getElementById('a').value='0';assert.equal(extractFields(document)[0].currentValue,'None');
});

test('Not Specified is an unanswered mandatory declaration, not an existing answer',()=>{
  loadHtml('<label for="v" title="This field is mandatory">Protected Veteran<img class="requiredimg"></label><select id="v"><option value="id-1">Not Specified</option><option value="id-2">I am not a Protected Veteran</option></select>',{scripts:false});
  const [field]=extractFields(document);
  assert.equal(field.required,true);assert.equal(field.currentValue,null);
  const [entry]=planFill([field],{diversity:{militaryService:false}});
  assert.equal(entry.status,'filled');assert.equal(field.options[entry.optionIndex],'I am not a Protected Veteran');
});
