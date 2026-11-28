import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { detectCompany, templateQuestion, templateAnswer, renderAnswer, coreName } from '../src/content/company.js';
import { normalizeText } from '../src/shared/normalize.js';

const page = (head, body = '') => { loadHtml(`<html><head>${head}</head><body>${body}</body></html>`, { scripts: false }); return document; };

test('the job posting data names the employer before anything else', () => {
  const doc = page(`<title>Careers</title><script type="application/ld+json">{"@type":"JobPosting","hiringOrganization":{"@type":"Organization","name":"BNP Paribas"}}</script>`);
  assert.equal(detectCompany(doc, 'https://group.bnpparibas/emploi/offre/123').name, 'BNP Paribas');
});

test('ATS tenants and slugs name the employer, never the ATS', () => {
  const blank = page('<title>Apply</title>');
  assert.equal(detectCompany(blank, 'https://rothschildandco.wd3.myworkdayjobs.com/en-US/careers/job/1').name, 'rothschildandco');
  assert.equal(detectCompany(blank, 'https://job-boards.greenhouse.io/qube-rt/jobs/42').name, 'qube rt');
  assert.equal(detectCompany(blank, 'https://jobs.lever.co/mistral/abc').name, 'mistral');
  assert.equal(detectCompany(blank, 'https://career5.successfactors.eu/career?company=lazardP&career_job_req_id=1').name, 'lazard');
  assert.equal(detectCompany(blank, 'https://fa-abcd-saasfaprod1.fa.ocs.oraclecloud.com/hcmUI/CandidateExperience'), null);
});

test('a career site, its title and logo agree on one display name', () => {
  const doc = page(`<title>Summer Analyst - Société Générale</title><meta property="og:site_name" content="Société Générale">`, `<header><img alt="Société Générale logo"></header>`);
  const company = detectCompany(doc, 'https://careers.societegenerale.com/offres/1');
  assert.equal(company.name, 'Société Générale');
  assert.ok(company.variants.includes('societe generale'));
});

test('questions and answers keep the company as a placeholder, and get the next one back', () => {
  const acme = { name: 'Acme Capital Group', variants: ['acme capital group', 'acme capital', 'acme'] };
  assert.equal(templateQuestion(normalizeText('Why do you want to join Acme Capital?'), acme), 'why do you want to join {company}');
  assert.equal(templateQuestion(normalizeText('Have you worked for this company before?'), acme), 'have you worked for {company} before');
  const kept = templateAnswer('I admire Acme Capital Group and its culture.', acme);
  assert.equal(kept, 'I admire {company} and its culture.');
  assert.equal(renderAnswer(kept, { name: 'Lazard', variants: ['lazard'] }), 'I admire Lazard and its culture.');
  assert.equal(renderAnswer(kept, null), null, 'no company detected: a templated answer is not used');
  assert.equal(coreName('Rothschild & Co'), 'rothschild');
});

import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';

test('"Have you worked for us before?" is answered for the company of the page', () => {
  loadHtml(`<form><fieldset><legend>Have you worked for us before?</legend>
    <input type="radio" name="w" id="y" value="y"><label for="y">Yes</label>
    <input type="radio" name="w" id="n" value="n"><label for="n">No</label></fieldset></form>`, { scripts: false });
  const profile = { experience: [{ company: 'Lazard Frères Banque', current: false }] };
  const fields = extractFields(document);
  const at = (name) => planFill(fields, profile, { company: { name, variants: [normalizeText(name)] } })[0];
  assert.equal(at('Lazard').field.options[at('Lazard').optionIndex], 'Yes');
  assert.equal(at('Rothschild & Co').field.options[at('Rothschild & Co').optionIndex], 'No');
  assert.equal(planFill(fields, profile)[0].note, 'missing-in-profile', 'no company detected: nothing guessed');
});
