import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planFill} from '../src/content/match.js';
import {normalizeProfile} from '../src/shared/profile-schema.js';
import {detectJobRegion} from '../src/content/job-context.js';
import {loadHtml} from './helpers.js';

const weekdays=['Monday','Tuesday','Wednesday','Thursday','Friday'];
const profile={answers:{availabilityStart:'2027-01-04',availabilityEnd:'2027-06-30',internshipDurationMonths:6,internshipFullTime:true,internshipWeekdays:weekdays}};
const radio=label=>({fieldId:'q',label,kind:'radio',options:['Yes','No'],currentValue:null});

test('a requested starting month is a boolean question grounded in the internship window',()=>{
 for(const [month,index]of [['January',0],['December',1],['July',1]]) {
  const f=radio(`Are you available to start your internship in ${month} 2027?`);
  const [e]=planFill([f],profile);assert.equal(e.profileKey,'availability.requestedStart');assert.equal(e.optionIndex,index);assert.equal(e.status,'review');
 }
 const f=radio('Are you available to start your internship in January 2027?');
 assert.equal(planFill([f],{})[0].status,'unknown');
 const [again]=planFill([{...f,currentValue:'Yes'}],profile);assert.equal(again.status,'review');assert.equal(again.optionIndex,-1);
});

test('six months, full time, and weekdays are independent facts',()=>{
 const f=radio('Can you commit to a 6-month full-time internship? (Monday to Friday)');
 assert.equal(planFill([f],profile)[0].optionIndex,0);
 assert.equal(planFill([f],{answers:{internshipDurationMonths:6,weeklyHours:40}})[0].status,'unknown');
 assert.equal(planFill([f],{answers:{...profile.answers,internshipWeekdays:[]}})[0].status,'unknown');
 assert.equal(planFill([f],{answers:{...profile.answers,internshipDurationMonths:3}})[0].optionIndex,1);
});

test('a month-only programme period does not invent its exact boundary days',()=>{
 const f=radio('Can you commit the full internship period from January 2027 to June 2027?');
 assert.equal(planFill([f],profile)[0].status,'unknown');
 assert.equal(planFill([f],{answers:{...profile.answers,availabilityStart:'2027-02-01'}})[0].optionIndex,1);
 assert.equal(planFill([f],{answers:{...profile.answers,availabilityStart:'2027-01-01'}})[0].optionIndex,0);
 assert.equal(planFill([f],{answers:{...profile.answers,availabilityEnd:null}})[0].status,'unknown');
});

test('full-time five-day questions and duration lists need an explicit schedule',()=>{
 const f=radio('Can you commit full-time (5 days/week)?');
 assert.equal(planFill([f],profile)[0].optionIndex,0);
 assert.equal(planFill([f],{answers:{internshipFullTime:true}})[0].status,'unknown');
 const duration={fieldId:'months',kind:'select',label:'How long is your commitment period for a full-time internship? (Mondays to Fridays, entire workday)',options:['Summer (May to August), full time','6 months, full time','9-12 months, full time'],currentValue:null};
 assert.equal(planFill([duration],profile)[0].optionIndex,1);
 assert.equal(planFill([duration],{answers:{internshipDurationMonths:6}})[0].status,'unknown');
});

test('a compound onsite and university-agreement confirmation is not a school field',()=>{
 const f=radio("We're looking for interns who can be on-site for 5-6 months. Can you confirm that your university will issue a convention de stage for the full duration?");
 const [e]=planFill([f],{...profile,education:[{school:'School TEST'}]});
 assert.equal(e.profileKey,null);assert.equal(e.status,'unknown');
});

test('an availability range contains both explicit bounds rather than just a start date',()=>{
 const field={fieldId:'range',kind:'text',label:'When is your availability (eg. Jan to Jun 2027)?',currentValue:null};
 const [e]=planFill([field],profile);assert.equal(e.value,'2027-01-04 to 2027-06-30');assert.equal(e.status,'filled');
 assert.equal(planFill([field],{answers:{availabilityStart:'2027-01-04'}})[0].status,'unknown');
});

test('visa-status lists can express sponsorship need but no sponsorship does not imply citizenship',()=>{
 const f={fieldId:'visa',kind:'select',label:'Citizenship/Visa Status',options:['Citizen','Permanent Resident','Require relevant work visa','Possess relevant work visa'],currentValue:null};
 assert.equal(planFill([f],{answers:{requiresSponsorshipOther:true}},{jobRegion:'Other'})[0].optionIndex,2);
 assert.equal(planFill([f],{answers:{requiresSponsorshipOther:false}},{jobRegion:'Other'})[0].optionIndex,-1);
 const singapore={...f,kind:'radio',label:'Please indicate if you are a Singapore Citizen, Permanent Resident, or if you require a work pass to work and reside in Singapore.',options:['Singapore Citizen (SC)','Singapore Permanent Resident (PR)','Employment Pass (EP)','Personal Employment Pass (PEP)','Require VISA Sponsorship','Others']};
 assert.equal(planFill([singapore],{answers:{requiresSponsorshipOther:true}},{jobRegion:'Other'})[0].optionIndex,4);
});

test('salary matching preserves currency, period and desired-versus-current meaning',()=>{
 const f=label=>({fieldId:'salary',kind:'text',label,currentValue:null});
 const p={answers:{desiredMonthlySalarySGD:1500}};
 const [e]=planFill([f('What is your desired monthly base salary (in SGD)?')],p);assert.equal(e.value,'1500');
 for(const label of ['What is your current monthly base salary (in SGD)?','What is your desired annual salary in SGD?','What is your desired monthly salary in EUR?'])assert.equal(planFill([f(label)],p)[0].status,'unknown');
});

test('internship type and institution category are explicit facts without new defaults',()=>{
 const fields=[{fieldId:'type',kind:'select',label:'Is your internship - ?',options:['Credit Bearing','Leave of Absence','Outside of School','Others'],currentValue:null},{fieldId:'varsity',kind:'select',label:'Varsity',options:['University','Polytechnic','Others'],currentValue:null}];
 const p={answers:{internshipType:'Credit Bearing'},education:[{institutionType:'Others'}]};
 assert.deepEqual(planFill(fields,p).map(e=>e.optionIndex),[0,2]);
 const empty=normalizeProfile({});assert.notEqual(empty.answers.internshipFullTime,true);assert.notEqual(empty.answers.desiredMonthlySalarySGD,1500);
});

test('accuracy declarations mentioning LinkedIn are an agreement (ticked when consents are accepted), never a URL',()=>{
 const f={fieldId:'attest',kind:'checkbox',label:'I hereby confirm that all information provided, including my LinkedIn profile and resume, is true and accurate.',currentValue:null};
 const [e]=planFill([f],{links:{linkedin:'https://example.com/test'},answers:{acceptConsents:true}});assert.equal(e.status,'filled');assert.equal(e.profileKey,'answers.acceptConsents');assert.equal(e.check,true);
 const [m]=planFill([f],{links:{linkedin:'https://example.com/test'},answers:{acceptConsents:null}});assert.equal(m.status,'review');assert.equal(m.note,'manual-attestation');assert.equal(m.check,undefined);
});

test('the observed Workable location attribute is job evidence and ignores candidate-form locations',()=>{
 loadHtml('<h1>Finance internship</h1><div data-ui="job-location-tooltip">Singapore, Singapore, Singapore</div><form><div data-ui="job-location-tooltip">Paris</div></form>',{scripts:false});assert.equal(detectJobRegion(document),'Other');
});

test('invalid calendar dates cannot establish a positive availability answer',()=>{
 const f=radio('Are you available to start your internship in March 2027?');
 for(const availabilityStart of ['2027-13','2027-02-31'])assert.equal(planFill([f],{answers:{...profile.answers,availabilityStart}})[0].status,'unknown');
});

test('a wrapping upload label keeps its required title separate from parser status messages',async()=>{
 const {extractFields}=await import('../src/content/extract.js');
 loadHtml('<label><div class="application-label">Resume/CV <span class="required">✱</span></div><div><input type="file" name="resume"><span>Attach Resume</span><span hidden>Could not auto-read resume.</span><span hidden>Analyzing resume...</span><span>Success!</span></div></label>',{scripts:false});
 const [field]=extractFields(document);assert.equal(field.label,'Resume/CV');assert.equal(field.required,true);
 const [e]=planFill([field],{}, {documents:{cv:{name:'CV_TEST.pdf',data:'dGVzdA=='}}});assert.equal(e.document,'cv');
});

test('a language named in a rating question selects its own explicit CEFR level',()=>{
 const f={fieldId:'english',kind:'checkboxes',label:'Please rate your proficiency in the English language:',options:['A1 - Beginner','A2 - Elementary','B1 - Intermediate','B2 - Advanced','C1 - Operational','C2 - Native Proficiency'],currentValue:null};
 const p={languages:[{language:'French',level:'Native',cefr:'C2'},{language:'English',level:'Fluent',cefr:'C1'}]};
 assert.deepEqual(planFill([f],p)[0].optionIndexes,[4]);
 assert.equal(planFill([{...f,label:'Please rate your proficiency in the Dutch language:'}],p)[0].status,'unknown');
 const [again]=planFill([{...f,currentValue:'B2 - Advanced'}],p);assert.equal(again.status,'review');assert.equal(again.note,'language-level-mismatch');assert.deepEqual(again.optionIndexes,[]);
});

test('explicit CEFR codes outrank conflicting portal adjectives in ordinary language lists too',()=>{
 const f={fieldId:'level',kind:'select',section:'Languages',label:'Proficiency',options:['B2 - Advanced','C1 - Operational'],currentValue:null};
 assert.equal(planFill([f],{languages:[{language:'English',level:'Fluent',cefr:'C1'}]})[0].optionIndex,1);
});

test('a required marker followed by screen-reader Required text remains mandatory',async()=>{
 const {extractFields}=await import('../src/content/extract.js');
 loadHtml('<label for="first">First name<sup data-asterisk="true">*</sup><span class="sr-only">Required</span></label><input id="first">',{scripts:false});
 const [f]=extractFields(document);assert.equal(f.required,true);assert.equal(f.label,'First name');
});

test('a current residence city question uses the city rather than an availability or region',()=>{
 const [e]=planFill([{fieldId:'city',kind:'text',label:'In which city do you live at the moment?',currentValue:null}],{address:{city:'Paris',region:'Île-de-France'}});assert.equal(e.profileKey,'address.city');assert.equal(e.value,'Paris');
});

test('office preferences: the first listed office is the top choice, the others are ticked as open to', () => {
 const top={fieldId:'top',kind:'radio',label:'Please specify which office location is your top choice:',options:['London','New York','Singapore','Hong Kong'],currentValue:null,required:true};
 const others={fieldId:'others',kind:'checkboxes',label:'Please specify which other office locations you would be open to:',options:['London','New York','Singapore','Hong Kong','None - I only want to be considered for my top choice'],currentValue:null,required:true};
 const [t,o]=planFill([top,others],{answers:{officePreferences:['New York','London','Paris']}});
 assert.equal(t.profileKey,'answers.officePreferences');assert.equal(t.field.options[t.optionIndex],'New York');
 assert.equal(o.profileKey,'answers.officePreferences.others');assert.deepEqual(o.optionIndexes,[0]);
 const [u,v]=planFill([top,others],{answers:{officePreferences:[]}});
 assert.notEqual(u.status,'filled');assert.notEqual(v.status,'filled');
});
