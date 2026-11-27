import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFill} from '../src/content/match.js';

test('Department inside Address is the French department, never countryRegion identifier fallback',()=>{
  const f={fieldId:'address--countryRegion',htmlId:'address--countryRegion',name:'countryRegion',label:'Department',section:'Address',kind:'listbox',currentValue:null};
  const profile={address:{country:'France',region:'Île-de-France',department:'Paris'}};
  const [entry]=planFill([f],profile);assert.equal(entry.profileKey,'address.department');assert.deepEqual(entry.choice.candidates,['Paris']);
  assert.equal(planFill([{...f,section:'Position Preference'}],profile)[0].profileKey,null);
});

test('country/region phone code respects the profile phone code independently of residence',()=>{
  const f={fieldId:'cc',label:'Country/Region Code:',kind:'select',options:['France (+33)','Switzerland (+41)'],currentValue:null};
  const [entry]=planFill([f],{identity:{phoneCountryCode:'+41'},address:{country:'France'}});
  assert.equal(entry.profileKey,'identity.phoneCountryCode');assert.equal(entry.field.options[entry.optionIndex],'Switzerland (+41)');
});
