import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {extractFields} from '../src/content/extract.js';
import {comboboxDriver,comboboxMultiDriver} from '../src/content/drivers/combobox.js';
import {nativeSelectDriver} from '../src/content/drivers/native-select.js';
import {applyEntry} from '../src/content/fill.js';
import {planFill} from '../src/content/match.js';

test('a closed suggestion list without any retained value cannot confirm a combobox',async()=>{
  loadHtml('<label for="school">School</label><input id="school" role="combobox" aria-controls="list"><div id="list" role="listbox"></div>',{scripts:false});
  const field=extractFields(document)[0];
  assert.equal(await comboboxDriver.verify({field},'Example School'),false);
  field.element.remove();
  assert.equal(await comboboxDriver.verify({field},'Example School'),false);
});

test('selected react-select input remains extracted when its search input becomes transparent',async()=>{
  loadHtml('<label for="school">School</label><div><div class="select__single-value">Example School</div><div><input id="school" role="combobox" aria-expanded="false" style="opacity:0" aria-required="true"></div></div>',{scripts:false});
  const [field]=extractFields(document);
  assert.ok(field);assert.equal(field.currentValue,'Example School');assert.equal(field.required,true);
  assert.equal(await comboboxDriver.verify({field},'Example School'),true);
  assert.equal(await comboboxDriver.verify({field},'Wrong School'),false);
});

test('a partially completed multi-choice prompt is left for review',async()=>{
  loadHtml('<div data-automation-id="multiSelectContainer"><input id="s" role="combobox"><span data-automation-id="selectedItem">Python</span></div>',{scripts:false});
  const field=extractFields(document)[0];
  assert.equal(await comboboxMultiDriver.verify({field,search:[['Python'],['SQL']]},1),false);
});

test('an Other school fallback is retained but marked for review',async()=>{
  loadHtml('<label for="school">School</label><select id="school"><option value="">Select</option><option>Other</option></select>',{scripts:false});
  const [entry]=planFill(extractFields(document),{education:[{school:'Unlisted School'}]});
  assert.equal(await applyEntry(entry),true);
  assert.equal(entry.status,'review');assert.equal(entry.note,'school-not-listed');
});

test('Enter selecting a stale highlighted result cannot count as the requested field of study',async()=>{
  loadHtml(`<label for="f">Field of Study</label><div data-automation-id="multiSelectContainer"><input id="f" role="combobox"></div>
    <script>const f=document.getElementById('f');f.onkeydown=e=>{if(e.key==='Enter'){const pill=document.createElement('span');pill.dataset.automationId='selectedItem';pill.innerHTML='<span data-automation-id="DELETE_charm"></span>Agricultural Technology Management';pill.firstChild.onclick=()=>pill.remove();f.parentElement.append(pill);f.value='';}}</script>`);
  const {fillCombobox}=await import('../src/content/drivers/combobox.js');
  assert.equal(await fillCombobox(document.getElementById('f'),['Data Science'],[],{short:false}),false);
  assert.equal(document.querySelectorAll('[data-automation-id=selectedItem]').length,0,'only the erroneous new pill is removed');
});

test('a BSc preference recognizes the dotted B.S. spelling without changing degree type',()=>{
  const [entry]=planFill([{fieldId:'d',label:'Degree',kind:'select',currentValue:null,options:['B.A.','B.S.','M.S.']}],{education:[{degree:['BEng Hons','BEng','BSc Hons','BSc']}]});
  assert.equal(entry.field.options[entry.optionIndex],'B.S.');
});

test('an existing Other - Not Listed school stays for review on subsequent fills',async()=>{
  loadHtml('<label for="s">School</label><div data-automation-id="multiSelectContainer"><input id="s" role="combobox"><span data-automation-id="selectedItem">Other - Not Listed</span></div>',{scripts:false});
  const [entry]=planFill(extractFields(document),{education:[{school:'Fictional school'}]});
  assert.equal(entry.status,'review');assert.equal(entry.note,'school-not-listed');assert.equal(await applyEntry(entry),false);
  assert.equal(document.querySelector('[data-automation-id=selectedItem]').textContent,'Other - Not Listed');
});
