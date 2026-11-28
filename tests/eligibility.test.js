import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { checkEligibility, readPosting, showBadge } from '../src/content/eligibility.js';

const profile = { identity: { nationality: ['French'] }, answers: {
  workAuthorizationEU: true, workAuthorizationUK: false, workAuthorizationSwitzerland: true, workAuthorizationUS: false,
  requiresSponsorshipUK: true, requiresSponsorshipUS: true } };
const posting = (text, form = '') => { loadHtml(`<main><h1>Summer Analyst</h1><p>${text}</p></main>${form}`, { scripts: false }); return document; };

test('London, no sponsorship, the candidate needs a visa there: no', () => {
  const doc = posting('Location: London, United Kingdom. Please note we are unable to offer visa sponsorship for this role.');
  const r = checkEligibility({ profile, doc });
  assert.equal(r.region, 'UK');
  assert.equal(r.verdict, 'no');
  assert.match(r.reasons[0].text, /unable to offer visa sponsorship/);
});

test('London, must already have the right to work: no; sponsorship offered: yes; nothing said: to check', () => {
  assert.equal(checkEligibility({ profile, doc: posting('Based in London. Candidates must already have the full right to work in the UK.') }).verdict, 'no');
  assert.equal(checkEligibility({ profile, doc: posting('Based in London, UK. Skilled Worker visa sponsorship is available for this programme.') }).verdict, 'yes');
  assert.equal(checkEligibility({ profile, doc: posting('Our London team in the United Kingdom covers M&A.') }).verdict, 'maybe');
  assert.equal(checkEligibility({ profile, doc: posting('Our Paris team in France covers M&A.') }).verdict, null, 'can work there, nothing said: nothing to show');
});

test('Paris with no sponsorship: the candidate can work in the EU, so yes', () => {
  const r = checkEligibility({ profile, doc: posting('Stage basé à Paris, France. We do not sponsor work permits.') });
  assert.deepEqual([r.region, r.verdict, r.authorized], ['EU', 'yes', true]);
});

test('citizenship and clearance', () => {
  assert.equal(checkEligibility({ profile, doc: posting('New York office. You must be a U.S. citizen due to ITAR rules.') }).verdict, 'no');
  assert.equal(checkEligibility({ profile, doc: posting('Paris, France. Une habilitation secret défense sera demandée.') }).verdict, 'maybe');
});

test('the application form itself and "join us" do not count', () => {
  const doc = posting('Join us in our team of analysts. We value curiosity.', '<form><label>Will you now or in the future require visa sponsorship?</label><input></form>');
  assert.equal(readPosting(doc).length, 0);
  const r = checkEligibility({ profile, doc });
  assert.equal(r.verdict, null);
  assert.equal(showBadge(r, doc), false);
});

test('a badge goes on the page for a verdict', () => {
  const doc = posting('London, UK. We cannot sponsor visas.');
  assert.equal(showBadge(checkEligibility({ profile, doc }), doc), true);
  assert.match(document.getElementById('candidat-eligibility-host').shadowRoot.textContent, /Visa : non \(Royaume-Uni\)/);
});

test('other wordings seen in real postings', () => {
  const at = (text) => checkEligibility({ profile, doc: posting(text) }).verdict;
  assert.equal(at('New York, United States. We accept students eligible for CPT/OPT and we sponsor work visas for full-time positions.'), 'yes');
  assert.equal(at('London, UK. If you would require a visa to attend, please be aware that we won\'t be able to support this.'), 'no');
  assert.equal(at('Chicago, United States. Our internship is less than 90 days, which does not qualify for a Highly Skilled Migrant visa.'), 'no');
  assert.equal(at('London, United Kingdom. You will need to obtain the required visa and permit to work in the country yourself.'), 'maybe');
});
