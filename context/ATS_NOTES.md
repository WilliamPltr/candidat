# Notes par portail (ATS)

Ces notes sont un point de départ. Les sélecteurs exacts doivent être vérifiés sur les fixtures réelles de `fixtures/` avant d'écrire un adaptateur : les portails changent leur DOM régulièrement.

## Interface commune des adaptateurs

```js
export default {
  id: "workday",
  matches(url, document) { /* bool */ },
  extractFields(root) { /* FieldDescriptor[] ou null pour utiliser l'extraction générique */ },
  knownMappings: { /* fieldId ou motif -> profileKey */ },
  async fillField(field, value) { /* null pour utiliser fill.js générique */ },
  getStepInfo(document) { /* { current, total } | null */ },
  observeStepChange(callback) { /* relance le remplissage quand l'étape change (SPA) */ }
};
```
Ordre de priorité : adaptateur spécifique, sinon `generic.js`.

## Greenhouse
- URL : `boards.greenhouse.io`, `job-boards.greenhouse.io`, ou iframe Greenhouse intégrée sur le site de l'entreprise.
- HTML assez standard, ids lisibles du type `first_name`, `last_name`, `email`, `phone`.
- Questions personnalisées en bas, souvent des selects.
- Bon premier adaptateur.

## Lever
- URL : `jobs.lever.co/<entreprise>/<id>/apply`.
- Souvent un seul champ "Full name" : concaténer prénom + nom.
- Liens dans des champs du type `urls[LinkedIn]`.
- Page unique, simple.

## Workday
- URL : `*.myworkdayjobs.com`, parfois `*.myworkdaysite.com`.
- Application React, multi-étapes (Mes informations, Mon expérience, Questions, Déclarations, Révision).
- Attributs `data-automation-id` stables : base principale pour `knownMappings`.
- Listes déroulantes custom (pas de `<select>`) : ouvrir, taper, attendre, cliquer l'option.
- Dates souvent en champs séparés mois / année.
- Sections répétables (Expérience, Formation) : cliquer "Ajouter" puis remplir le nouveau bloc.
- Upload du CV en début de parcours : Workday tente un parsing du CV qui pré-remplit (souvent mal). Prévoir de remplir APRÈS ce parsing et de corriger.
- Compte requis par entreprise : à créer à la main.
- C'est l'adaptateur le plus long. À faire en dernier.

## SmartRecruiters
- URL : `jobs.smartrecruiters.com`.
- Composants web avec Shadow DOM : l'extraction doit parcourir `element.shadowRoot` récursivement.

## iCIMS
- URL : `*.icims.com`.
- Formulaire dans une iframe : nécessite `allFrames: true` et la permission d'hôte correspondante.

## Oracle Recruiting Cloud / Taleo
- URL : `*.oraclecloud.com` (CandidateExperience), `*.taleo.net`.
- Taleo : ancien, pages lourdes, ids générés. Se reposer sur les libellés.

## SAP SuccessFactors
- URL contenant `successfactors`.
- Utilisé par plusieurs grands groupes européens. Formulaires longs, libellés exploitables.

## Welcome to the Jungle
- Formulaire de candidature intégré pour beaucoup d'entreprises françaises. Peu de champs, souvent CV + lettre + quelques questions.

## Portails maison des banques
- Structures variables. Passer par `generic.js` + LLM, puis créer un adaptateur si le portail revient souvent.
- Enregistrer une fixture à chaque nouveau portail rencontré.

## Détection (detect.js)
1. Correspondance d'URL (liste ci-dessus).
2. Sinon, signatures DOM (présence de `data-automation-id`, iframe greenhouse, etc.).
3. Sinon `generic`.
L'ATS détecté fait partie de la clé de cache.


## Recruitee — CM.com observé le 25 octobre 2026

Le bouton Apply de la fiche est une entrée hors formulaire ; attendre l’hydratation et la présence des champs avant le relevé. Le bouton final Send reste interdit au pilote. Indicatif téléphonique sous un bouton à liste, upload CV, questions ouvertes et évaluations de langues à cases. « Proficiency in the English language » nomme la langue ; le code C1 explicite doit primer sur B2 - Advanced. Les langues absentes du profil restent inconnues. Capture et résultats dans le journal d’enrichissement.

## Teamtailor — Deezer observé le 25 octobre 2026

Apply for this job ouvre un formulaire en overlay. Des labels portent une étoile et un span sr-only Required sans input.required. Le CV apparaît après initialisation du composant ; son FileList peut être vidé après traitement. Le widget expose une référence distante et un nom de fichier dans les cibles upload-preview ; ces deux éléments, non marqués supprimés, permettent la relecture sans réupload. Le masque téléphonique peut convertir 06… en +33 6… : comparer avec l’indicatif du profil. Les motivations et contacts futurs facultatifs ne sont pas des réponses automatiques obligatoires. Aucun envoi final lors du test.
