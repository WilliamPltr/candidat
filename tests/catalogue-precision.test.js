import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { chooseOption, planFill } from '../src/content/match.js';
import { applyEntry } from '../src/content/fill.js';
import { fillCombobox } from '../src/content/drivers/combobox.js';
import { fillSelect2Search } from '../src/content/drivers/select2.js';

const choice = { key: 'education[0].field', candidates: ['Finance'], ordered: true };

test('subject catalogues reject additional specializations but accept subject codes', () => {
  assert.equal(chooseOption(['Analytical Finance', 'Construction Finance Management'], choice), -1);
  assert.equal(chooseOption(['Analytical Finance', '52.0801 - Finance'], choice), 1);
  assert.equal(chooseOption(['Computer Science and Engineering'], { ...choice, candidates: ['Computer Science'] }), -1);
});

test('a broader subject from a catalogue is filled but remains for review on subsequent passes', async () => {
  loadHtml('<h2>Education</h2><label for="f">Field of Study</label><select id="f"><option value="">Select</option><option>Economics</option></select>');
  const profile = { education: [{ field: 'Finance' }] };
  const [entry] = planFill(extractFields(document), profile);
  assert.equal(await applyEntry(entry), true);
  assert.equal(entry.status, 'review');
  assert.equal(entry.note, 'field-of-study-equivalence');
  const [again] = planFill(extractFields(document), profile);
  assert.equal(again.status, 'review');
  assert.equal(await applyEntry(again), false);
  assert.equal(document.getElementById('f').value, 'Economics');
});

test('an existing extra specialization is retained without being confirmed or silently replaced', async () => {
  loadHtml('<h2>Education</h2><label for="f">Major</label><select id="f"><option selected>Analytical Finance</option><option>Finance</option></select>');
  const [entry] = planFill(extractFields(document), { education: [{ field: 'Finance' }] });
  assert.equal(entry.status, 'review');
  assert.equal(entry.note, 'field-of-study-equivalence');
  assert.equal(await applyEntry(entry), false);
  assert.equal(document.getElementById('f').value, 'Analytical Finance');
});

test('a combobox search cannot bypass subject restrictions when its suggestions load later', async () => {
  loadHtml('<label for="f">Major</label><input id="f" role="combobox" aria-controls="suggestions"><div id="suggestions" role="listbox"></div>');
  const input = document.getElementById('f');
  let clicks = 0;
  input.oninput = () => {
    const list = document.getElementById('suggestions');
    list.innerHTML = '<div role="option">Analytical Finance</div>';
    list.firstChild.onclick = () => { clicks++; input.value = 'Analytical Finance'; };
  };
  assert.equal(await fillCombobox(input, ['Finance'], [], { short: false, choice }), false);
  assert.equal(clicks, 0);
});

test('Select2 remote results use the same subject restrictions', async () => {
  const win = loadHtml('<select id="f"><option value="">Select</option></select>');
  win.wrappedJSObject = win;
  win.jQuery = () => ({ data: () => ({ options: { options: { ajax: {} } }, dataAdapter: {
    query: (_params, done) => done({ results: [{ id: 'specialized', text: 'Analytical Finance' }] }),
  } }) });
  assert.equal(await fillSelect2Search(document.getElementById('f'), [['Finance']], { choice }), 0);
  assert.equal(document.getElementById('f').value, '');
});

test('component and ARIA headings name shadow uploads without confusing an optional parser with Resume', () => {
  loadHtml('<div><div role="heading" aria-level="2">Easy Apply</div><test-parser></test-parser></div><div><test-title data-test="section-title">Resume</test-title><test-upload></test-upload></div>');
  for (const tag of ['test-parser', 'test-upload']) {
    const root = document.querySelector(tag).attachShadow({ mode: 'open' });
    root.innerHTML = '<label for="file">Choose a file or drop it here</label><input id="file" type="file">';
  }
  const fields = extractFields(document);
  assert.deepEqual(fields.map(f => f.section), ['Easy Apply', 'Resume']);
  const plan = planFill(fields, {}, { documents: { cv: { name: 'CV_TEST.pdf', data: 'dGVzdA==' } } });
  assert.equal(plan[0].profileKey, null);
  assert.equal(plan[1].profileKey, 'documents.cv');
});

test('date-part normalization does not erase the graduation question needed for matching', () => {
  for (const label of ['What is your anticipated graduation year?', 'What is your graduation year?']) {
    const [entry] = planFill([{ fieldId: 'year', label, kind: 'combobox', currentValue: null }], { education: [{ expectedGraduation: '2027-06' }] });
    assert.equal(entry.profileKey, 'education[0].expectedGraduation');
    assert.deepEqual(entry.search, [['2027']]);
  }
});

test('React Enter never accepts an unrelated highlighted institution during a failed search', async () => {
  loadHtml('<label for="school">School</label><div class="select__value-container"><input id="school" role="combobox" aria-controls="schools"></div><div id="schools" role="listbox"></div>');
  const input = document.getElementById('school');
  let enters = 0;
  input.oninput = () => { document.getElementById('schools').innerHTML = '<div role="option">Christian Brothers University</div>'; };
  input.onkeydown = event => {
    if (event.key === 'Enter') {
      enters++;
      const selected = document.createElement('div');
      selected.className = 'select__single-value';selected.textContent = 'Christian Brothers University';
      input.parentElement.append(selected);input.value = '';
    }
  };
  const schoolChoice = { key: 'education[0].school', candidates: ['Other'], ordered: true };
  assert.equal(await fillCombobox(input, ['Other'], [], { short: false, choice: schoolChoice }), false);
  assert.equal(enters, 0);
  assert.equal(document.querySelector('.select__single-value'), null);
});

test('a transcript or identity document never receives the CV from a nearby Resume heading', () => {
  for (const label of ['Please upload a copy of your transcript', 'Passport', 'Relevé de notes', 'Resume and portfolio']) {
    const [entry] = planFill([{ fieldId: 'attachment', label, section: 'Resume', kind: 'file', required: true }], {}, { documents: { cv: { name: 'CV_TEST.pdf', data: 'dGVzdA==' } } });
    assert.equal(entry.profileKey, null);
    assert.equal(entry.document, undefined);
    assert.equal(entry.note, 'other-document-required');
  }
});
