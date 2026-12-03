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
const CODE = /\b(computer|programming|coding|software) (languages?|skills)\b|\blangages? (informatiques?|de programmation)\b/;

const CHOICE = ["select", "radio", "listbox", "combobox"];
// Questions about oneself that portals also ask as free text ("... If yes, please list dates"): the
// answer is then written out.
const CHOICE_OR_TEXT = [...CHOICE, "text", "textarea"];
// A follow-up asking for details of the answer above: free text, never the yes/no itself.
const DETAILS = /^(if (yes|so|applicable)|please (outline|list|provide|describe|explain|detail|specify)|details?\b|si oui|precisez|veuillez (preciser|detailler))/;

export const RULES = [
  // Offices in the order the user prefers them (answers.officePreferences): the top choice, then the others.
  { kinds: [...CHOICE, "checkboxes"], key: "answers.officePreferences.others", patterns: [/\bother (office )?(locations?|offices?|cities)\b.*\b(open to|consider|interested|willing)\b/, /\b(open to|consider|willing to work in)\b.*\bother (office|location|cit)/, /\b(second|alternative|other) (choice|preference)s? of (office|location)\b/] },
  { kinds: CHOICE, key: "answers.officePreferences", not: /\bother\b/, patterns: [/\b(office|location)\b.*\b(top|first|preferred) (choice|preference)\b/, /\b(top|first) (choice|preference) (of |for )?(office|location)\b/, /\bpreferred (office|location)\b/, /\bwhich office\b.*\bprefer\b/, /\bbureau (souhaite|prefere|de preference)\b/] },
  { kinds: [...CHOICE, "checkboxes"], key: "languages.named.level", patterns: [/\bproficiency in (the )?[a-z]+ language\b/] },
  // "Please select your level of proficiency in Python": the level of a language, programming language
  // or tool the profile names (match.js namedSkillLevel), on the list's own scale.
  { kinds: [...CHOICE, "checkboxes"], key: "skills.named.level", not: /\b(years?|annees?|ans|months?|mois|degree|diplome|education|etudes|study|studies)\b/,
    patterns: [/\b(proficiency|expertise|knowledge|skills?|competency|competence|familiarity|experience|fluency) (level )?(in|with|of|using) [a-z]/,
      /\b(level|niveau) (of )?(proficiency|expertise|knowledge|competence|maitrise) (in|with|of|en|de|du|d) [a-z]/, /\bhow (would you |do you )?(rate|describe|assess|evaluate) your\b/,
      /\bniveau (en|de maitrise (en|de|du|d)|d utilisation (de|du|d)|de connaissance (en|de|du|d)) [a-z]/] },
  { kinds: CHOICE, key: "availability.requestedStart", patterns: [/\bare you\b.*\bavailable\b.*\bstart\b.*\binternship\b/] },
  { kinds: CHOICE, key: "availability.commitment", patterns: [/\bcan you commit\b.*\binternship\b/] },
  { kinds: CHOICE, key: "answers.internshipFullTime", patterns: [/^can you commit full time\b/] },
  { kinds: CHOICE, key: "answers.requiresSponsorship", patterns: [/^citizenship visa status$/, /\bcitizen\b.*\bpermanent resident\b.*\b(require|work pass)\b/] },
  { kinds: CHOICE, key: "answers.internshipType", patterns: [/^is your internship$/] },
  { kinds: CHOICE, key: "education[0].institutionType", patterns: [/^varsity$/] },
  { kinds: ["text", "number"], key: "answers.desiredMonthlySalarySGD", patterns: [/\bdesired\b.*\bmonthly\b.*\bsgd\b/] },
  // Declarations (yes/no choices only), first: their wording overlaps with other rules. Answered "No" by default through the profile (no relative or contact anywhere,
  // not a public official, no US student visa). Follow-ups of a "No" answer get "N/A".
  { kinds: CHOICE, key: "answers.governmentOfficialFollowUp", patterns: [/^(in a capacity as|on the basis of (employment|being))( as)? (a |an )?(government|public) official/] },
  { kinds: CHOICE, key: "answers.holdsUsStudentVisa", patterns: [/\boptional practical training\b/, /\b(opt|cpt|f 1|j 1)\b.*\b(hold|have|pending|status|stem)\b/, /\b(hold|have|pending)\b.*\b(opt|cpt|f 1|j 1)\b/] },
  { kinds: CHOICE, key: "answers.registeredRepresentative", patterns: [/\bregistered representative\b/, /\bfinra\b/, /\bseries (7|63|79)\b/] },
  { kinds: CHOICE, key: "answers.familyGovernmentOfficial", patterns: [/\b(family|parents?|siblings?|children|spouse|relatives?)\b.*\b(government|public) (agency|official|institution|employee)\b/] },
  { kinds: CHOICE, key: "answers.governmentEmployment", patterns: [/\bemployed by\b.*\b(publicly funded institution|public institution|government agency)\b/] },
  { kinds: CHOICE_OR_TEXT, key: "answers.knowsSomeoneAtCompany", patterns: [/\b(immediate family|close associate|family members?|relatives?|familial relationship|related to|members? of your household)\b/, /\b(referred|recommended)\b.*\bby\b/, /\bknow (anyone|someone|any employee)\b/, /\bconnections? (to|with) (anyone|someone|any)\b/, /\bpersonal relationship\b/, /\b(spouse|sibling|parent|child|household)\b.*\b(employee|officer|director|trustee|business relationship|interest or investment)\b/, /\brelationship with (a |an |any )?(current )?(employee|staff|member of staff|worker)/, /\bconnaissez vous (quelqu un|un collaborateur)\b/, /\blien de parente\b/, /\bcoopt/] },
  { kinds: CHOICE, key: "answers.governmentOfficial", patterns: [/\b(government|public) official\b/, /\bpolitically exposed\b/, /\bposition (with|in|at) (a |an |any )?(government|regulatory|public)\b/, /\bpep\b/, /\bagent public\b/, /\bpersonne politiquement exposee\b/] },
  { kinds: CHOICE, key: "answers.governmentEmployment", patterns: [/\bgovernment (employee|employment)\b/, /\bgovernment (military or civilian|civilian or military) employee\b/] },
  { kinds: CHOICE, key: "answers.conflictsOfInterest", patterns: [/\bconflicts? of interest\b/, /\bconflits? d interets?\b/] },
  { kinds: CHOICE, key: "answers.studyingAdditionalDegree", patterns: [/\b(studying|pursuing|enrolled) (for |in )?(an |a )?(additional|another|second) (degree|qualification)\b/, /\bpreparez vous un autre diplome\b/] },
  { kinds: CHOICE, key: "answers.previousUniversityEducation", patterns: [/\bprevious (university|college|higher) education\b/, /\bother (university|college) (education|studies|degrees?)\b/, /\b(include|add) (any )?(previous|other|additional|further) (universit|degree|school|stud)/, /\bformations? (universitaires? )?precedentes?\b/] },
  { kinds: CHOICE, key: "answers.attendedCompanyEvent", patterns: [/\b(attended|participated in|been to)\b.*\b(events?|webinars?|insight days?|open days?|presentations?|workshops?|fairs?|forums?)\b/, /\b(participe|assiste) a\b.*\b(evenements?|forums?|salons?|webinaires?|presentations?)\b/] },
  { kinds: CHOICE, key: "experience.any", patterns: [/\b(do you have|have you had) (any )?(previous |prior |relevant )?(employment|work|professional) experience\b/, /\bavez vous (deja )?(une |de l )?experience professionnelle\b/] },
  // "In which department(s) are you interested in interning (select all that apply)?"
  { kinds: ["checkboxes"], key: "answers.interestedDepartments", patterns: [/\b(department|departments|division|divisions|team|teams|desk|desks|area|areas|business (group|groups|area|areas|line|lines))\b.*\b(interest\w*|interning|apply\w*|prefer\w*|consider\w*)\b/, /\b(metiers?|poles?|services?|departements?)\b.*\b(interess\w*|souhait\w*)/] },
  { kinds: CHOICE, key: "answers.spousePoliticalContributions", patterns: [/\bhas your spouse\b.*\b(donated|volunteer|contribut)/] },
  { kinds: CHOICE, key: "answers.politicalContributions", patterns: [/\bpolitical contributions?\b/, /\b(donated|contributed|volunteer work)\b.*\b(political|campaign|candidate)\b/] },
  { kinds: CHOICE, key: "answers.standardizedTests", patterns: [/\b(taken|take|sat for)\b.*\b(sat|act|gmat|gre)\b/, /\bstandardi[sz]ed tests?\b/] },
  { kinds: CHOICE, key: "answers.outsideBusinessActivities", patterns: [/\boutside business activit/, /\b(board affiliations?|consulting engagements?)\b/, /\bactivites? (professionnelles? )?exterieures?\b/] },
  { kinds: CHOICE, key: "education[0].degree", patterns: [/\bwhat type of degree (program|programme)\b/] },
  { kinds: CHOICE, key: "education[0].inProgress", patterns: [/\bare you (currently )?(an? )?(undergraduate|graduate|master'?s?|bachelor'?s?|university|college|degree)\b.*\bstudent\b/, /\bare you (currently )?(a )?(student|enrolled)\b/, /\betes vous (actuellement )?etudiant\b/] },
  { kinds: CHOICE, key: "answers.considersMasters", patterns: [/\b(considering|planning|intend\w*|plan) (to )?(taking|take|do|doing|pursue|pursuing|study|studying)? ?(a |an )?(master|msc|mba|postgraduate)/, /\benvisagez vous (de faire )?un master\b/] },
  { kinds: CHOICE_OR_TEXT, key: "answers.previouslyApplied", patterns: [/\b(previously|ever|already) (been )?(applied|interviewed)\b/, /\bdeja (postule|candidate|passe un entretien)\b/] },
  { kinds: CHOICE_OR_TEXT, key: "answers.previouslyEmployedHere", patterns: [/\b(previously|ever|already|currently|presently) (been )?(employed|worked|working|interned) (by|for|at|with)\b/, /\b(have you|you have) (ever )?worked (for|at|with) (?!us\b|this company\b|our company\b).+\bbefore\b/, /\bformer (employee|intern) of\b/, /\bdeja (travaille|ete employe) (chez|pour|par)\b/,
    // "Have you worked for us before?": the employer is the page's company (content/company.js).
    /\b(have you|you have) (ever |previously )?(been )?(worked|employed|interned) (for|at|with|by) (us|this company|our company|this firm|our firm|the company)\b/, /\b(are|were) you (a )?(current|former|previous) (employee|intern)\b/] },

  { kinds: CHOICE, key: "answers.nonCompeteAgreement", not: /\bnon solicitation\b/, patterns: [/\bnon competition\b/, /\bnon compete\b/, /\bnon concurrence\b/] },
  { kinds: CHOICE, key: "answers.over18", patterns: [/\b(at least|over) 18 years\b/, /\b18 (years of age|ans) or older\b/] },
  { kinds: CHOICE, key: "answers.hasHighSchoolDiploma", patterns: [/\bhave (a |an )?(high school diploma|ged)\b/] },
  { key: "experience[0].country", kinds: [...CHOICE, "text"], patterns: [/^employer country$/] },
  { key: "experience[0].city", kinds: [...CHOICE, "text"], patterns: [/^employer city$/] },
  { key: "experience[0].description", section: WORK, patterns: [/^achievements?$/] },
  // Identity
  { key: "identity.phone", not: SECONDARY, patterns: [/\bphone number\b.*\b(includ\w*|with)\b.*\bcountry code\b/] },
  { key: "identity.phoneCountryCode", not: SECONDARY, patterns: [/\bphone country code\b/, /\bcountry phone code\b/, /\bcountry region code\b/, /\bphone code\b/, /\bcountry code\b/, /\bdialing code\b/, /\bdial code\b/, /\bcalling code\b/, /\bindicatif\b/, /\bcode pays\b/] },
  { key: "identity.middleName", patterns: [/\bmiddle name\b/, /\b(second|deuxieme|2e) prenom\b/, /\bautres? prenoms?\b/] },
  { key: "answers.namePronunciation", patterns: [/\bpronounc/, /\bprononc/] },
  { key: "identity.firstName", patterns: [/\bpreferred (first )?name\b/, /\bfirst name\b/, /\bgiven name/, /\bforename\b/, /\bprenom\b/, /^first$/] },
  { key: "identity.lastName", not: /\b(second|2nd|deuxieme|other|former|maiden|birth)\b|\bnom de naissance\b/, patterns: [/\blast name\b/, /\bsurname\b/, /\bfamily name\b/, /\bnom de famille\b/, /^nom$/, /^last$/] },
  { key: "identity.fullName", patterns: [/^(your |candidate )?(full )?(legal )?name$/, /^(full )?legal name( \(as (on|in) (your )?(passport|id)\))?$/, /\bfull name\b/, /\bnom complet\b/, /\bnom et prenom\b/, /\bprenom et nom\b/] },
  { key: "identity.schoolEmail", kinds: ["text", "email", "textarea"], patterns: [/\b(university|school|student|academic|college|campus|ecole|etudiant|universitaire)\b.*\b(e ?mail|courriel|adresse mail)\b/, /\b(e ?mail|courriel)\b.*\b(universit\w*|scolaire|etudiant|ecole)\b/] },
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
  { key: "identity.gender", kinds: [...CHOICE, "text"], patterns: [/^(input )?gender\b/, /^genre\b/, /^sexe\b/, /^sex$/,
    /\b(select|indicate|state|what is) (your )?(gender|sex)\b/, /\b(your|votre) (gender|sexe|genre)\b/] },

  // Where the studies take place: before the address rules, which would take "City / Town of Current University".
  { key: "education[0].country", kinds: [...CHOICE, "text"], patterns: [/\b(location|country|place) of (study|studies)\b/, /\bstudy (location|country)\b/, /\bpays (des|d) etudes\b/] },
  { key: "education[0].city", patterns: [/\b(city|town|ville)\b.*\b(university|school|college|campus|study|studies|institution|ecole|universite|etudes)\b/] },

  // Where and what of an experience block: before the address rules, which would take its "Location".
  { key: "experience[0].location", section: WORK, kinds: ["text", "combobox"], patterns: [/^(location|lieu|ville|city|place)$/, /^(job|work|role) location\b/] },
  { key: "experience[0].description", section: WORK, kinds: ["textarea", "text"], patterns: [/\b(role|job|position) description\b/, /^description$/, /\bresponsibilities\b/, /\bmissions?\b/, /\bdescription (du|de la|des) (poste|mission)s?\b/] },

  // Address
  { key: "address.location", kinds: ["text", "combobox"], patterns: [/^(current )?location\b/, /\bcurrent (city|residence)\b/, /\blieu de residence\b/, /\bou habitez vous\b/] },
  { key: "address.postalCode", patterns: [/\bpostal code\b/, /\bpost ?code\b/, /\bzip ?code\b/, /\bzip\b/, /\bcode postal\b/] },
  { key: "address.city", patterns: [/^city\b/, /\btown\b/, /^ville\b/, /\bcity of residence\b/, /\bin which city do you live\b/] },
  { key: "address.department", section: /\b(address|adresse)\b/, patterns: [/^department$/] },
  { key: "address.region", patterns: [/^(county|state|province|region)\b/, /\b(county|state|province) (or|\/)? ?(state|county|province|region)\b/, /^region\b/, /^departement\b/, /\bstate of residence\b/] },
  { key: "address.country", patterns: [/^country\b/, /^pays\b/, /\bcountry of residence\b/, /\bpays de residence\b/] },
  { key: "address.houseNumber", patterns: [/\bhouse number\b/, /\bstreet number\b/, /\bnumero (de |dans la )?(voie|rue)\b/] },
  { key: "address.streetName", patterns: [/^street name$/, /\bnom de (la )?(rue|voie)\b/] },
  { key: "address.street", patterns: [/^address( line)?( 1)?$/, /^street\b/, /^adresse( postale)?$/, /^rue$/, /\bstreet address\b/] },

  // Links
  { key: "links.linkedin", patterns: [/\blinkedin\b/] },
  { key: "links.nth", kinds: ["text", "combobox"], patterns: [/^(link|lien|url|web link|profile link)s?( \d+)?$/] },
  { key: "links.github", patterns: [/\bgithub\b/] },
  { key: "links.website", kinds: ["text", "combobox"], patterns: [/\bwebsite\b/, /\bsite web\b/, /\bportfolio\b/, /\bpersonal (site|page)\b/] },

  // Secondary education (the baccalauréat entry of the profile, see match.js)
  { key: "secondary.system", kinds: CHOICE, patterns: [/\b(pre university|secondary|high school)\b.*\b(system|curriculum|qualification type)\b/, /\bsysteme (educatif|scolaire)\b/] },
  { key: "secondary.track", kinds: CHOICE, patterns: [/\bbaccalaureat (taken|track|stream|series|serie|type)\b/, /\bserie du (bac|baccalaureat)\b/] },
  { key: "secondary.result", kinds: CHOICE, patterns: [/\b(baccalaureat|bac|high school|secondary)\b.*\b(result|grade|score|mention)\b/] },

  // Education (first entry of the profile = current studies)
  // "Niveau de formation visé": the degree being prepared (Bachelor, Master 1...).
  { key: "education[0].degree", kinds: CHOICE, patterns: [/\blevel of (the )?(degree|qualification) (are you |you are )?(currently )?(completing|pursuing|studying|doing)\b/, /\bniveau de (formation|diplome|etudes) (vise|prepare|en cours)\b/, /\b(diplome|formation) (prepare|vise|en cours)\b/, /\bdegree (being )?(pursued|prepared|sought)\b/] },
  { key: "education[0].expectedGraduation", patterns: [/\banticipated graduation date\b/] },
  { key: "education[0].studyLevel", kinds: CHOICE, patterns: [/\beducation level\b/, /\blevel of (education|study|studies)\b/, /\b(degree|study) level\b/, /\bniveau d etudes\b/, /\bhighest level\b/] },
  { key: "education[0].field", patterns: [/^degree (program|programme)\b/] },
  { key: "education[0].graduated", kinds: CHOICE, patterns: [/\bhave you (already )?graduated\b/, /\bare you (a )?graduate\b/, /\bhas (this|your|the) degree been completed\b/, /\betes vous (deja )?diplome\b/] },
  // A date can mention "Degree Obtained" too; resolve it before the Expected/Obtained status.
  { key: "education[0].endDate", patterns: [/\b(date|month|year) (of )?(the )?(degree|qualification) (obtained|completed|awarded)\b/, /\b(date|mois|annee) d obtention (du |de votre )?diplome\b/] },
  { key: "education[0].expectedGraduation", patterns: [/\b(date|month|year) (of )?(the )?(degree|qualification) expected\b/] },
  { key: "education[0].degreeStatus", kinds: CHOICE, patterns: [/\bdegree (expected|obtained)\b/, /\b(expected|obtained) (or )?(expected|obtained)\b/, /\bdiplome (obtenu|en cours)\b/] },
  { key: "education[0].expectedGraduation", patterns: [/\bexpected graduation\b/, /\b(select|indicate|provide) (your |the )?graduation\b/, /^graduation$/, /\bgraduation (date|year|month)\b/, /\b(date|year|month) of graduation\b/, /\bdate de diplome\b/, /\bannee de diplome\b/, /\bdate de fin d etudes\b/] },
  { key: "answers.startedUniversity", patterns: [/\bhave you (started|begun|commenced) (college|university|higher education)/, /\b(started|begun) (college|university)\b/, /\bavez vous commence (vos etudes|l universite)/] },
  { key: "education[0].school", not: QUESTION, patterns: [/\bschool\b/, /\buniversity\b/, /\bcollege\b/, /\becole\b/, /\buniversite\b/, /\binstitution\b/, /\betablissement\b/] },
  // Open questions whose answer is a fact the profile holds: the languages known, the distinctions.
  { key: "programming.summary", kinds: ["text", "textarea"], patterns: [/\b(other |additional )?(computer |programming |coding )(languages?|skills)\b.*\b(experience|know|familiar|proficien)/, /\b(programming|coding) languages?\b/] },
  { key: "awards.summary", kinds: ["text", "textarea"], patterns: [/\bpositions? of responsibility\b/, /\b(awards?|accomplishments?|achievements?|distinctions?|honou?rs)\b/] },
  { key: "education[0].degree", patterns: [/\bwhat (degree|qualification) are you (currently |now |presently )?(pursuing|studying|seeking|working)/, /^degree\b/, /\bdegree (type|level|title)\b/, /\btype of degree\b/, /^diplome\b/, /\bqualification\b/] },
  { key: "education[0].field", patterns: [/\bfield of study\b/, /\bmajor\b/, /\bdiscipline\b/, /\bspecialite\b/, /\bfiliere\b/, /\barea of study\b/, /\bcourse of study\b/, /\bsubject\b/] },
  { key: "education[0].gpaScaleMax", patterns: [/\bscale out of\b/, /\b(gpa|grade) (scale )?maximum\b/] },
  { key: "education[0].gpaScale", kinds: CHOICE, patterns: [/\b(result|grade|grading|gpa|score|marking) (scale|system|type)\b/, /\bechelle de notation\b/] },
  { key: "education[0].gpa", patterns: [/\bgpa\b/, /\bgrade point\b/, /\bmoyenne\b/, /\bresult score\b/] },
  { key: "education[0].startDate", section: EDU, patterns: [/^(start|from|begin(ning)?|debut)( date| year| month)?$/, /\b(start|begin(ning)?) date\b/, /\bdate de debut\b/, /\bannee de debut\b/] },
  { key: "education[0].endDate", section: EDU, patterns: [/^(end|to|until|fin)( date| year| month)?$/, /^(to|until|end)\b.*\b(actual|expected)\b/, /\bend date\b/, /\bdate de fin\b/, /\bgraduat/, /\bannee de fin\b/] },

  // Work experience (first entry of the profile)
  // "Current company" is the current position, whatever the order of the blocks (see match.js).
  { key: "experience.current.company", patterns: [/^current (company|employer)\b/, /\b(who|what) is your current (company|employer)\b/, /\bname of your current (company|employer)\b/] },
  // Questions about each block ("Is this your current employer?") come before the employer name,
  // which only takes labels that are not questions.
  { key: "experience[0].current", kinds: ["checkbox"], patterns: [/\bi (currently|still) work here\b/, /\bcurrent(ly)? (work|working|employed) here\b/, /\bcurrent (job|position|role|employer)\b/, /\bposte actuel\b/, /\bj y travaille (encore|actuellement)\b/] },
  { key: "experience[0].current", section: WORK, kinds: CHOICE, patterns: [/\b(is|was) this (your )?current (employer|company|job|position|role)\b/, /\bdo you (still|currently) work (here|there)\b/, /^present employer$/, /\bposte actuel\b/] },
  { key: "answers.canContactEmployer", kinds: CHOICE, patterns: [/\b(can|may) we (contact|approach|reach) (this|your|the) (employer|company|manager|referee)/, /\bpouvons nous contacter\b/] },
  // "Employer type other": the free-text detail shown after choosing "Other" in the type list.
  { key: "experience[0].typeOther", section: WORK, kinds: ["text", "textarea"], patterns: [/\b(employer|employment|contract|job|position) type\b.*\bother\b/, /\bother\b.*\b(employment|contract|job) type\b/] },
  { key: "experience[0].type", section: WORK, kinds: CHOICE, patterns: [/\b(employment|contract|job|position) type\b/, /\btype of (employment|contract|position|role)\b/, /\btype de (contrat|poste)\b/] },
  { key: "experience[0].industry", section: WORK, patterns: [/\bindustry\b/, /\bsector\b/, /\bsecteur\b/] },
  { key: "experience[0].reasonForLeaving", section: WORK, patterns: [/\breason (for|of) leaving\b/, /\bwhy (did|do) you (leave|want to leave)\b/, /\bmotif (de|du) depart\b/] },
  { key: "experience[0].company", section: WORK, not: QUESTION, patterns: [/\bcompany\b/, /\bemployer\b/, /\bentreprise\b/, /\bsociete\b/] },
  { key: "experience[0].title", section: WORK, patterns: [/\bjob title\b/, /^title$/, /^position\b/, /^poste\b/, /\bintitule du poste\b/] },
  { key: "experience[0].startDate", section: WORK, patterns: [/^(start|from|begin(ning)?|debut)( date| year| month)?$/, /\b(start|begin(ning)?) date\b/, /\bdate de debut\b/, /\bannee de debut\b/] },
  { key: "experience[0].endDate", section: WORK, patterns: [/^(end|to|until|fin)( date| year| month)?$/, /\bend date\b/, /\bdate de fin\b/, /\bannee de fin\b/] },

  { key: "skills", patterns: [/^(skills|key skills|technical skills|competences|competences cles|competences techniques)$/, /\b(type to )?add (your )?skills\b/, /^(ajouter des )?competences$/] },

  { key: "identity.title", patterns: [/^(title|civilite|salutation|honorific|prefix)$/] },

  // Programming languages ("Computer Languages" page: language + proficiency), before spoken languages.
  { key: "programming[0].language", kinds: CHOICE, patterns: [/^(computer |programming )?languages?( \d+)?$/, /^(computer|programming) languages?\b/, /^langages? (informatiques?|de programmation)\b/] , section: CODE },
  { key: "programming[0].level", kinds: CHOICE, section: CODE, patterns: [/\b(proficiency|level|niveau)\b/] },
  { key: "programming[0].language", kinds: CHOICE, patterns: [/^(computer|programming) languages?( \d+)?$/, /^langages? (informatiques?|de programmation)( \d+)?$/] },

  // Repeated language blocks ("Language Instance 2", "Proficiency Instance 2"): match.js shifts the index.
  { key: "languages.count", patterns: [/\bnumber of languages\b/, /\bhow many languages\b/, /\bnombre de langues\b/] },
  { key: "languages[0].language", kinds: [...CHOICE, "text"], patterns: [/^(language|langue)s?( \d+)?$/] },
  { key: "languages[0].level", kinds: CHOICE, section: /\b(languages?|langues?)\b/, patterns: [/^overall$/, /^niveau global$/, /^comprehension$/] },
  // "Please detail your spoken / written proficiency language skills": one level for both.
  { key: "languages[0].level", kinds: [...CHOICE, "text"], patterns: [/^(language )?(proficiency|level)( \d+)?$/, /^niveau( de langue)?( \d+)?$/,
    /\b(spoken|written|oral|reading|speaking|writing|ecrit) (proficiency|level|skills?)\b/, /\blanguage (proficiency|level)\b/, /\bniveau (oral|ecrit)\b/,
    /^(lu|ecrit|parle|lecture|ecriture|oral|expression orale|expression ecrite|comprehension (orale|ecrite)|reading|writing|speaking|read|written|spoken)$/] },

  // "Check all that apply" lists of languages (checkbox groups only).
  { key: "languages[*].language", kinds: ["checkboxes"], patterns: [/\blanguage/, /\blangue/] },

  // Recurring closed questions
  // Country-specific questions first; generic ones are resolved with the job's location (see match.js).
  { key: "answers.requiresSponsorshipEU", patterns: [/\b(sponsor\w*|visa)\b.*\b(eu|european union|europe|ue|union europeenne)\b/, /\b(eu|european union|europe|ue|union europeenne)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.requiresSponsorshipUK", patterns: [/\b(sponsor\w*|visa)\b.*\b(uk|united kingdom|britain|great britain|royaume uni)\b/, /\b(uk|united kingdom|britain|great britain|royaume uni)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.requiresSponsorshipSwitzerland", patterns: [/\b(sponsor\w*|visa)\b.*\b(switzerland|swiss|suisse)\b/, /\b(switzerland|swiss|suisse)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.requiresSponsorshipUS", patterns: [/\bsponsor\w*\b.*\bwork in (the )?us\b/,/\b(sponsor\w*|visa)\b.*\b(usa|united states|america|etats unis)\b/, /\b(usa|united states|america|etats unis)\b.*\b(sponsor\w*|visa)\b/] },
  { key: "answers.workAuthorizationEU", patterns: [/\b(eu|european union|europe|ue|union europeenne)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(eu|european union|europe|ue|union europeenne)\b/] },
  { key: "answers.workAuthorizationUK", patterns: [/\b(uk|united kingdom|britain|great britain|royaume uni)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(uk|united kingdom|britain|great britain|royaume uni)\b/] },
  { key: "answers.workAuthorizationSwitzerland", patterns: [/\b(switzerland|swiss|suisse)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(switzerland|swiss|suisse)\b/] },
  { key: "answers.workAuthorizationUS", patterns: [/\bus citizen\b/, /\bauthori[sz]ed to work in (the )?us\b/, /\bus work (permit|authori[sz]ation)\b/, /\b(usa|united states|america|etats unis)\b.*\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen)/, /\b(work|authori[sz]|right|eligib|travail|permis|citizen|citoyen).*\b(usa|united states|america|etats unis)\b/] },
  // Never the follow-up asking for details ("If yes, please outline the details of your current visa").
  { key: "answers.requiresSponsorship", not: DETAILS, patterns: [/\bsponsorship\b/, /\bvisa\b/, /\bsponsor\b/] },
  // "I affirm I will be able to provide documentation to evidence my legal authorization to work".
  { key: "answers.workAuthorization", kinds: CHOICE, patterns: [/\b(provide|show) (the )?(documentation|documents|proof|evidence)\b.*\bauthori[sz]ation to work\b/] },
  { key: "answers.workAuthorization", not: DETAILS, patterns: [/\b(legally )?authori[sz]ed to work\b/, /\bauthori[sz]ation to work\b/, /\bright to work\b/, /\beligible to work\b/, /\bwork (permit|authori[sz]ation)\b/, /\bautorise a travailler\b/, /\bautorisation de travail\b/] },
  { key: "answers.consentAiRecording", patterns: [/\bai notetaker/, /\b(record|transcrib)\w* (the |your |our )?(interview|call|conversation)/, /\benregistr\w* (de |des |l )?(entretien|appel)/] },
  { key: "answers.consentSms", kinds: CHOICE, patterns: [/\breceiv\w*\b.*\b(text messages?|sms)\b/, /\b(text messages?|sms)\b.*\b(consent|agree|opt in)\b/, /\brecevoir\b.*\bsms\b/] },
  // Any other consent: lone checkboxes ("I agree...", "has my consent to contact me") and yes/no questions.
  // "Je suis d'accord pour partager mes données": International / National / this job only.
  { key: "answers.dataSharing", kinds: CHOICE, patterns: [/\b(partager|partage|share|sharing)\b.*\b(donnees|data|profil|profile|information)\b/, /\b(donnees|data|profile|profil)\b.*\b(partag|shar|visibilit)/] },
  { key: "answers.consentMarketing", patterns: [/\b(receive|recevoir)\b.*\b(marketing|commercial)\b/, /\bmarketing (communications|messages|emails)\b/, /\bcontact\b.*\bfuture (job |career )?opportunities\b/, /\breceive\b.*\bfuture (job |career )?opportunities\b/] },
  // Lone boxes certifying, declaring or confirming having read something: agreements too (decision of
  // 2026-12-03). Never one stating a fact about the candidate (age, right to work, relatives...).
  { key: "answers.acceptConsents", kinds: ["checkbox"], not: /\b(i am|i m|years? of age|over 18|authori[sz]ed|right to work|eligible|visa|sponsor\w*|citizen\w*|criminal|convict\w*|relatives?|related to|family member|graduat\w*|degree|available|disabilit\w*|veteran|employed|worked)\b/,
    patterns: [/\bi (hereby )?(certify|declare|confirm|attest|affirm|acknowledge)\b/, /\bje (soussigne\w* )?(certifie|declare|confirme|atteste)\b/, /\bj atteste\b/, /\bi have read\b/, /\bj ai (lu|pris connaissance)\b/,
      /\bdata protection\b/, /\b(gdpr|rgpd)\b/, /\bprotection des donnees\b/, /\bby (checking|ticking|clicking|selecting) (this|the) box\b/, /\b(true|accurate|correct) (and|,) (accurate|complete|correct)\b/] },
  { key: "answers.acceptConsents", patterns: [/\bconsent/, /\bi (agree|accept|understand|acknowledge)\b/, /\bagree to (the )?(above )?(terms|conditions)\b/, /\bje (comprends|reconnais)\b/, /\bj accepte\b/, /\bje consens\b/, /\bje (suis|reste) d accord\b/, /\bprivacy (policy|notice|statement)\b/, /\bterms (and|&) conditions\b/, /\bpolitique de confidentialite\b/, /\bconditions generales\b/] },
  { key: "answers.hasCampusAddress", patterns: [/\bcampus address\b/, /\balternative address\b/, /\bterm time address\b/, /\b(college|student) address\b/, /\b(term|school|university) address\b/, /\badresse (sur le |du )?campus\b/, /\blogement (sur le |du )?campus\b/] },
  // Counts with a unit are not dates, even when their wording also says "available".
  { key: "answers.weeklyHours", not: /^(\d+ )?(are|would|will|can|do) you\b/, patterns: [/\bhours? (per|a|each) week\b/, /\bweekly hours?\b/, /\bheures? par semaine\b/] },
  { key: "answers.internshipDurationMonths", patterns: [/\binternship (duration|length)\b/, /\bduree du stage\b/, /\bduration of (the )?internship\b/, /\bduree\b.*\bstage\b/, /\bhow many months\b.*\b(commit|available|internship)\b/, /\bcombien de mois\b.*\b(stage|disponible)\b/, /\bhow long\b.*\bcommitment period\b.*\binternship\b/] },
  { key: "answers.selfFundRelocation", kinds: CHOICE, patterns: [/\bwithout relocation (support|assistance)\b/, /\brelocat\w*\b.*\bat your own (expense|cost)\b/, /\bsans aide (a la |au )?(mobilite|demenagement|relocalisation)\b/] },
  { key: "answers.fullTimeAvailabilityStart", patterns: [/\bfull time (role|employment|position|job)\b.*\b(date|availab|start)/, /\b(date|availab|start)\w*\b.*\bfull time (role|employment|position|job)\b/, /\bdisponibilite\b.*\btemps plein\b/] },
  { key: "answers.availabilitySummary", kinds: ["text", "textarea"], patterns: [/\bwhen is your availability\b.*\bto\b/, /\bif you selected no\b.*\binternship availability\b/] },
  { key: "answers.availabilityStart", patterns: [/\bavailab/, /\bearliest start\b/, /\bearliest (possible )?date\b.*\b(start|commence|begin|join)/, /\b(commence|begin|start) (employment|work|working)\b/, /\bwhen can you (start|join)\b/, /\bstart date\b/, /\bdate de debut\b/, /\bdate de disponibilite\b/, /\bdisponibilite\b/, /\bdisponible\b/] },
  { key: "answers.willingToRelocate", patterns: [/\brelocat/, /\b(able|willing|ready) to (commute|work (on ?site|in (the |our )?(office|person)))\b/, /\bcommute\b.*\b(office|site)\b/, /\bmobilite geographique\b/, /\bmobile geographiquement\b/] },
  { key: "answers.howDidYouHear", patterns: [/\bsecondary source\b/, /\bsub ?source\b/, /\bsource (detail|details|specifics)\b/, /\b(company|corporate) (web|career)\b.*\bsite\b/, /\bwhat prompted you to apply\b/, /\b(primary )?source of (your )?application\b/, /\bhow did you (hear|find|learn)\b/, /\bwhere did you (hear|find)\b/, /\bcomment avez vous (entendu|connu|connaissance)\b/, /\breferral source\b/, /\bsource of (application|referral)\b/, /\bhow you heard\b/, /\borigine de (votre|la) candidature\b/, /\b(par )?quel (biais|canal)\b/] },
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
// Vetoes that win over every rule of a family: the label is about someone else,
// about the company, about the past, or uses the keyword for another topic. The next rules are
// still tried ("How did you hear about us? (e.g. LinkedIn)" is a source, not a profile link).
const SOMEONE_ELSE = /\b(?:manager|supervisor|referee|references?|referent|referente|referrer|recruiter|tutor|tuteur|tutrice|maitre (?:de stage|d apprentissage)|mentor|parents?|mother|father|mere|pere|spouse|conjoint|emergency|urgence|guardian|employer|employeur|entreprise|societe|siege|headquarters|our office|their|his|her)(?: s)?\b/;
const OTHER_TOPIC = /\b(e ?mail|phone|telephone|website|linkedin|github)\s+(marketing|campaigns?|interview|screen\w*|availability|experience|skills?|etiquette|support|sales|development|app)\b/;
const SOURCE_OR_TASTE = /\b(hear|heard|find|found|learn\w*|discover\w*|inspire\w*|admire\w*|like (the )?most|favou?rite|entendu|connu|decouvert)\b/;
const BIRTH = /\b(birth|born|naissance|ne a|nee a|natal\w*)\b/;
const NOT_A_SCHOOL = /\b(society|club|association|organi[sz]ations?|team|sports?|bde|bds|asso\w*)\b/;
const VETOES = [
  [/^(identity\.(email|phone|fullName|firstName|lastName|middleName)|address\.|links\.)/, (l) => SOMEONE_ELSE.test(l) || OTHER_TOPIC.test(l)],
  [/^links\./, (l) => SOURCE_OR_TASTE.test(l) || /\b(previous|former|ancien\w*|current|actuel\w*)\b/.test(l)],
  [/^address\./, (l) => BIRTH.test(l)],
  [/^(availability\.|answers\.availability)/, (l) => /\b(interview|entretien|call|appel|meeting)\b/.test(l)],
  [/^education\[\d+\]\.(school|jointSchool)$/, (l) => NOT_A_SCHOOL.test(l) && !/\b(school|university|ecole|universite|business school)\b.*\b(name|nom)\b|^(school|university|ecole)\b/.test(l)],
];
const vetoed = (key, label) => VETOES.some(([family, test]) => family.test(key) && test(label));

export function matchRule(label, section = "", kind = null) {
  if (!label) return null;
  label = label.replace(/^\d+ /, ""); // numbered questionnaire legends
  for (const rule of RULES) {
    if (rule.kinds && !rule.kinds.includes(kind)) continue;
    if (rule.section && !rule.section.test(section)) continue;
    if (rule.not && rule.not.test(label)) continue;
    if (rule.patterns.some((re) => re.test(label)) && !vetoed(rule.key, label)) return rule.key;
  }
  return null;
}
