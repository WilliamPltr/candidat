import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill, memoryQuestion } from '../src/content/match.js';
import { lookup, makeRecord, similarity, intentOf, learnable, mergeRecords, normalizeMemory } from '../src/shared/memory.js';
import { normalizeText } from '../src/shared/normalize.js';

const rec = (label, kind, value, extra = {}) => ({ ...makeRecord({ field: { label, kind }, question: normalizeText(label), value, host: 'a.example' }), ...extra });
const find = (records, label, kind = 'text', opts = {}) => lookup(records, { label, kind }, normalizeText(label), opts);

test('same question: exact; reworded: similar; same meaning: intent', () => {
  const records = [rec('Which office location is your top choice?', 'select', 'Paris'),
    rec('Please select your level of proficiency in Python', 'select', 'Advanced')];
  assert.equal(find(records, 'Which office location is your top choice?', 'select').how, 'exact');
  assert.equal(find(records, 'Which office location would be your top choice?', 'radio').how, 'similar');
  assert.equal(find(records, 'Preferred office', 'select').how, 'intent');
  assert.equal(find(records, 'What is your level in Python?', 'select').how, 'similar');
  assert.equal(find(records, 'How would you rate your skills in Python', 'select').how, 'intent');
  assert.equal(intentOf(normalizeText('Your level of proficiency in Python')), 'skill:python');
});

test('a swapped subject, a negation or another number is another question', () => {
  const records = [rec('Level of proficiency in Python', 'select', 'Advanced'),
    rec('Are you willing to relocate?', 'radio', 'Yes'), rec('Do you have 2 years of experience?', 'radio', 'No')];
  assert.equal(find(records, 'Level of proficiency in Java', 'select'), null);
  assert.equal(find(records, 'Are you not willing to relocate?', 'radio'), null);
  assert.equal(find(records, 'Do you have 5 years of experience?', 'radio'), null);
});

test('sensitive questions are only answered again word for word, essays only fill essays', () => {
  const records = [rec('What is your ethnicity?', 'select', 'White'), rec('Why do you want to join {company}?', 'textarea', 'Because {company} is great at what it does.')];
  assert.equal(find(records, 'What is your ethnic background?', 'select'), null);
  assert.equal(find(records, 'What is your ethnicity?', 'select').how, 'exact');
  assert.equal(find(records, 'Why do you want to join {company}?', 'text'), null);
});

test('two close answers that disagree: no guess', () => {
  const records = [rec('Which office would you prefer to work in?', 'select', 'Paris'), rec('Which office would you prefer to join?', 'select', 'London')];
  assert.equal(find(records, 'Which office would you prefer?', 'select'), null);
});

test('a correction is kept for its site only and wins over the rule there', () => {
  loadHtml(`<form><label for="c">City</label><input id="c"></form>`, { scripts: false });
  const fields = extractFields(document);
  const fix = { ...rec('City', 'text', 'Lyon'), id: 'text:a.example:city', override: true };
  const profile = { address: { city: 'Paris' } };
  assert.equal(planFill(fields, profile, { memory: { records: [fix], host: 'a.example' } })[0].value, 'Lyon');
  assert.equal(planFill(fields, profile, { memory: { records: [fix], host: 'b.example' } })[0].value, 'Paris');
});

test('the plan uses remembered answers: exact is filled, the rest to check, a missing option is not guessed', () => {
  loadHtml(`<form>
    <label for="o">Which office location is your top choice?</label><select id="o"><option></option><option>London</option><option>Paris</option></select>
    <fieldset><legend>Are you open to working in another office?</legend><input type="radio" name="r" id="ry"><label for="ry">Yes</label><input type="radio" name="r" id="rn"><label for="rn">No</label></fieldset>
    <label for="p">Python level</label><select id="p"><option></option><option>Beginner</option><option>Expert</option></select>
    <label for="w">Why do you want to join Lazard?</label><textarea id="w"></textarea>
    <label for="f">Have you ever volunteered?</label><input id="f" value="Already typed">
  </form>`, { scripts: false });
  const company = { name: 'Lazard', variants: ['lazard'] };
  const records = [rec('Which office location is your top choice?', 'select', 'Paris'),
    rec('Would you be open to working in another office?', 'radio', 'Oui'),
    rec('Your level of proficiency in Python', 'select', 'Advanced'),
    rec('Why do you want to join {company}?', 'textarea', 'I admire {company}.'),
    rec('Have you ever volunteered?', 'text', 'Yes, at the Red Cross')];
  const plan = planFill(extractFields(document), {}, { company, memory: { records, host: 'x' } });
  const [office, open, python, why, volunteer] = plan;
  assert.deepEqual([office.status, office.field.options[office.optionIndex], office.note], ['filled', 'Paris', 'memory']);
  assert.deepEqual([open.status, open.field.options[open.optionIndex], open.note], ['review', 'Yes', 'memory-similar']);
  assert.deepEqual([python.status, python.note], ['unknown', 'memory-no-option']);
  assert.deepEqual([why.status, why.value], ['review', 'I admire Lazard.']);
  assert.equal(volunteer.status, 'skip', 'a value already on the page stays');
  assert.equal(memoryQuestion({ label: 'Why do you want to join Lazard?' }, company), 'why do you want to join {company}');
});

test('what is never kept, and how records merge', () => {
  assert.equal(learnable({ kind: 'text' }, 'password', 'x'), false);
  assert.equal(learnable({ kind: 'text' }, 'please specify', 'x'), false);
  assert.equal(learnable({ kind: 'text' }, 'card number on file', '4111 1111 1111 1111'), false);
  assert.equal(learnable({ kind: 'select' }, 'which office is your top choice', 'Paris'), true);
  const memory = normalizeMemory(null);
  const r = rec('Which office is your top choice?', 'select', 'Paris');
  mergeRecords(memory, [r]);
  mergeRecords(memory, [r]);
  mergeRecords(memory, [{ id: r.id, confirm: true }]);
  assert.equal(memory.records[r.id].uses, 2);
  mergeRecords(memory, [{ ...r, value: 'London' }]);
  assert.equal(memory.records[r.id].value, 'London');
  assert.ok(similarity('which office is your top choice', 'which office would be your first choice') > 0.5);
});

import { fillPage, guardDone } from '../src/content/index.js';

test('a fill writes remembered answers and counts them', async () => {
  loadHtml(`<form><label for="o">Which office location is your top choice?</label>
    <select id="o"><option value=""></option><option value="l">London</option><option value="p">Paris</option></select>
    <label for="v">Have you ever volunteered with an association?</label><input id="v"></form>`);
  const records = [rec('Which office location is your top choice?', 'select', 'Paris'), rec('Have you ever volunteered with an association?', 'text', 'Yes, tutoring at Article 1')];
  const report = await fillPage({ profile: {}, memory: records });
  await guardDone();
  assert.equal(document.getElementById('o').value, 'p');
  assert.equal(document.getElementById('v').value, 'Yes, tutoring at Article 1');
  assert.equal(report.memory, 2);
  assert.equal(report.filled, 2);
});

test('"Champ suivant" goes through the fields left, those to complete first; a snapshot still serializes', async () => {
  loadHtml(`<form><label for="a">Which office is your top choice?</label><input id="a" required>
    <label for="b">Preferred team for this role</label><select id="b" required><option></option><option>ECM</option></select></form>`);
  const { fillPage, guardDone, nextToCheck, capturePage } = await import('../src/content/index.js');
  await fillPage({ profile: {}, memory: [] });
  await guardDone();
  const first = nextToCheck();
  const second = nextToCheck();
  assert.equal(first.left, 2);
  assert.deepEqual([first.position, second.position, nextToCheck().position], [1, 2, 1]);
  assert.ok(capturePage().html.includes('candidat-fill-report'));
});
