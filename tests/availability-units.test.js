import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFill} from '../src/content/match.js';
const field=(label,kind='text',options=[])=>({fieldId:label,label,kind,options,currentValue:null,required:true});

test('weekly hours and duration in months never receive a calendar date',()=>{
  const hours=field('How many hours per week would you be available through the internship?');
  const months=field('How many months are you able to commit to 3, 6, or 9?','select',['3','6','9']);
  const p={answers:{availabilityStart:'2027-01',internshipDurationMonths:6}};
  const [missing,duration]=planFill([hours,months],p);
  assert.equal(missing.profileKey,'answers.weeklyHours');assert.equal(missing.status,'unknown');assert.equal(missing.value,null);
  assert.equal(duration.field.options[duration.optionIndex],'6');
  assert.equal(planFill([hours],{answers:{...p.answers,weeklyHours:40}})[0].value,'40');
});

test('financial ability to relocate is distinct from willingness to move',()=>{
  const f=field('Are you able to work on-site without relocation support?','select',['Yes','No']);
  const [entry]=planFill([f],{answers:{willingToRelocate:true}});
  assert.equal(entry.profileKey,'answers.selfFundRelocation');assert.equal(entry.status,'unknown');
  const [explicit]=planFill([f],{answers:{willingToRelocate:true,selfFundRelocation:false}});
  assert.equal(explicit.field.options[explicit.optionIndex],'No');
});
