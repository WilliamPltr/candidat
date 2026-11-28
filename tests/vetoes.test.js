import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { ruleKeyFor } from '../src/content/match.js';

const keysOf = (labels) => {
  loadHtml(`<form>${labels.map((l, i) => `<label for="i${i}">${l}</label><input id="i${i}">`).join('')}</form>`, { scripts: false });
  return Object.fromEntries(extractFields(document).map((f) => [f.label, ruleKeyFor(f)]));
};

test('contact details of someone else, the company or another topic never get the candidate\'s', () => {
  const keys = keysOf(["Your manager's email", "Adresse e-mail de votre référent", "Téléphone de votre maître de stage", "Emergency contact phone",
    "Email marketing experience", "Phone interview availability", "City of birth", "Country of birth", "Ville du siège de l'entreprise",
    "What website inspires you the most?", "Website of your previous employer", "Name of your university society"]);
  for (const [label, key] of Object.entries(keys)) assert.equal(key, null, label);
});

test('the candidate\'s own fields are still recognised', () => {
  const keys = keysOf(["Email", "Adresse e-mail", "Mobile phone", "City", "Country of residence", "LinkedIn profile URL", "Website", "University", "Date of birth",
    "How did you hear about us? (e.g. LinkedIn, GitHub)"]);
  assert.deepEqual(Object.values(keys), ['identity.email', 'identity.email', 'identity.phone', 'address.city', 'address.country', 'links.linkedin', 'links.website',
    'education[0].school', 'identity.dateOfBirth', 'answers.howDidYouHear']);
});
