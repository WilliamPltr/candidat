import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {extractFields} from '../src/content/extract.js';
import {planFill} from '../src/content/match.js';

test('a long legal legend does not answer a visa question from incidental policy keywords', () => {
  const notice='<p>Privacy Notice. We process your phone, family name, disability, F-1 visa status and government official records. '+ 'Legal notice. '.repeat(120)+'</p>';
  loadHtml(`<fieldset><legend>${notice}<p>Would you like us to keep your data for future opportunities?</p></legend><button type="button" aria-haspopup="listbox" aria-label="Select One">Select One</button></fieldset>`,{scripts:false});
  const [field]=extractFields(document);
  assert.equal(field.label,'Would you like us to keep your data for future opportunities?');
  assert.equal(planFill([field],{answers:{holdsUsStudentVisa:false,acceptConsents:true}})[0].profileKey,null);
  assert.equal(planFill([{...field,label:'Privacy notice F-1 visa status. '.repeat(80)}],{answers:{holdsUsStudentVisa:false}})[0].profileKey,null);
});
