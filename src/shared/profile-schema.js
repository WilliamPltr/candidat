// Profile structure: drives the options editor and import validation.
// Field types: text, textarea, tags (string[]), yesno (true/false/null, or a free string kept as is), number.

const f = (key, label, type = "text", extra = {}) => ({ key, label, type, ...extra });

export const TABS = [
  {
    id: "identity",
    label: "Identité",
    blocks: [
      {
        kind: "group", path: "identity", title: "Identité",
        fields: [
          f("title", "Civilité", "text", { placeholder: "Mr. / Ms." }),
          f("firstName", "Prénom"),
          f("middleName", "Deuxième prénom"),
          f("lastName", "Nom"),
          f("fullName", "Nom complet"),
          f("email", "Email"),
          f("schoolEmail", "Email de l'école", "text", { placeholder: "prenom.nom@ecole.fr" }),
          f("phone", "Téléphone"),
          f("phoneCountryCode", "Indicatif", "text", { placeholder: "+33" }),
          f("dateOfBirth", "Date de naissance", "text", { placeholder: "AAAA-MM-JJ" }),
          f("nationality", "Nationalités", "tags", { placeholder: "French, ..." }),
          f("gender", "Genre"),
        ],
      },
      {
        kind: "group", path: "address", title: "Adresse",
        fields: [
          f("street", "Adresse complète de voie"), f("houseNumber", "Numéro de voie"), f("streetName", "Nom de voie sans numéro"), f("city", "Ville"), f("postalCode", "Code postal"),
          f("region", "Région / État", "text", { placeholder: "Île-de-France" }),
          f("department", "Département / comté", "text", { placeholder: "Hauts-de-Seine" }),
          f("country", "Pays"),
        ],
      },
      {
        kind: "group", path: "links", title: "Liens",
        fields: [f("linkedin", "LinkedIn"), f("github", "GitHub"), f("website", "Site web")],
      },
    ],
  },
  {
    id: "education",
    label: "Formation",
    blocks: [
      {
        kind: "list", path: "education", itemLabel: "Formation", titleKey: "school", addLabel: "Ajouter une formation",
        fields: [
          f("school", "École"),
          f("schoolShort", "École (court)"),
          f("schoolAliases", "Autres noms de l'école dans les listes (ordre)", "tags", { placeholder: "Alpha Polytechnique, Alpha Paris" }),
          f("schoolExcludes", "Mots qui excluent une option d'école", "tags", { placeholder: "Lyon, Nantes" }),
          f("jointSchool", "École partenaire (double diplôme)"),
          f("jointSchoolAliases", "Autres noms de l'école partenaire", "tags", { placeholder: "Beta" }),
          f("jointField", "Spécialisation dans l'école partenaire", "text", { placeholder: "Finance" }),
          f("degree", "Diplôme"),
          f("degreePreferences", "Intitulés préférés dans les listes (ordre)", "tags", { placeholder: "BEng Hons, BEng, BSc Hons, BSc" }),
          f("officialTitle", "Intitulé officiel"),
          f("field", "Spécialité"),
          f("level", "Niveau", "text", { placeholder: "Bac+4" }),
          f("startDate", "Début", "text", { placeholder: "AAAA-MM" }),
          f("endDate", "Fin", "text", { placeholder: "AAAA-MM" }),
          f("expectedGraduation", "Diplôme prévu", "text", { placeholder: "AAAA-MM" }),
          f("inProgress", "En cours", "yesno"),
          f("currentYear", "Année en cours"),
          f("institutionType", "Type d'établissement", "text", { placeholder: "University / Polytechnic / Others" }),
          f("city", "Ville"),
          f("country", "Pays"),
          f("gpa", "Moyenne"),
          f("honors", "Mention"),
          f("series", "Série du bac (ancien système : S, ES, L)", "text", { placeholder: "S" }),
        ],
      },
    ],
  },
  {
    id: "experience",
    label: "Expériences",
    blocks: [
      {
        kind: "list", path: "experience", itemLabel: "Expérience", titleKey: "company", addLabel: "Ajouter une expérience",
        fields: [
          f("company", "Entreprise"),
          f("title", "Poste"),
          f("type", "Type", "text", { placeholder: "Internship" }),
          f("industry", "Secteur", "text", { placeholder: "Banking" }),
          f("priority", "Priorité dans les formulaires (1 = premier bloc, vide = après)", "number"),
          f("reasonForLeaving", "Raison du départ", "text", { placeholder: "End of internship" }),
          f("startDate", "Début", "text", { placeholder: "AAAA-MM" }),
          f("endDate", "Fin", "text", { placeholder: "AAAA-MM" }),
          f("current", "En cours", "yesno"),
          f("city", "Ville"),
          f("country", "Pays"),
          f("description", "Description", "textarea"),
        ],
      },
      {
        kind: "list", path: "activities", itemLabel: "Activité", titleKey: "organization", addLabel: "Ajouter une activité",
        fields: [
          f("organization", "Organisation"),
          f("role", "Rôle"),
          f("startDate", "Début", "text", { placeholder: "AAAA-MM" }),
          f("endDate", "Fin", "text", { placeholder: "AAAA-MM" }),
        ],
      },
    ],
  },
  {
    id: "languages",
    label: "Langues",
    blocks: [
      {
        kind: "list", path: "languages", itemLabel: "Langue", titleKey: "language", addLabel: "Ajouter une langue",
        fields: [f("language", "Langue"), f("level", "Niveau"), f("cefr", "Niveau CECRL", "text", { placeholder: "B2" })],
      },
      {
        kind: "list", path: "programming", itemLabel: "Langage informatique", titleKey: "language", addLabel: "Ajouter un langage",
        fields: [f("language", "Langage", "text", { placeholder: "Python" }), f("level", "Niveau", "text", { placeholder: "Advanced" })],
      },
      { kind: "tags", path: "skills", title: "Compétences", label: "Compétences", placeholder: "Python, Excel, ..." },
    ],
  },
  {
    id: "answers",
    label: "Réponses types",
    blocks: [
      {
        kind: "group", path: "diversity", title: "Diversité (questionnaires volontaires)",
        fields: [
          f("genderIdentity", "Identité de genre", "text", { placeholder: "Cisgender man" }),
          f("transgender", "Transgenre", "yesno"),
          f("sexualOrientation", "Orientation sexuelle", "text", { placeholder: "Heterosexual" }),
          f("pronouns", "Pronoms", "text", { placeholder: "He/Him" }),
          f("ethnicityPreferences", "Origine ethnique (ordre de préférence)", "tags", { placeholder: "White and Black Caribbean, White and Black, White" }),
          f("hispanicOrLatino", "Hispanique ou latino", "yesno"),
          f("militaryService", "Service militaire", "yesno"),
          f("disability", "Handicap", "yesno"),
        ],
      },
      {
        kind: "group", path: "answers", title: "Questions récurrentes",
        fields: [
          f("workAuthorizationEU", "Autorisé à travailler (UE)", "yesno"),
          f("workAuthorizationUK", "Autorisé à travailler (UK)", "yesno"),
          f("workAuthorizationSwitzerland", "Autorisé à travailler (Suisse)", "yesno"),
          f("workAuthorizationOther", "Autorisé à travailler (reste du monde)", "yesno"),
          f("workAuthorizationUS", "Autorisé à travailler (USA)", "yesno"),
          f("requiresSponsorshipEU", "Besoin d'un visa (UE)", "yesno"),
          f("requiresSponsorshipUK", "Besoin d'un visa (UK)", "yesno"),
          f("requiresSponsorshipSwitzerland", "Besoin d'un visa (Suisse)", "yesno"),
          f("requiresSponsorshipOther", "Besoin d'un visa (reste du monde)", "yesno"),
          f("requiresSponsorshipUS", "Besoin d'un visa (USA)", "yesno"),
          f("fullTimeAvailabilityStart", "Disponible pour un emploi à temps plein", "text", { placeholder: "AAAA-MM" }),
          f("availabilityStart", "Disponible pour le stage à partir de", "text", { placeholder: "AAAA-MM" }),
          f("availabilityEnd", "Disponible pour le stage jusqu'au", "text", { placeholder: "AAAA-MM-JJ" }),
          f("internshipDurationMonths", "Durée du stage (mois)", "number"),
          f("internshipFullTime", "Stage à temps plein", "yesno"),
          f("internshipWeekdays", "Jours disponibles pour le stage", "tags", { placeholder: "Monday, Tuesday, Wednesday, Thursday, Friday" }),
          f("internshipType", "Type de stage", "text", { placeholder: "Credit Bearing / Leave of Absence / Outside of School" }),
          f("desiredMonthlySalarySGD", "Salaire mensuel souhaité (SGD)", "number"),
          f("weeklyHours", "Disponibilité (heures par semaine)", "number"),
          f("willingToRelocate", "Prêt à déménager", "yesno"),
          f("selfFundRelocation", "Peut déménager sans aide financière", "yesno"),
          f("hasCampusAddress", "Adresse sur le campus", "yesno", { default: false }),
          f("startedUniversity", "Études supérieures commencées", "yesno"),
          f("consentAiRecording", "Accepte l'enregistrement IA des entretiens", "yesno"),
          f("consentMarketing", "Accepte les communications marketing", "yesno"),
          f("consentSms", "Accepte les notifications de candidature par SMS", "yesno"),
          f("acceptConsents", "Accepter tous les consentements (cases et questions)", "yesno"),
          f("knowsSomeoneAtCompany", "Connaît quelqu'un dans l'entreprise / référé par quelqu'un", "yesno", { default: false }),
          f("governmentOfficial", "Agent public ou personne politiquement exposée", "yesno", { default: false }),
          f("governmentEmployment", "Emploi civil ou militaire dans une administration", "yesno"),
          f("familyGovernmentOfficial", "Proche employé par une administration ou agent public", "yesno"),
          f("nonCompeteAgreement", "Accord de non-concurrence en cours", "yesno"),
          f("over18", "A au moins 18 ans", "yesno"),
          f("hasHighSchoolDiploma", "Diplôme secondaire obtenu", "yesno"),
          f("conflictsOfInterest", "Conflit d'intérêts avec l'entreprise", "yesno"),
          f("attendedCompanyEvent", "A participé à un événement de l'entreprise", "yesno", { default: false }),
          f("previouslyApplied", "A déjà candidaté ou passé un entretien dans l'entreprise", "yesno", { default: false }),
          f("registeredRepresentative", "Registered representative (FINRA)", "yesno", { default: false }),
          f("holdsUsStudentVisa", "Visa étudiant américain (OPT, CPT, F-1, J-1)", "yesno", { default: false }),
          f("canContactEmployer", "Les recruteurs peuvent contacter mes anciens employeurs", "yesno", { default: true }),
          f("spousePoliticalContributions", "Contributions politiques du conjoint (réponse explicite)", "yesno"),
          f("politicalContributions", "Dons ou bénévolat pour une campagne politique (toi ou ton conjoint)", "yesno", { default: false }),
          f("standardizedTests", "A passé le SAT, l'ACT ou un test américain", "yesno", { default: false }),
          f("outsideBusinessActivities", "Autres activités professionnelles en parallèle (conseil, conseil d'administration…)", "yesno"),
          f("interestedDepartments", "Métiers qui m'intéressent (mots-clés ; toutes les options qui en contiennent un sont cochées)", "tags", { placeholder: "Quant, Risk, Research" }),
          f("considersMasters", "Envisage un master après le diplôme actuel", "yesno"),
          f("studyingAdditionalDegree", "Prépare un autre diplôme en parallèle", "yesno", { default: false }),
          f("previousUniversityEducation", "Autre formation universitaire antérieure", "yesno", { default: false }),
          f("namePronunciation", "Prononciation du nom", "text", { placeholder: "WIL-yum pel-TYAY" }),
          f("officePreferences", "Bureaux ou villes préférés (dans l'ordre)", "tags", { placeholder: "London, Paris, New York" }),
          f("personalTrading", "Trading ou investissement personnel (portefeuille perso ou familial, compte de courtage) : faits", "textarea"),
          f("personalFacts", "Autres faits pour les réponses écrites (un par ligne ; la skill Claude les complète)", "textarea"),
          f("howDidYouHear", "Source de la candidature"),
          f("noticePeriod", "Préavis"),
        ],
      },
    ],
  },
];

const emptyValue = (type) => (type === "tags" ? [] : null);

// Fields with a `default` get it when the key is absent (profiles saved before the field existed).
// An explicit null stays null: it means "never answer".
function applyDefaults(group, fields) {
  for (const fl of fields) if ("default" in fl && !(fl.key in group)) group[fl.key] = fl.default;
  return group;
}

function emptyGroup(fields) {
  return Object.fromEntries(fields.map((fl) => [fl.key, "default" in fl ? fl.default : emptyValue(fl.type)]));
}

export function emptyItem(block) {
  return emptyGroup(block.fields);
}

export function emptyProfile() {
  const profile = {};
  for (const tab of TABS) {
    for (const block of tab.blocks) {
      if (block.kind === "group") profile[block.path] = emptyGroup(block.fields);
      else if (block.kind === "list" || block.kind === "tags") profile[block.path] = [];
    }
  }
  return profile;
}

const isObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

// Merge an arbitrary object (storage content or imported JSON) onto the schema.
// Unknown keys are kept (inside sections and at top level), except "_" comments and "documents"
// (PDFs live under their own storage key).
// Throws an Error with a French message when the shape is wrong.
export function normalizeProfile(input) {
  if (!isObject(input)) throw new Error("Le fichier ne contient pas un profil Candidat.");
  const profile = emptyProfile();
  for (const [key, value] of Object.entries(input)) {
    if (!key.startsWith("_") && key !== "documents" && !(key in profile)) profile[key] = value;
  }
  for (const tab of TABS) {
    for (const block of tab.blocks) {
      const value = input[block.path];
      if (value === undefined || value === null) continue;
      if (block.kind === "group") {
        if (!isObject(value)) throw new Error(`La section « ${block.title} » est invalide.`);
        profile[block.path] = { ...applyDefaults({ ...value }, block.fields) };
        for (const fl of block.fields) if (!(fl.key in profile[block.path])) profile[block.path][fl.key] = emptyValue(fl.type);
      } else if (block.kind === "list") {
        if (!Array.isArray(value) || !value.every(isObject)) throw new Error(`La liste « ${block.itemLabel} » est invalide.`);
        profile[block.path] = value.map((item) => ({ ...emptyItem(block), ...item }));
      } else {
        if (!Array.isArray(value)) throw new Error(`La liste « ${block.title} » est invalide.`);
        profile[block.path] = value.map(String);
      }
    }
  }
  return profile;
}

// LLM providers. The request adapters live in the background script (phase 3); this is only config.
export const PROVIDERS = {
  anthropic: { label: "Anthropic", defaultModel: "claude-haiku-5-5", host: "https://api.anthropic.com/*" },
  mistral: { label: "Mistral", defaultModel: "mistral-small-latest", host: "https://api.mistral.ai/*" },
};

export const DEFAULT_SETTINGS = {
  provider: "mistral",
  keys: { anthropic: "", mistral: "" },
  models: { anthropic: PROVIDERS.anthropic.defaultModel, mistral: PROVIDERS.mistral.defaultModel },
};

// Merge stored settings onto the defaults. Also migrates the phase 1 shape { apiKey, model } (Anthropic).
export function normalizeSettings(input) {
  const settings = structuredClone(DEFAULT_SETTINGS);
  if (!isObject(input)) return settings;
  if (typeof input.apiKey === "string" || typeof input.model === "string") {
    settings.provider = "anthropic";
    settings.keys.anthropic = String(input.apiKey ?? "");
    settings.models.anthropic = String(input.model || PROVIDERS.anthropic.defaultModel);
    return settings;
  }
  if (input.provider in PROVIDERS) settings.provider = input.provider;
  for (const id of Object.keys(PROVIDERS)) {
    if (typeof input.keys?.[id] === "string") settings.keys[id] = input.keys[id];
    if (typeof input.models?.[id] === "string" && input.models[id]) settings.models[id] = input.models[id];
  }
  return settings;
}

export const STORAGE_KEYS = { profile: "profile", settings: "settings", documents: "documents" };
