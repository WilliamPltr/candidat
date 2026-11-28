import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { collect, answerOf } from '../src/content/learn.js';

const company = { name: 'Lazard', variants: ['lazard'] };

test('answers typed by hand are learned; the profile fields only as corrections; nothing untouched', () => {
  loadHtml(`<form>
    <label for="fn">First name</label><input id="fn" value="Jean">
    <label for="c">City</label><input id="c" value="Paris">
    <label for="o">Which office location is your top choice?</label><select id="o"><option></option><option>London</option><option>Paris</option></select>
    <label for="w">Why do you want to join Lazard?</label><textarea id="w"></textarea>
    <label for="pw">Password</label><input id="pw" type="text">
    <fieldset><legend>Which sports do you practise?</legend>
      <input type="checkbox" name="t" id="t1"><label for="t1">Rowing</label><input type="checkbox" name="t" id="t2"><label for="t2">Tennis</label></fieldset>
  </form>`, { scripts: false });
  const before = new Map(extractFields(document).map((f) => [f.fieldId, answerOf(f)]));
  const planned = new Map([['c', { source: 'rule', written: true }]]);
  document.getElementById('c').value = 'Lyon';          // correction of a profile field the extension wrote
  document.getElementById('o').value = 'Paris';         // question outside the profile
  document.getElementById('w').value = 'Lazard is the best place to learn M&A.';
  document.getElementById('pw').value = 'secret';
  document.getElementById('t1').checked = true;
  const records = collect({ fields: extractFields(document), before, planned, company, host: 'lazard.wd3.myworkdayjobs.com' });
  const by = Object.fromEntries(records.map((r) => [r.q, r]));
  assert.deepEqual(Object.keys(by).sort(), ['city', 'which office location is your top choice', 'which sports do you practise', 'why do you want to join {company}']);
  assert.equal(by.city.override, true);
  assert.equal(by.city.host, 'lazard.wd3.myworkdayjobs.com');
  assert.equal(by['which office location is your top choice'].value, 'Paris');
  assert.equal(by['why do you want to join {company}'].value, '{company} is the best place to learn M&A.');
  assert.deepEqual(by['which sports do you practise'].value, ['Rowing']);
  assert.equal(records.some((r) => r.q === 'first name'), false);
});

test('"Retenir cette page" keeps every answered question outside the profile', () => {
  loadHtml(`<form><label for="fn">First name</label><input id="fn" value="Jean">
    <label for="o">Preferred office</label><input id="o" value="Geneva"></form>`, { scripts: false });
  const records = collect({ fields: extractFields(document), company: null, host: 'x', all: true });
  assert.deepEqual(records.map((r) => [r.q, r.value]), [['preferred office', 'Geneva']]);
});
