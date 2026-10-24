// Deterministic label dictionary (FR/EN): normalized label -> profile key.
// Patterns run against normalizeText(label), so they are lowercase ASCII without punctuation.
// Order matters: the first matching rule wins, so specific rules come before generic ones.
// `section` (optional) restricts a rule to fields whose normalized section title matches.

const EDU = /education|formation|study|studies|etudes|academic|school|diplome/;
// Labels about someone else or a second contact point: the profile only has one of each.
const SECONDARY = /\b(secondary|alternate|alternative|second|other|emergency|reference|referee|parent|guardian|supervisor|home|work|office|landline|fixe|domicile)\b/;
// Phone attributes that are not the number itself.
const PHONE_NOT = new RegExp(`${SECONDARY.source}|\\b(device|type|extension|ext)\\b`);
// Yes/no questions that merely mention a topic ("Have you started college?").
const QUESTION = /^(have|do|does|did|are|is|were|will|would|can) /;
const WORK = /experience|employment|work history|emploi|professional/;

const CHOICE = ["select", "radio"];

export const RULES = [
  // Declarations (yes/no choices only), first: their wording overlaps with other rules. Answered "No" by default through the profile (no relative or contact anywhere,
  // not a public official, no US student visa). Follow-ups of a "No" answer get "N/A".
  { kinds: CHOICE, key: "answers.governmentOfficialFollowUp", patterns: [/^(in a capacity as|on the basis of (employment|being))( as)? (a |an )?(government|public) official/] },
  { kinds: CHOICE, key: "answers.holdsUsStudentVisa", patterns: [/\boptional practical training\b/, /\b(opt|cpt|f 1|j 1)\b.*\b(hold|have|pending|status|stem)\b/, /\b(hold|have|pending)\b.*\b(opt|cpt|f 1|j 1)\b/] },
  { kinds: CHOICE, key: "answers.registeredRepresentative", patterns: [/\bregistered representative\b/, /\bfinra\b/, /\bseries (7|63|79)\b/] },
  { kinds: CHOICE, key: "answers.knowsSomeoneAtCompany", patterns: [/\b(immediate family|close associate|family member|relative|familial relationship|related to)\b/, /\b(referred|recommended)\b.*\bby\b/, /\bknow (anyone|someone|any employee)\b/, /\bconnaissez vous (quelqu un|un collaborateur)\b/, /\blien de parente\b/, /\bcoopt/] },
  { kinds: CHOICE, key: "answers.governmentOfficial", patterns: [/\b(government|public) official\b/, /\bpolitically exposed\b/, /\bpep\b/, /\bagent public\b/, /\bpersonne politiquement exposee\b/] },
  { kinds: CHOICE, key: "answers.studyingAdditionalDegree", patterns: [/\b(studying|pursuing|enrolled) (for |in )?(an |a )?(additional|another|second) (degree|qualification)\b/, /\bpreparez vous un autre diplome\b/] },
  { kinds: CHOICE, key: "answers.previousUniversityEducation", patterns: [/\bprevious (university|college|higher) education\b/, /\bother (university|college) (education|studies|degrees?)\b/, /\bformations? (universitaires? )?precedentes?\b/] },
  { kinds: CHOICE, key: "answers.previouslyEmployedHere", patterns: [/\b(previously|ever|already) (been )?(employed|worked|interned) (by|for|at|with)\b/, /\bformer (employee|intern) of\b/, /\bdeja (travaille|ete employe) (chez|pour|par)\b/] },

  // Identity
  { key: "identity.phoneCountryCode", not: SECONDARY, patterns: [/\bphone country code\b/, /\bcountry phone code\b/, /\bphone code\b/, /\bcountry code\b/, /\bdialing code\b/, /\bdial code\b/, /\bcalling code\b/, /\bindicatif\b/, /\bcode pays\b/] },
  { key: "identity.middleName", patterns: [/\bmiddle name\b/, /\bsecond prenom\b/, /\bautres? prenoms?\b/] },
  { key: "answers.namePronunciation", patterns: [/\bpronounc/, /\bprononc/] },
  { key: "identity.firstName", patterns: [/\bpreferred (first )?name\b/, /\bfirst name\b/, /\bgiven name/, /\bforename\b/, /\bprenom\b/, /^first$/] },
  { key: "identity.lastName", patterns: [/\blast name\b/, /\bsurname\b/, /\bfamily name\b/, /\bnom de famille\b/, /^nom$/, /^last$/] },
  { key: "identity.fullName", patterns: [/^(your |candidate )?(full |legal )?name$/, /\bfull name\b/, /\bnom complet\b/, /\bnom et prenom\b/, /\bprenom et nom\b/] },
  { key: "identity.email", not: SECONDARY, patterns: [/\be ?mail\b/, /\bcourriel\b/, /\badresse mail\b/, /^mail$/] },
  { key: "identity.phone", not: PHONE_NOT, patterns: [/\bphone\b/, /\btelephone\b/, /^mobile$/, /\bmobile (phone|number)\b/, /\bportable\b/, /\bcell\b/, /^tel$/, /\bnumero de tel/] },
  { key: "identity.dateOfBirth", patterns: [/\bdate of birth\b/, /\bbirth ?date\b/, /\bbirthday\b/, /\bdate de naissance\b/, /^dob$/] },
  { key: "identity.nationality", patterns: [/\bnationality\b/, /\bnationalite\b/, /\bcitizenship\b/] },
  // Voluntary self-identification (equal opportunities). Specific questions before plain "gender".
  { key: "diversity.transgender", kinds: CHOICE, patterns: [/\btransgender\b/, /\bidentify as trans/, /\btransgenre\b/] },
  { key: "diversity.genderIdentity", patterns: [/\bgender identity\b/, /\bidentite de genre\b/, /\bhow do you (describe|identify) your gender\b/] },
  { key: "diversity.sexualOrientation", patterns: [/\bsexual orientation\b/, /\borientation sexuelle\b/, /\bsexuality\b/] },
  { key: "diversity.pronouns", patterns: [/\bpronouns?\b/, /\bpronoms?\b/] },
  { key: "diversity.hispanicOrLatino", kinds: CHOICE, patterns: [/\b(are you|of) hispanic\b/, /\bhispanic (or|\/) latin[oax]\b.*\?/, /^hispanic\b/] },
  { key: "diversity.ethnicityPreferences", patterns: [/\b(race|ethnicity|ethnic (origin|background|group)|origine ethnique|appartenance ethnique)\b/] },
  { key: "diversity.militaryService", kinds: CHOICE, patterns: [/\bmilitary\b/, /\bveteran\b/, /\barmed forces\b/, /\bservice militaire\b/] },
  { key: "diversity.disability", kinds: CHOICE, patterns: [/\bdisabilit/, /\bhandicap/] },
  { key: "identity.gender", patterns: [/^gender\b/, /^genre\b/, /^sexe\b/, /^sex$/] },

  // Address
  { key: "address.location", kinds: ["text", "combobox"], patterns: [/^(current )?location\b/, /\bcurrent (city|residence)\b/, /\blieu de residence\b/, /\bou habitez vous\b/] },
  { key: "address.postalCode", patterns: [/\bpostal code\b/, /\bpost ?code\b/, /\bzip ?code\b/, /\bzip\b/, /\bcode postal\b/] },
  { key: "address.city", patterns: [/^city\b/, /\btown\b/, /^ville\b/, /\bcity of residence\b/] },
  { key: "address.region", patterns: [/^(county|state|province|region)\b/, /\b(county|state|province) (or|\/)? ?(state|county|province|region)\b/, /^region\b/, /^departement\b/, /\bstate of residence\b/] },
  { key: "address.country", patterns: [/^country\b/, /^pays\b/, /\bcountry of residence\b/, /\bpays de residence\b/] },
  { key: "address.street", patterns: [/^address( line)?( 1)?$/, /^street\b/, /^adresse( postale)?$/, /^rue$/, /\bstreet address\b/] },

  // Links
  { key: "links.linkedin", patterns: [/\blinkedin\b/] },
  { key: "links.github", patterns: [/\bgithub\b/] },
  { key: "links.website", patterns: [/\bwebsite\b/, /\bsite web\b/, /\bportfolio\b/, /\bpersonal (site|page)\b/] },

  // Education (first entry of the profile = current studies)
  { key: "education[0].country", kinds: ["select", "text", "combobox"], patterns: [/\b(location|country|place) of (study|studies)\b/, /\bstudy (location|country)\b/, /\bpays (des|d) etudes\b/] },
  { key: "education[0].studyLevel", kinds: CHOICE, patterns: [/\beducation level\b/, /\blevel of (education|study|studies)\b/, /\b(degree|study) level\b/, /\bniveau d etudes\b/, /\bhighest level\b/] },
  { key: "education[0].degreeStatus", kinds: CHOICE, patterns: [/\bdegree (expected|obtained)\b/, /\b(expected|obtained) (or )?(expected|obtained)\b/, /\bdiplome (obtenu|en cours)\b/] },
  { key: "education[0].expectedGraduation", patterns: [/\bexpected graduation\b/, /\bgraduation (date|year|month)\b/, /\b(date|year|month) of graduation\b/, /\bdate de diplome\b/, /\bannee de diplome\b/, /\bdate de fin d etudes\b/] },
  { key: "answers.startedUniversity", patterns: [/\bhave you (started|begun|commenced) (college|university|higher education)/, /\b(started|begun) (college|university)\b/, /\bavez vous commence (vos etudes|l universite)/] },
  { key: "education[0].school", not: QUESTION, patterns: [/\bschool\b/, /\buniversity\b/, /\bcollege\b/, /\becole\b/, /\buniversite\b/, /\binstitution\b/, /\betablissement\b/] },
  { key: "education[0].degree", patterns: [/^degree\b/, /\bdegree (type|level|title)\b/, /^diplome\b/, /\bqualification\b/] },
  { key: "education[0].field", patterns: [/\bfield of study\b/, /\bmajor\b/, /\bdiscipline\b/, /\bspecialite\b/, /\bfiliere\b/, /\barea of study\b/, /\bcourse of study\b/, /\bsubject\b/] },
  { key: "education[0].gpa", patterns: [/\bgpa\b/, /\bgrade point\b/, /\bmoyenne\b/] },
  { key: "education[0].startDate", section: EDU, patterns: [/^(start|from|begin(ning)?|debut)( date| year| month)?$/, /\b(start|begin(ning)?) date\b/, /\bdate de debut\b/, /\bannee de debut\b/] },
  { key: "education[0].endDate", section: EDU, patterns: [/^(end|to|until|fin)( date| year| month)?$/, /\bend date\b/, /\bdate de fin\b/, /\bgraduat/, /\bannee de fin\b/] },

  // Work experience (first entry of the profile)
  { key: "experience[0].company", patterns: [/^current (company|employer)\b/] },
  { key: "experience[0].company", section: WORK, patterns: [/\bcompany\b/, /\bemployer\b/, /\bentreprise\b/, /\bsociete\b/] },
  { key: "experience[0].title", section: WORK, patterns: [/\bjob title\b/, /^title$/, /^position\b/, /^poste\b/, /\bintitule du poste\b/] },
  { key: "experience[0].startDate", section: WORK, patterns: [/^(start|from|begin(ning)?|debut)( date| year| month)?$/, /\b(start|begin(ning)?) date\b/, /\bdate de debut\b/, /\bannee de debut\b/] },
  { key: "experience[0].endDate", section: WORK, patterns: [/^(end|to|until|fin)( date| year| month)?$/, /\bend date\b/, /\bdate de fin\b/, /\bannee de fin\b/] },

  { key: "identity.title", patterns: [/^(title|civilite|salutation|honorific|prefix)$/] },

  // Repeated language blocks ("Language Instance 2", "Proficiency Instance 2"): match.js shifts the index.
  { key: "languages.count", patterns: [/\bnumber of languages\b/, /\bhow many languages\b/, /\bnombre de langues\b/] },
  { key: "languages[0].language", kinds: ["select", "text", "combobox"], patterns: [/^(language|langue)( \d+)?$/] },
  { key: "languages[0].level", kinds: ["select", "text", "combobox"], patterns: [/^(language )?(proficiency|level)( \d+)?$/, /^niveau( de langue)?( \d+)?$/] },

  // "Check all that apply" lists of languages (checkbox groups only).
  { key: "languages[*].language", kinds: ["checkboxes"], patterns: [/\blanguage/, /\blangue/] },

  // Recurring closed questions
  // Country-specific questions first; generic ones are resolved with the job's location (see match.js).
  { key: "answers.requiresSponsorshipEU", patterns: [/\b(sponsor\w*|visa)\b.*\b(eu|european union|europe|ue|union europeenne)\b/, /\b(eu|european union|europe|ue|union europeenne)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.requiresSponsorshipUK", patterns: [/\b(sponsor\w*|visa)\b.*\b(uk|united kingdom|britain|great britain|royaume uni)\b/, /\b(uk|united kingdom|britain|great britain|royaume uni)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.requiresSponsorshipSwitzerland", patterns: [/\b(sponsor\w*|visa)\b.*\b(switzerland|swiss|suisse)\b/, /\b(switzerland|swiss|suisse)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.requiresSponsorshipUS", patterns: [/\b(sponsor\w*|visa)\b.*\b(usa|united states|america|etats unis)\b/, /\b(usa|united states|america|etats unis)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.workAuthorizationEU", patterns: [/\b(eu|european union|europe|ue|union europeenne)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(eu|european union|europe|ue|union europeenne)\b/] },
  { key: "answers.workAuthorizationUK", patterns: [/\b(uk|united kingdom|britain|great britain|royaume uni)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(uk|united kingdom|britain|great britain|royaume uni)\b/] },
  { key: "answers.workAuthorizationSwitzerland", patterns: [/\b(switzerland|swiss|suisse)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(switzerland|swiss|suisse)\b/] },
  { key: "answers.workAuthorizationUS", patterns: [/\b(usa|united states|america|etats unis)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(usa|united states|america|etats unis)\b/] },
  { key: "answers.requiresSponsorship", patterns: [/\bsponsorship\b/, /\bvisa\b/, /\bsponsor\b/] },
  { key: "answers.workAuthorization", patterns: [/\b(legally )?authori[sz]ed to work\b/, /\bright to work\b/, /\beligible to work\b/, /\bwork (permit|authori[sz]ation)\b/, /\bautorise a travailler\b/, /\bautorisation de travail\b/] },
  { key: "answers.consentAiRecording", patterns: [/\bai notetaker/, /\b(record|transcrib)\w* (the |your |our )?(interview|call|conversation)/, /\benregistr\w* (de |des |l )?(entretien|appel)/] },
  // Any other consent: lone checkboxes ("I agree...", "has my consent to contact me") and yes/no questions.
  { key: "answers.acceptConsents", patterns: [/\bconsent/, /\bi (agree|accept)\b/, /\bj accepte\b/, /\bje consens\b/, /\bprivacy (policy|notice|statement)\b/, /\bterms (and|&) conditions\b/, /\bpolitique de confidentialite\b/, /\bconditions generales\b/] },
  { key: "answers.hasCampusAddress", patterns: [/\bcampus address\b/, /\b(term|school|university) address\b/, /\badresse (sur le |du )?campus\b/, /\blogement (sur le |du )?campus\b/] },
  { key: "answers.availabilityStart", patterns: [/\bavailab/, /\bearliest start\b/, /\bstart date\b/, /\bdate de debut\b/, /\bdate de disponibilite\b/, /\bdisponibilite\b/, /\bdisponible\b/] },
  { key: "answers.internshipDurationMonths", patterns: [/\binternship (duration|length)\b/, /\bduree du stage\b/, /\bduration of (the )?internship\b/, /\bduree\b.*\bstage\b/] },
  { key: "answers.willingToRelocate", patterns: [/\brelocat/, /\bmobilite geographique\b/, /\bmobile geographiquement\b/] },
  { key: "answers.howDidYouHear", patterns: [/\bsecondary source\b/, /\bsub ?source\b/, /\bsource (detail|details|specifics)\b/, /\bwhat prompted you to apply\b/, /\b(primary )?source of (your )?application\b/, /\bhow did you (hear|find|learn)\b/, /\bwhere did you (hear|find)\b/, /\bcomment avez vous (entendu|connu|connaissance)\b/, /\breferral source\b/, /\bsource of (application|referral)\b/, /\bhow you heard\b/] },
  { key: "answers.noticePeriod", patterns: [/\bnotice period\b/, /\bpreavis\b/] },
];

// Autocomplete attribute tokens -> profile keys.
export const AUTOCOMPLETE = {
  "given-name": "identity.firstName",
  "family-name": "identity.lastName",
  name: "identity.fullName",
  email: "identity.email",
  tel: "identity.phone",
  "tel-national": "identity.phone",
  "tel-country-code": "identity.phoneCountryCode",
  bday: "identity.dateOfBirth",
  "postal-code": "address.postalCode",
  "address-level1": "address.region",
  "address-level2": "address.city",
  "country-name": "address.country",
  "street-address": "address.street",
  "address-line1": "address.street",
  url: "links.website",
};

export function matchAutocomplete(autocomplete) {
  if (!autocomplete) return null;
  const tokens = autocomplete.toLowerCase().split(/\s+/);
  return AUTOCOMPLETE[tokens[tokens.length - 1]] ?? null;
}

// `label` and `section` must already be normalized with normalizeText.
// Rules with `kinds` only apply to those field kinds.
export function matchRule(label, section = "", kind = null) {
  if (!label) return null;
  for (const rule of RULES) {
    if (rule.kinds && !rule.kinds.includes(kind)) continue;
    if (rule.section && !rule.section.test(section)) continue;
    if (rule.not && rule.not.test(label)) continue;
    if (rule.patterns.some((re) => re.test(label))) return rule.key;
  }
  return null;
}
