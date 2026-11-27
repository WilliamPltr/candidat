import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFill} from '../src/content/match.js';
const field=(label,kind='select',options=['Yes','No'])=>({fieldId:label,label,kind,options,currentValue:null,required:true});

test('a second surname never receives the primary family name',()=>{
  for(const label of ['2nd Last Name','Second surname','Last name at birth','Former family name']){
    const [e]=planFill([field(label,'text')],{identity:{lastName:'CandidatTest'}});
    assert.equal(e.profileKey,null,label);assert.equal(e.value,null,label);
  }
});

test('government employment and conflicts require their own explicit answers',()=>{
  const government=field('Are you a current, former or retired U.S. or foreign Government (military or civilian) employee?');
  const conflict=field('Are you aware of any conflicts of interest with our Company?');
  const p={diversity:{militaryService:false},answers:{governmentOfficial:false}};
  const [g,c]=planFill([government,conflict],p);
  assert.equal(g.profileKey,'answers.governmentEmployment');assert.equal(g.status,'unknown');
  assert.equal(c.profileKey,'answers.conflictsOfInterest');assert.equal(c.status,'unknown');
});

test('SMS consent is not inherited from accepting a privacy notice',()=>{
  const f=field('Please choose if you would like to receive text messages during recruiting.','select',['I agree','I do not agree']);
  assert.equal(planFill([f],{answers:{acceptConsents:true}})[0].status,'unknown');
  const [e]=planFill([f],{answers:{consentSms:false}});
  assert.equal(e.field.options[e.optionIndex],'I do not agree');
});

test('degree completion is No while the degree is in progress',()=>{
  const [e]=planFill([field('Has this degree been completed?')],{education:[{inProgress:true}]});
  assert.equal(e.field.options[e.optionIndex],'No');
});

test('numbered declarations keep their boolean meaning and require explicit profile answers',()=>{
  const questions=[field('3. Are you currently subject to a Non-Competition or other Agreement with a current or former employer?'),field('2. Are you at least 18 years of age or older?'),field('4. Do you have a high school diploma or equivalent (such as a GED)?'),field('1. Are you a US Citizen, Legal Permanent Resident, Asylee, Refugee, or otherwise authorized to work in the US permanently?')];
  const empty=planFill(questions,{education:[{school:'Test',field:'Finance'}]});
  assert.deepEqual(empty.map(e=>e.profileKey),['answers.nonCompeteAgreement','answers.over18','answers.hasHighSchoolDiploma','answers.workAuthorizationUS']);
  assert.ok(empty.every(e=>e.status==='unknown'));
  const plan=planFill(questions,{answers:{nonCompeteAgreement:false,over18:true,hasHighSchoolDiploma:true,workAuthorizationUS:false}});
  assert.deepEqual(plan.map(e=>e.field.options[e.optionIndex]),['No','Yes','Yes','No']);
});

test('a screening declaration mentioning academic qualifications and employers is not an education or employer field',()=>{
  for(const label of ['If your application is successful we undertake people screening, including academic qualifications, employment dates and employer references — are you happy to continue with your application?', 'As part of the application process your identification documents will be retained subject to applicable law. Are you happy to continue with your application?']){
    const [e]=planFill([{...field(label,'listbox'),section:'Workday Application Questions'}],{education:[{field:'Finance',degree:'BSc'}],experience:[{company:'Example'}]});
    assert.equal(e.profileKey,null);assert.equal(e.status,'unknown');
  }
});
