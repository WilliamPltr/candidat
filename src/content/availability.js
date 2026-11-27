// Availability answers are derived only from explicit profile facts. Composite location,
// agreement or visa conditions are deliberately left to the candidate.
import { normalizeText } from '../shared/normalize.js';

const MONTHS = [
  ['january','jan','janvier'],['february','feb','fevrier'],['march','mar','mars'],
  ['april','apr','avril'],['may','mai'],['june','jun','juin'],['july','jul','juillet'],
  ['august','aug','aout'],['september','sep','sept','septembre'],['october','oct','octobre'],
  ['november','nov','novembre'],['december','dec','decembre'],
];
const WEEKDAYS = [['monday','lundi'],['tuesday','mardi'],['wednesday','mercredi'],['thursday','jeudi'],['friday','vendredi'],['saturday','samedi'],['sunday','dimanche']];
const namedMonths = label => [...normalizeText(label).matchAll(new RegExp(`\\b(${MONTHS.flat().join('|')}) (20\\d{2})\\b`,'g'))]
  .map(m=>({year:Number(m[2]),month:MONTHS.findIndex(names=>names.includes(m[1]))+1}));
const monthId = date => /^\d{4}-(0[1-9]|1[0-2])(?:-\d{2})?$/.test(date ?? '') && (date.length===7||dayDate(date)) ? date.slice(0,7) : null;
const id = month => `${month.year}-${String(month.month).padStart(2,'0')}`;
const dayDate = date => /^\d{4}-\d{2}-\d{2}$/.test(date ?? '') && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0,10)===date ? date : null;
const unknown = () => ({value:null,inferred:false});
const derived = value => ({value,inferred:true,note:'availability-derived'});

export function fullTimeAnswer(profile, label) {
  const answers=profile.answers ?? {},fullTime=answers.internshipFullTime;
  if(typeof fullTime!=='boolean')return unknown();
  if(!fullTime)return {value:false,inferred:false};
  const question=normalizeText(label),days=(answers.internshipWeekdays ?? []).map(normalizeText);
  const available=new Set(WEEKDAYS.flatMap((aliases,i)=>aliases.some(a=>days.includes(a))?[i]:[]));
  if(/\bmondays? to fridays?\b|\blundi au vendredi\b/.test(question) && ![0,1,2,3,4].every(d=>available.has(d)))return unknown();
  const requestedDays=/\b(\d) days?(?: per| a)? week\b/.exec(question);
  if(requestedDays && available.size<Number(requestedDays[1]))return unknown();
  return {value:true,inferred:false};
}

export function availabilityAnswer(profile, key, field) {
  const answers=profile.answers ?? {},label=normalizeText(field?.label ?? '');
  if(key==='answers.availabilitySummary') {
    const start=monthId(answers.availabilityStart),end=monthId(answers.availabilityEnd);
    return start&&end&&start<=end ? {value:`${answers.availabilityStart} to ${answers.availabilityEnd}`,inferred:false} : unknown();
  }
  if(key==='answers.internshipFullTime')return fullTimeAnswer(profile,label);
  // Never turn one fact into agreement to additional independent requirements.
  if(/\bon site\b|\b(university|agreement|convention|visa|sponsor|relocat)\w*\b/.test(label))return unknown();
  const months=namedMonths(label),start=monthId(answers.availabilityStart),end=monthId(answers.availabilityEnd);
  if(dayDate(answers.availabilityStart)&&dayDate(answers.availabilityEnd)&&answers.availabilityStart>answers.availabilityEnd)return unknown();
  if(key==='availability.requestedStart') {
    if(months.length!==1||!start)return unknown();
    const requested=id(months[0]);
    return derived(start<=requested&&(!end||end>=requested));
  }
  if(key!=='availability.commitment')return unknown();
  if(/\bfull time\b/.test(label)) {
    const full=fullTimeAnswer(profile,label);
    if(full.value===false)return derived(false);
    if(full.value!==true)return unknown();
  }
  if(months.length===2) {
    const first=dayDate(answers.availabilityStart),last=dayDate(answers.availabilityEnd);
    if(!first||!last||first>last||id(months[0])>id(months[1]))return unknown();
    const from=`${id(months[0])}-01`;
    const until=new Date(Date.UTC(months[1].year,months[1].month,0)).toISOString().slice(0,10);
    if(first<=from&&last>=until)return derived(true);
    if(first.slice(0,7)>id(months[0])||last.slice(0,7)<id(months[1]))return derived(false);
    // "January to June" does not tell us whether the programme starts on January 1 or 4.
    // Partial boundary months cannot establish either a positive or a negative answer.
    return unknown();
  }
  const duration=/\b(\d{1,2}) months?\b/.exec(label),available=Number(answers.internshipDurationMonths);
  if(duration&&Number.isFinite(available)&&available>0)return derived(available>=Number(duration[1]));
  return unknown();
}
