import {test} from 'node:test';
import assert from 'node:assert/strict';
import {loadHtml} from './helpers.js';
import {extractFields} from '../src/content/extract.js';
import {planFill} from '../src/content/match.js';

test('full-time availability is explicit and independent from internship availability',()=>{
  const field={fieldId:'f',label:'If selected for a full time role, let us know the earliest date you will be available to start full time employment (month/year).',kind:'textarea',currentValue:null};
  let [e]=planFill([field],{answers:{availabilityStart:'2027-01'}});assert.equal(e.profileKey,'answers.fullTimeAvailabilityStart');assert.equal(e.status,'unknown');
  [e]=planFill([field],{answers:{availabilityStart:'2027-01',fullTimeAvailabilityStart:'2027-07'}});assert.equal(e.value,'07/2027');
});
test('degree-program type is a degree, not the enrollment boolean',()=>{
  const [e]=planFill([{fieldId:'d',label:'What type of degree program are you currently enrolled in?',kind:'select',options:['Bachelor','Master'],currentValue:null}],{education:[{degree:'Bachelor of Science',inProgress:true}]});
  assert.equal(e.profileKey,'education[0].degree');assert.equal(e.field.options[e.optionIndex],'Bachelor');
});
test('split house number and street name never receive the complete address',()=>{
  const fields=['House Number','Street Name','Street address'].map(label=>({fieldId:label,label,kind:'text',currentValue:null,autocomplete:'address-line1'}));
  const p={address:{street:'1 rue Test',houseNumber:'1',streetName:'rue Test'}};
  assert.deepEqual(planFill(fields,p).map(e=>e.value),['1','rue Test','1 rue Test']);
  assert.equal(planFill(fields,{address:{street:'1 rue Test'}})[0].status,'unknown');
});
test('blank fieldsets retain the outer or preceding titled section; Select2 search inputs are not duplicated',()=>{
  loadHtml('<fieldset><div><legend>Work Experience</legend></div></fieldset><fieldset><legend></legend><fieldset><label for="company">Company</label><input id="company"><label for="start">Start date</label><input id="start" type="month"></fieldset></fieldset><fieldset><div><legend>Education</legend></div><fieldset><label for="school">School</label><input id="school"></fieldset></fieldset><input class="select2-search__field" aria-label="Degree" role="combobox">',{scripts:false});
  const fields=extractFields(document);assert.equal(fields.length,3);assert.deepEqual(fields.map(f=>f.section),['Work Experience','Work Experience','Education']);
  assert.deepEqual(planFill(fields,{experience:[{company:'Example',startDate:'2025-06'}],education:[{school:'Alpha'}]}).map(e=>e.profileKey),['experience[0].company','experience[0].startDate','education[0].school']);
});
test('ARIA pills inherit the required label on their actual input row',()=>{
  loadHtml('<div class="input-row"><label class="input-row__label--required">Are you at least 18?</label><div class="input-row__control-container"><div><ul role="radiogroup" aria-label="Are you at least 18?"><li><button type="button" role="radio" aria-checked="false">Yes</button></li><li><button type="button" role="radio" aria-checked="false">No</button></li></ul></div></div></div>',{scripts:false});
  assert.equal(extractFields(document)[0].required,true);
});

test('a single existing-company editor uses that entry rather than the first prioritized job',()=>{
  const fields=[{label:'Employer Name',currentValue:'Startup TEST'}, {label:'Job Title',currentValue:'Co-Founder'}, {label:'Employer Country'}, {label:'Employer City'}, {label:'Achievements'}].map((f,i)=>({fieldId:String(i),kind:'text',section:'Experience',currentValue:null,...f}));
  const p={experience:[{company:'Bank TEST',title:'Intern',priority:1},{company:'Startup TEST',title:'Co-Founder',country:'France',city:'Paris',description:'TEST project',priority:2}],awards:[{title:'Unrelated'}]};
  const plan=planFill(fields,p);
  assert.deepEqual(plan.map(e=>e.profileKey),['experience[1].company','experience[1].title','experience[1].country','experience[1].city','experience[1].description']);
  assert.equal(plan[2].value,'France');assert.equal(plan[4].value,'TEST project');
});
test('willingness for an entire onsite program is not answered by the weekly hours alone',()=>{
  const [e]=planFill([{fieldId:'q',label:'Are you willing and able to work onsite full time (40 hours per week) for the duration of the summer intern program?',kind:'radio',options:['Yes','No'],currentValue:null}],{answers:{weeklyHours:40,willingToRelocate:true,availabilityStart:'2027-01'}});
  assert.notEqual(e.profileKey,'answers.weeklyHours');assert.notEqual(e.status,'filled');
});
test('sponsorship to work in the US is explicit, without interpreting the pronoun us as a country',()=>{
  const field=label=>({fieldId:label,label,kind:'textarea',currentValue:null});
  const p={answers:{requiresSponsorshipUS:true}};
  assert.equal(planFill([field('Will you require sponsorship to work in the US? Enter yes or no.')],p)[0].value,'Yes');
  assert.equal(planFill([field('Why do you want to work with us?')],p)[0].profileKey,null);
});

test('marketing is an independent consent and electronic signatures stay manual',()=>{
  const consent={fieldId:'m',label:'I agree to receive marketing communications',kind:'checkbox',currentValue:null};
  const [m]=planFill([consent],{answers:{acceptConsents:true}});assert.equal(m.profileKey,'answers.consentMarketing');assert.equal(m.status,'unknown');
  const [s]=planFill([{fieldId:'s',label:'Full Name',kind:'text',section:'E-Signature',currentValue:null}],{identity:{fullName:'Alex TEST'}});
  assert.equal(s.status,'review');assert.equal(s.note,'manual-signature');assert.equal(s.value,null);
});

test('graduation month/year and birth day retain the requested date part',()=>{
  const fields=['Please select your graduation month.','Please select your graduation year.'].map(label=>({fieldId:label,label,kind:'select',currentValue:null,options:['June','2027']}));
  const plan=planFill(fields,{education:[{expectedGraduation:'2027-06-30'}]});
  assert.deepEqual(plan.map(e=>e.profileKey),['education[0].expectedGraduation','education[0].expectedGraduation']);
  assert.deepEqual(plan.map(e=>e.field.options[e.optionIndex]),['June','2027']);
  const [day]=planFill([{fieldId:'d',label:'Date of Birth (Day)',kind:'text',currentValue:null}],{identity:{dateOfBirth:'2003-05-17'}});assert.equal(day.value,'17');
});
test('a spouses political declaration is independent from the candidates own answer',()=>{
  const f={fieldId:'spouse',label:'In the past two years, has your spouse donated to a political campaign?',kind:'select',options:['Yes','No'],currentValue:null};
  const [e]=planFill([f],{answers:{politicalContributions:false}});assert.equal(e.profileKey,'answers.spousePoliticalContributions');assert.equal(e.status,'unknown');
});
test('an optional profile import is not triggered by attaching the resume',()=>{
  const fields=[{fieldId:'parser',kind:'file',label:'Import your profile from resume',required:false},{fieldId:'cv',kind:'file',label:'Upload Resume',required:true}];
  const plan=planFill(fields,{}, {documents:{cv:{name:'CV_TEST.pdf',data:'dGVzdA=='}}});
  assert.equal(plan[0].document,undefined);assert.equal(plan[0].note,'profile-import-control');assert.equal(plan[1].document,'cv');
});
test('a shadow-root file control inherits the outer Resume section',()=>{
  loadHtml('<h2>Resume</h2><div id="upload"></div>',{scripts:false});
  document.getElementById('upload').attachShadow({mode:'open'}).innerHTML='<label for="cv">Choose a file</label><input id="cv" type="file">';
  const [f]=extractFields(document);assert.equal(f.section,'Resume');assert.equal(planFill([f],{}, {documents:{cv:{name:'CV_TEST.pdf',data:'dGVzdA=='}}})[0].document,'cv');
});
test('a field that lost focus during input still notifies a model saved only on focusout',async()=>{
  loadHtml('<label for="n">First name</label><input id="n"><button type="button" id="other">Other</button>',{scripts:false});
  document.hasFocus=()=>true;const input=document.getElementById('n');let saved=null;
  input.addEventListener('input',()=>document.getElementById('other').focus());input.addEventListener('focusout',()=>saved=input.value);
  const {typeText}=await import('../src/content/drivers/text.js');await typeText(input,'Alex');assert.equal(saved,'Alex');
});

test('React multi-value tags remain selected after the search input clears',async()=>{
  loadHtml('<label for="d">What degree are you pursuing?</label><div class="select__value-container select__value-container--is-multi"><div class="select__multi-value__label">Bachelors</div><div><input id="d" role="combobox"></div></div>',{scripts:false});
  const [f]=extractFields(document);assert.equal(f.currentValue,'Bachelors');
  const {comboboxDriver}=await import('../src/content/drivers/combobox.js');assert.equal(await comboboxDriver.verify({field:f},'Bachelors'),true);
  document.querySelector('.select__multi-value__label').remove();f.element.value='Bachelors';assert.equal(await comboboxDriver.verify({field:f},'Bachelors'),false,'a typed search is not a selected tag');
});
test('Country in a phone group means its calling code, and suffix codes verify',async()=>{
  loadHtml('<fieldset class="phone-input"><legend>Phone</legend><label for="c">Country</label><div><span class="select__single-value">+33</span><input id="c" role="combobox"></div><input type="tel" aria-label="Phone number"></fieldset><label for="r">Country</label><select id="r"><option>France</option></select>',{scripts:false});
  const fields=extractFields(document);const plan=planFill(fields,{identity:{phoneCountryCode:'+33'},address:{country:'France'}});
  assert.equal(plan[0].profileKey,'identity.phoneCountryCode');assert.equal(plan.at(-1).profileKey,'address.country');
  const {comboboxDriver}=await import('../src/content/drivers/combobox.js');assert.equal(await comboboxDriver.verify({field:fields[0]},'France +33'),true);
});

test('readonly combobox is a picker with its own required surrogate, not an ignored text field',async()=>{
  loadHtml('<label for="c">Country of Study</label><div><input id="c" role="combobox" readonly aria-controls="list"><input id="required" aria-hidden="true" required style="width:1px"><div role="listbox" id="list" hidden></div></div><script>const c=document.getElementById("c"),list=document.getElementById("list");c.onclick=()=>{list.hidden=false;list.innerHTML="<div role=option>France</div>";list.firstChild.onclick=()=>{c.value="France";document.getElementById("required").value="France";list.innerHTML="";list.hidden=true;}}</script>');
  document.getElementById('required').getClientRects=()=>[{width:1,height:1}];
  const [field]=extractFields(document);assert.equal(field.required,true);assert.equal(field.kind,'combobox');assert.equal(extractFields(document).length,1);
  const [e]=planFill([field],{education:[{country:'France'}]});const {applyEntry}=await import('../src/content/fill.js');assert.equal(await applyEntry(e),'France');assert.equal(document.getElementById('required').value,'France');
});
test('inability to fund relocation does not mean remote-only internships',()=>{
  const f={fieldId:'r',label:'Are you able to work on-site without relocation support?',kind:'select',options:['Yes; I can relocate without assistance.','No; I am only available for remote internships.'],currentValue:null};
  const p={answers:{selfFundRelocation:false,willingToRelocate:true}};let[e]=planFill([f],p);assert.equal(e.status,'review');assert.equal(e.optionIndex,-1);
  [e]=planFill([{...f,currentValue:f.options[1]}],p);assert.equal(e.status,'review');assert.equal(e.note,'unsupported-answer-semantics');
});


test('future opportunity contact is marketing even when followed by Privacy policy',()=>{
 const f={fieldId:'contact',label:'Yes, Mercedes-Benz R&D North America can contact me about future job opportunities for up to 1 year Privacy policy',kind:'checkbox',currentValue:null};
 const [e]=planFill([f],{answers:{acceptConsents:true,consentMarketing:false}});
 assert.equal(e.profileKey,'answers.consentMarketing');assert.notEqual(e.status,'filled');assert.notEqual(e.check,true);
});
test('a company website source does not become a university career site',()=>{
 const f={fieldId:'source',label:'How did you hear about this vacancy?',kind:'select',currentValue:null,options:['Capula Website','Employee Referral','University Career Site','University Career Event','LinkedIn','Other']};
 let [e]=planFill([f],{answers:{howDidYouHear:'Company website'}});
 assert.equal(f.options[e.optionIndex],'Capula Website');
 [e]=planFill([f],{answers:{howDidYouHear:'University Career Site'}});
 assert.equal(f.options[e.optionIndex],'University Career Site');
});


test('phone number with country-code instructions stays a full phone number',()=>{
 const [e]=planFill([{fieldId:'phone',label:'Phone Number (Include country code if separate field for country code is not available)',kind:'text',currentValue:null}],{identity:{phone:'+33639980037',phoneCountryCode:'+33'}});
 assert.equal(e.profileKey,'identity.phone');assert.equal(e.value,'+33639980037');
});
test('imported companies anchor each block even when current roles have no end date',()=>{
 let id=0;const f=(label,currentValue=null,kind='text')=>({fieldId:String(++id),label,currentValue,kind,section:'Work Experience'});
 const fields=[f('Company Name','Research TEST'),f('Title','Research'),f('Present Employer',null,'combobox'),f('From Date','09/01/2026'),f('Country'),f('Company Name','Bank TEST'),f('Title','Intern'),f('Present Employer',null,'combobox'),f('From Date','01/01/2026'),f('End Date'),f('Country')];
 const p={experience:[{company:'Bank TEST',title:'Intern',priority:1,current:false,startDate:'2026-01',endDate:'2026-02',country:'France'},{company:'Research TEST',title:'Research',priority:2,current:true,startDate:'2026-09',country:'France'}]};
 const plan=planFill(fields,p);assert.equal(plan[2].profileKey,'experience[1].current');assert.equal(plan[4].profileKey,'experience[1].country');assert.equal(plan[7].profileKey,'experience[0].current');assert.equal(plan[9].profileKey,'experience[0].endDate');assert.equal(plan[10].profileKey,'experience[0].country');
});


test('unnumbered language rows share speaking reading and writing levels within each language',()=>{
 const fields=Array.from({length:3},(_,n)=>['Language','Speaking Proficiency','Reading Proficiency','Writing Proficiency'].map((label,i)=>({fieldId:`${n}-${i}`,label,section:'Language Skills',kind:'combobox',currentValue:null}))).flat();
 const plan=planFill(fields,{languages:[{language:'French',level:'Native'},{language:'English',level:'Fluent'},{language:'Spanish',level:'Intermediate'}]});
 for(let n=0;n<3;n++)for(let i=0;i<4;i++)assert.equal(plan[n*4+i].profileKey,`languages[${n}].${i===0?'language':'level'}`);
});


test('native radio group accessible question wins over labels on individual choices',()=>{
 const dom=loadHtml('<h2>Questions</h2><span id="q">Are you legally authorized to work in the United States?*</span><div role="radiogroup" aria-labelledby="q"><label for="yes"><input id="yes" type="radio" name="authorization" value="yes">Yes</label><label for="no"><input id="no" type="radio" name="authorization" value="no">No</label></div>');
 const [f]=extractFields(dom.window.document);assert.match(f.label,/legally authorized/);assert.deepEqual(f.options,['Yes','No']);
 const [e]=planFill([f],{answers:{workAuthorizationUS:false}});assert.equal(e.profileKey,'answers.workAuthorizationUS');assert.equal(e.optionIndex,1);
});
test('optional resume attachment conditional on another application channel is not uploaded',()=>{
 const [e]=planFill([{fieldId:'extra',kind:'file',label:'Upload Document',section:'Upload your resume if you applied via LinkedIn',required:false}],{}, {documents:{cv:{name:'TEST.pdf',data:'dGVzdA=='}}});
 assert.notEqual(e.status,'filled');assert.equal(e.note,'conditional-document-control');
});


test('public employment and family government employment are independent from company connections',()=>{
 const labels=['Are you currently employed by a publicly funded institution or government agency?','Have you been employed by a public institution or government agency in the last three years?','Are any of your immediate family (parents, siblings, children) employed by any government agency of any government?'];
 const fields=labels.map((label,i)=>({fieldId:String(i),label,kind:'radio',options:['Yes','No'],currentValue:null}));
 const p=planFill(fields,{answers:{governmentEmployment:false,familyGovernmentOfficial:false,previouslyEmployedHere:true,knowsSomeoneAtCompany:true}});
 assert.deepEqual(p.map(e=>e.profileKey),['answers.governmentEmployment','answers.governmentEmployment','answers.familyGovernmentOfficial']);assert.deepEqual(p.map(e=>e.optionIndex),[1,1,1]);
});
test('degree category and degree title are two controls of the same education block',()=>{
 const fields=[0,1].flatMap(n=>['School','Type of Degree','Degree'].map(label=>({fieldId:`${n}-${label}`,label,kind:label==='School'?'text':'select',options:['Bachelor','Master'],section:'Education',currentValue:null})));
 const plan=planFill(fields,{education:[{school:'School TEST A',degree:'Bachelor'},{school:'School TEST B',degree:'Master'}]});
 assert.deepEqual(plan.map(e=>e.profileKey),['education[0].school','education[0].degree','education[0].degree','education[1].school','education[1].degree','education[1].degree']);
});


test('a retained inferred date keeps its review status and is not rewritten on another fill',()=>{
 const f={fieldId:'start',label:'From Date',section:'Work Experience',kind:'text',placeholder:'MM/DD/YYYY',currentValue:null};
 const p={experience:[{company:'Company TEST',startDate:'2026-01'}]};
 const [first]=planFill([f],p);assert.equal(first.value,'01/01/2026');assert.equal(first.status,'review');
 const [again]=planFill([{...f,currentValue:'01/01/2026'}],p);assert.equal(again.status,'review');assert.equal(again.note,'date-precision-or-format');assert.equal(again.value,null);
 const [explicit]=planFill([{...f,currentValue:'01/01/2026'}],{experience:[{company:'Company TEST',startDate:'2026-01-01'}]});assert.equal(explicit.status,'skip');
});
