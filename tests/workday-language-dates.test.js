import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';
import { addMissingBlocks } from '../src/content/items.js';

test('segmented year spinbuttons remain real fields, with composed dates and independent entries', () => {
  loadHtml(`<h2>Education</h2><fieldset><legend>From</legend><input id="start" role="spinbutton" aria-label="Year"></fieldset>
    <fieldset><legend>To (Actual or Expected)</legend><input id="end" role="spinbutton" aria-label="Year"></fieldset>`, {scripts:false});
  for(const el of document.querySelectorAll('input')) el.getClientRects=()=>[{width:0.09,height:0.22}];
  const fields=extractFields(document);
  assert.equal(fields.length,2);
  const [start,end]=planFill(fields,{education:[{startDate:'2023-09',endDate:'2027-06'}]});
  assert.equal(start.profileKey,'education[0].startDate');assert.equal(start.value,'2023');
  assert.equal(end.profileKey,'education[0].endDate');assert.equal(end.value,'2027');
});

test('repeatable language listboxes get three blocks, each with its own language and overall level', async () => {
  loadHtml(`<h1>Experience</h1><section id="langs"><h2>Languages</h2><div id="blocks"></div><button type="button" id="add">Add Another</button></section>
    <script>let n=0;function add(){n++;const b=document.createElement('div');b.innerHTML='<h5>Languages '+n+'</h5><label for="l'+n+'">Language*</label><button id="l'+n+'" type="button" aria-haspopup="listbox">Select One</button><label for="p'+n+'">Overall*</label><button id="p'+n+'" type="button" aria-haspopup="listbox">Select One</button>';document.getElementById('blocks').append(b)};add();document.getElementById('add').onclick=add;</script>`);
  const profile={languages:[{language:'French',cefr:'C2'},{language:'English',cefr:'C1'},{language:'Spanish',cefr:'B2'}]};
  assert.equal(await addMissingBlocks(profile),2);
  assert.equal(await addMissingBlocks(profile),0);
  const plan=planFill(extractFields(document),profile);
  assert.deepEqual(plan.filter(e=>e.field.label==='Language').map(e=>e.profileKey),['languages[0].language','languages[1].language','languages[2].language']);
  assert.deepEqual(plan.filter(e=>e.field.label==='Overall').map(e=>e.profileKey),['languages[0].level','languages[1].level','languages[2].level']);
  assert.equal(planFill([{fieldId:'overall',label:'Overall',kind:'listbox',section:'Education'}],profile)[0].profileKey,null);
  assert.equal(planFill([{fieldId:'comp',label:'Comprehension',kind:'listbox',section:'Languages 2'}],profile)[0].profileKey,'languages[1].level');
  assert.equal(planFill([{fieldId:'comp',label:'Comprehension',kind:'listbox',section:'Education'}],profile)[0].profileKey,null);
});

test('gender and study country use the same mapping in native selects and button lists', () => {
  for(const kind of ['select','listbox']){
    const field=(label,options)=>({fieldId:label,label,kind,options,currentValue:null});
    const [gender,country]=planFill([field('Gender',['Female','Male']),field('Location of Study',['France','Spain'])],{identity:{gender:'Male'},education:[{country:'France'}]});
    assert.equal(gender.profileKey,'identity.gender');assert.equal(country.profileKey,'education[0].country');
    if(kind==='select')assert.equal(gender.field.options[gender.optionIndex],'Male');
    else assert.ok(gender.choice.candidates.includes('Male'));
  }
});

test('a language section whose Add button appears late is completed in the same fill',async()=>{
  loadHtml(`<h1>My Experience</h1><section id="langs"><h2>Languages</h2><div id="blocks"></div></section>
    <script>setTimeout(()=>{const b=document.createElement('button');b.type='button';b.textContent='Add Another';let n=0;b.onclick=()=>{n++;const row=document.createElement('div');row.innerHTML='<h5>Languages '+n+'</h5><label for="l'+n+'">Language</label><input id="l'+n+'">';document.getElementById('blocks').append(row)};document.getElementById('langs').append(b)},100)</script>`);
  const {fillPage,guardDone}=await import('../src/content/index.js');
  const report=await fillPage({profile:{languages:[{language:'French'},{language:'English'},{language:'Spanish'}]}});
  await guardDone();
  assert.equal(report.blocksAdded,3);
  assert.deepEqual([...document.querySelectorAll('input')].map(e=>e.value),['French','English','Spanish']);
});

test('a selected Workday question keeps its legend and required status when the aria-label becomes Yes Required',()=>{
  loadHtml('<fieldset data-automation-id="formField-question"><legend>Do you have the legal right to work in France?*</legend><button type="button" id="q" aria-label="Yes Required" aria-haspopup="listbox">Yes</button></fieldset>',{scripts:false});
  const [f]=extractFields(document);assert.equal(f.label,'Do you have the legal right to work in France?');assert.equal(f.required,true);assert.equal(f.currentValue,'Yes');
  assert.equal(planFill([f],{answers:{workAuthorizationEU:true}})[0].profileKey,'answers.workAuthorization');
});
