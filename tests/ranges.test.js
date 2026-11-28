import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickOption } from '../src/content/match.js';

test('a number picks the only range that holds it', () => {
  const years = ['Less than 1 year', '1-3 years', '3 to 5 years', '5+ years'];
  assert.equal(years[pickOption(years, ['2'], false)], '1-3 years');
  assert.equal(years[pickOption(years, ['0'], false)], 'Less than 1 year');
  assert.equal(years[pickOption(years, ['7'], false)], '5+ years');
  const months = ['Moins de 3 mois', '3 à 5 mois', '6 mois ou plus'];
  assert.equal(months[pickOption(months, ['6 mois'], false)], '6 mois ou plus');
  assert.equal(pickOption(['1-3 years', '3-5 years'], ['3'], false), -1, 'on a boundary held by two ranges: no guess');
});
