// Dates must remain dates even when their legend contains a degree-status word.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadHtml } from './helpers.js';
import { extractFields } from '../src/content/extract.js';
import { planFill } from '../src/content/match.js';

const profile = { education: [{ endDate: '2025-06', expectedGraduation: '2027-09', inProgress: false }] };

test('degree obtained month/year fieldset is separate from the Expected/Obtained status', () => {
  loadHtml(`<h2>Education</h2><form>
    <label for="status">Degree Expected / Obtained</label>
    <select id="status"><option value="">Select</option><option>Expected</option><option>Obtained</option></select>
    <fieldset><legend>Date Degree Obtained</legend>
      <label for="month">Month</label><select id="month" name="degree--MONTH"><option value="">mm</option><option>June</option><option>September</option></select>
      <label for="year">Year</label><select id="year" name="degree--YEAR"><option value="">yyyy</option><option>2025</option><option>2027</option></select>
    </fieldset></form>`, { scripts: false });
  const [status, month, year] = planFill(extractFields(document), profile);
  assert.equal(status.profileKey, 'education[0].degreeStatus');
  assert.equal(status.field.options[status.optionIndex], 'Obtained');
  for (const e of [month, year]) assert.equal(e.profileKey, 'education[0].endDate');
  assert.equal(month.field.options[month.optionIndex], 'June');
  assert.equal(year.field.options[year.optionIndex], '2025');
});

test('explicit degree dates in French and English keep their own source and format', () => {
  const fields = [
    ['Date Degree Obtained (Month/Year)', 'education[0].endDate', '06/2025'],
    ['Date of qualification awarded', 'education[0].endDate', '06/2025'],
    ["Date d’obtention du diplôme", 'education[0].endDate', '06/2025'],
    ['Date Degree Expected (Month/Year)', 'education[0].expectedGraduation', '09/2027'],
  ];
  for (const [label, key, value] of fields) {
    const [entry] = planFill([{ fieldId: label, label, kind: 'text', placeholder: 'MM/YYYY', required: true, currentValue: null }], profile);
    assert.equal(entry.profileKey, key, label);
    assert.equal(entry.value, value, label);
  }
});
