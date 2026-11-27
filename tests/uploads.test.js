import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';

test('uploads inherit a single-file group name and requirement, without borrowing another document', () => {
  loadHtml(`<h1>Application</h1><form>
    <div role="group" aria-labelledby="resume-label" aria-required="true">
      <div id="resume-label">Resume/CV *</div><div><div><div><div>
        <label for="upload-a">Attach</label><input id="upload-a" type="file">
      </div></div></div></div></div>
    <div role="group" aria-labelledby="letter-label"><div id="letter-label">Cover Letter</div>
      <label for="upload-b">Attach</label><input id="upload-b" type="file"></div>
    <fieldset><legend>Transcript *</legend><label for="upload-c">Choose file</label><input id="upload-c" type="file"></fieldset>
    <div role="group" aria-labelledby="ambiguous"><div id="ambiguous">Resume</div>
      <label for="upload-d">Attach</label><input id="upload-d" type="file">
      <label for="upload-e">Attach</label><input id="upload-e" type="file"></div>
  </form>`, {scripts:false});
  const fields = extractFields(document);
  assert.deepEqual(fields.slice(0,3).map(f=>[f.label,f.required]), [['Resume/CV',true],['Cover Letter',false],['Transcript',true]]);
  const plan = planFill(fields, {}, {documents:{cv:{name:'TEST.pdf'}}});
  assert.equal(plan[0].document, 'cv');
  assert.equal(plan[0].status, 'filled');
  assert.equal(plan[1].profileKey, 'documents.coverLetter');
  assert.equal(plan[1].note, 'missing-in-profile');
  assert.equal(plan[2].profileKey, null);
  for (const entry of plan.slice(3)) assert.equal(entry.profileKey, null, 'ambiguous group is left alone');
});

test('processed upload needs a receipt and filename, survives cleared FileList and is not uploaded twice',async()=>{
  const {uploadedFileName}=await import('../src/content/upload-state.js');
  loadHtml('<div data-controller="forms--inputs--upload"><label for="cv">Upload CV *</label><input id="cv" type="file"><span data-forms--inputs--upload-preview-target="name">CV_TEST.pdf</span><input type="hidden" data-forms--inputs--upload-preview-target="urlInput"><input type="hidden" data-forms--inputs--upload-preview-target="deleteInput" value="false"></div>',{scripts:false});
  const input=document.getElementById('cv'),receipt=document.querySelector('[data-forms--inputs--upload-preview-target=urlInput]');
  assert.equal(uploadedFileName(input),null,'a filename does not prove upload');
  receipt.value='pending';assert.equal(uploadedFileName(input),null);
  receipt.value='https://uploads.example.test/TEST.pdf';
  assert.equal(input.files.length,0);assert.equal(uploadedFileName(input),'CV_TEST.pdf');
  const [entry]=planFill(extractFields(document),{}, {documents:{cv:{name:'CV_TEST.pdf'}}});assert.equal(entry.status,'skip');
  document.querySelector('[data-forms--inputs--upload-preview-target=deleteInput]').value='true';assert.equal(uploadedFileName(input),null);
});

test('file verification can wait for a new matching server receipt after FileList clears',async()=>{
  const {fileDriver}=await import('../src/content/drivers/file.js');
  loadHtml('<div data-controller="forms--inputs--upload"><input id="cv" type="file"><span data-forms--inputs--upload-preview-target="name"></span><input type="hidden" data-forms--inputs--upload-preview-target="urlInput"></div>',{scripts:false});
  const input=document.getElementById('cv');
  setTimeout(()=>{document.querySelector('[data-forms--inputs--upload-preview-target=urlInput]').value='https://uploads.example.test/TEST.pdf';document.querySelector('[data-forms--inputs--upload-preview-target=name]').textContent='CV_TEST.pdf';},20);
  assert.equal(await fileDriver.verify({field:{element:input}},{previous:'',name:'CV_TEST.pdf'}),true);
});
