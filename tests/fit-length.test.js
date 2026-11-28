import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';

const profile = { identity: { phone: '+33 6 12 34 56 78', phoneCountryCode: '+33' }, address: { postalCode: '94043-1351' } };

test('a phone or postcode longer than its box is rewritten to fit, not cut by the browser', () => {
  loadHtml(`<form><label for="p">Phone number</label><input id="p" maxlength="10">
    <label for="z">Postal code</label><input id="z" maxlength="5">
    <label for="q">Mobile phone</label><input id="q" maxlength="30"></form>`, { scripts: false });
  const plan = planFill(extractFields(document), profile);
  assert.deepEqual(plan.map((e) => e.value), ['0612345678', '94043', '+33 6 12 34 56 78']);
});

test('data-qa names a field whose label says nothing', () => {
  loadHtml(`<form><input data-qa="email-input" type="text"></form>`, { scripts: false });
  const [entry] = planFill(extractFields(document), { identity: { email: 'a@b.c' } });
  assert.equal(entry.profileKey, 'identity.email');
});
