# Feuille de route

Une phase à la fois. Une phase est terminée quand tous ses critères sont validés manuellement dans Firefox. Cocher et noter les écarts ici.

## Phase 0 : squelette
- [x] `package.json` avec scripts `dev`, `lint`, `build`, `test`
- [x] `manifest.json` conforme à ARCHITECTURE.md
- [x] `npm run dev` ouvre Firefox avec l'extension chargée
- [x] `web-ext lint` sans erreur (0 erreur, 0 avertissement)
Critère : l'icône apparaît, le popup s'ouvre. Validé manuellement dans Firefox.
Écarts : `--ignore-files` ajouté à lint/build pour exclure `context/`, `fixtures/`, `tests/`. `npm test` contient un test de fumée du manifest. `data_collection_permissions` absent du manifest (notice web-ext, pas une erreur). Icônes 48/96 originales en pixel art, générées une fois.

## Phase 1 : profil + design
- [x] `src/shared/retro.css` avec tous les tokens et composants de DESIGN.md
- [x] Police pixel embarquée dans `assets/fonts/`
- [x] Page d'options : édition du profil par sections, import/export JSON, saisie de la clé API
- [x] Popup au design rétro, bouton "Remplir" (sans effet pour l'instant)
Critère : le profil survit à un redémarrage de Firefox ; le rendu correspond à `design-preview.html`.
Validé manuellement dans Firefox (persistance du profil, de la clé API et du CV après redémarrage).
Écarts : Pixelify Sans est une police variable, deux fichiers `.woff2` (latin, latin-ext) couvrent les graisses 400 à 600. Les PDF (CV, lettre) sont stockés à part sous la clé `documents` et ne font pas partie du JSON exporté. L'import ignore les clés inconnues de premier niveau (`_comment`, `documents`). Fournisseur LLM configurable (Mistral par défaut, `mistral-small-latest`, ou Anthropic `claude-haiku-5-5`), clé et modèle mémorisés par fournisseur, `api.mistral.ai` ajouté aux `host_permissions`. `npm run dev` utilise un profil Firefox permanent (`~/.candidat-firefox-profile`, hors dépôt) : sans lui, `web-ext run` repart d'un profil vierge et le stockage est perdu à chaque lancement. Les cases de fermeture/réduction des barres de titre sont décoratives. Le fond « bureau » et la fenêtre « Mémoire des formulaires » arrivent avec la phase 3 pour cette dernière.

## Phase 2 : remplissage générique sans IA
- [x] `extract.js` : FieldDescriptor pour inputs, textarea, select, radio, checkbox, y compris dans les Shadow DOM ouverts
- [x] `rules.js` : dictionnaire FR/EN pour au moins 40 libellés courants
- [x] `fill.js` : setter natif + événements, selects natifs, ne pas écraser les champs remplis
- [x] Surlignage par statut
Critère : sur un formulaire HTML simple et sur Lever, prénom, nom, email, téléphone, école, LinkedIn sont remplis.
Statut : validée manuellement le 2026-10-24 dans Firefox sur Morgan Stanley Campus (tal.net), de « Personal Details » à « Self Identification » (6 étapes, CV compris), et sur Lever (Palantir). `npm test` : 30 tests, dont 5 sur des pages réelles enregistrées dans `fixtures/`.
Écarts : le content script est chargé par `import()` dynamique depuis une fonction injectée avec `scripting.executeScript` (Firefox ne charge pas de module via `files`), d'où `web_accessible_resources` dans le manifest et un avertissement web-ext `UNSAFE_VAR_ASSIGNMENT` sur cet `import()`. Le profil est lu par le background et passé au content script. Pas encore de détection d'ATS : le popup affiche « Générique ». Les checkbox, combobox et fichiers ne sont pas remplis (phases 4 et 5). Un champ déjà rempli est compté à part (« déjà rempli, laissé tel quel »). Corrections issues des fixtures : libellé des questions radio/select lu dans le bloc au-dessus (limite 300 caractères), placeholders génériques ignorés, `✱` retiré, exclusion des libellés secondaires (secondary/home/work…), indicatif téléphonique distinct du téléphone, blocs `Instance 2+` ignorés, année/mois de diplôme pour les listes. Ajout : lien « Enregistrer la page » du popup (snapshot nettoyé : sans scripts, styles, valeurs saisies ni jetons, shadow DOM inclus) qui télécharge dans `fixtures/` (`npm run dev` règle le dossier de téléchargement du profil de dev sur `fixtures/`, permission `downloads`), et suggestion d'enregistrer la page quand plus de 40 % des champs sont non reconnus ou à vérifier. Saisie touche par touche (keydown/keypress/beforeinput/input/keyup, 4 ms par caractère, collage au-delà de 80 caractères) puis vrai `blur`. Après une liste dont dépend une liste encore vide ou désactivée (pays -> état), attente que cette liste reçoive ses options ou soit activée (jusqu'à 6 s après un pays ou une région, 1,2 s sinon ; les re-rendus d'autres widgets comme Select2 ne comptent pas), puis relecture du formulaire. Vérification finale : un champ que la page a vidé après coup (liste rechargée après le code postal) est rempli une seconde fois, une seule, avec les options fraîches. Après un pays, une liste de type région déjà remplie (liste mondiale) est aussi attendue jusqu'à ce que la page la remplace (Morgan Stanley : AJAX de 0,8 à 2,2 s, puis fondu du champ). La surveillance des valeurs perdues tourne 5 s en arrière-plan après le remplissage, sans bloquer le popup. Outils de diagnostic : `npm run dev:debug` (Firefox pilotable en WebDriver BiDi sur le port 9222), `node scripts/bidi.js tabs|eval`, `scripts/debug/trace-select.js` (journal des changements d'une liste et des écritures faites par la page), `npm run watch` (enregistreur continu : réinstallé sur chaque page, journal JSONL dans `~/.candidat-debug/logs/`, hors dépôt ; textes saisis jamais enregistrés, seulement leur longueur ; `bidi.js` passe par lui pendant qu'il tourne). Déclarations (questions à choix uniquement) : liens avec un employé ou un agent public, référé par quelqu'un, registered representative, visa étudiant US → Non via le profil (`knowsSomeoneAtCompany`, `governmentOfficial`, `registeredRepresentative`, `holdsUsStudentVisa`), questions de suivi → N/A ; « previously employed by X » comparé aux expériences. Blocs répétés de langues (`Language/Proficiency Instance N` → `languages[N-1]`), nombre de langues, niveaux convertis (CECRL). Zone du poste choisie dans le popup ou détectée, mémorisée par site pour les étapes suivantes. Relecture du formulaire quand une réponse fait apparaître des champs. Option la plus courte préférée quand plusieurs contiennent les mêmes mots. Sources de candidature (principale et secondaire) : liste de préférence (site carrière de l'entreprise, site internet, job board, LinkedIn), jamais une source traçable (événement, salon, cooptation, ambassadeur, recruteur…). Niveau de langue : le CECRL décide (B2 → Intermediate). Valeurs par défaut (Non) pour les déclarations, appliquées aux profils enregistrés avant leur ajout. Seconde passe après le remplissage pour les blocs apparus en fondu et pour les listes encore vides au moment du choix. Dates en plusieurs listes dans un fieldset (« Start Date » : Month / Year) : libellé composé « Start Date (Month) », étoile du legend prise en compte, année préremplie par la page ignorée si le mois est vide ; les legends ne servent plus de section aux champs suivants. Niveau d'études (Undergraduate/Graduate), type de diplôme (Bachelor of Science → BSc / BS), GPA (« 4.0 / 4.0 » → « GPA 4.0 /4 »), diplôme Expected/Obtained, autre diplôme en cours et formation universitaire antérieure → Non. Double diplôme : `education[0].jointSchool` (école partenaire) remplit le 2e bloc de formation quand `answers.studyingAdditionalDegree` vaut true ; les répétitions d'un champ de formation ou d'expérience comptent comme des instances (2e « University/School » sans numéro = bloc 2) ; « Location of Study » = pays de la formation. `degreePreferences` : ordre de préférence des intitulés dans les listes (BEng Hons > BEng > BSc Hons > BSc). Questionnaires de diversité : section `diversity` du profil (identité de genre, orientation, pronoms, origine ethnique par ordre de préférence avec équivalents UK/US, hispanique, service militaire, handicap ; null = laissé à l'utilisateur). Listes à préférence ordonnée en correspondance stricte (pas de « Black » pour « White and Black »). Liste remplacée par un nouvel élément `<select>` (Morgan Stanley « Secondary Source ») : retrouvée par id/nom, attendue jusqu'à ce que le nouvel élément ait ses options. Région et département ajoutés au profil (`address.region`, `address.department`), le département sert de repli dans les listes. Question « campus address » : `answers.hasCampusAddress`. `npm run analyze` liste, pour chaque fixture, les données absentes du profil, les champs non reconnus et les choix impossibles ; les snapshots embarquent le rapport du dernier remplissage (libellés et statuts, sans valeurs). Réponses par zone (`workAuthorization*` et `requiresSponsorship*` pour EU/UK/Switzerland/US) : une question générique prend la réponse commune, sinon celle de la zone du poste lue dans la page (statut « À vérifier »). Nouvelles clés : civilité, deuxième prénom, études commencées, consentement à l'enregistrement IA, prononciation du nom. Les clés inconnues de premier niveau (ex. `answerBank`) sont conservées à l'import. Champs obligatoires vs facultatifs : un facultatif non reconnu est ignoré (sans repère, hors compteurs), un obligatoire non reconnu est marqué « À compléter » ; `npm run analyze` liste d'abord les obligatoires. Un champ masqué pendant le remplissage (bloc conditionnel) est sauté. Cases à cocher groupées (même `name`) traitées comme une question à choix multiples (langues du profil cochées) ; une case isolée n'est cochée que si c'est un consentement et que `answers.acceptConsents` vaut true (réglage choisi : tout accepter) ; rien n'est jamais décoché. « Current location » rempli « Ville, Pays » en « À vérifier ». Listes de pays reconnues par leurs options (Morgan Stanley « Location », Select2). Les dates sans format détectable sont remplies en JJ/MM/AAAA ou MM/AAAA et passent en « À vérifier ». Repris du remplissage de Bitwarden (code GPL lu, idées réécrites) : libellés trouvés sans `<label for>` (texte collé au champ, `<dt>`/`<dd>`, cellule de gauche ou en-tête de colonne d'un tableau, `label[for]` pointant sur le `name`, texte après une case à cocher), arrêt de la recherche du libellé au premier bloc qui contient un autre champ, repli sur les mots de l'`id`, du `name` ou du `data-automation-id` quand le libellé ne dit rien, éditeurs de texte riche (`contenteditable`) remplis comme des zones de texte. Non repris : leurs règles de visibilité (elles masqueraient les `<select>` cachés par Select2) et le clic avant saisie.

## Rangement : pilotes de widgets (2026-10-25)
Le code d'écriture de `fill.js` est découpé en un pilote par widget dans `src/content/drivers/` (texte, `<select>` natif, Select2, combobox, bouton-liste, radio, cases, fichier), tous avec le même contrat `detect / read / options / write / verify` (+ `retry`). Toute écriture est relue : une valeur que la page n'a pas gardée n'est plus comptée comme remplie (`entry.unverified`, champ « À vérifier », surveillance de 5 s maintenue). La trace du recorder indique le pilote et le résultat de chaque étape (`kept` / `unverified` / `none`). Comportement inchangé pour le reste : 64 tests d'avant toujours verts, 9 tests de pilotes ajoutés. Voir ARCHITECTURE.md, « Pilotes de widgets ».

## Phase 3 : cache + LLM
- [ ] `llm.js` : un seul appel groupé par page, JSON validé, gestion des erreurs (clé invalide, réseau, quota)
- [ ] `cache.js` : écriture après résolution, lecture en priorité
- [ ] "Retenir cette correction" dans l'overlay
- [ ] Page d'options : fenêtre "Mémoire des formulaires"
Critère : deuxième passage sur le même formulaire = zéro appel API (vérifier dans la console du background).

## Phase 4 : overlay + adaptateurs simples
- [ ] Overlay flottant dans un Shadow DOM, déplaçable
- [ ] Adaptateurs Greenhouse et Lever
- [ ] Upload du CV via DataTransfer (avancé pendant la phase 2 : CV et lettre reconnus par le libellé du champ fichier, PDF stocké injecté via `File` + `DataTransfer` ; validé seulement sur Morgan Stanley, champ `<input type=file>` natif)
Critère : une candidature Greenhouse complète remplie à plus de 90 %, il ne reste qu'à relire.

## Phase 5 : Workday
- [ ] Détection des étapes et relance à chaque étape
- [ ] Combobox custom
- [ ] Sections répétables (Expérience, Formation)
- [ ] Dates mois/année
Critère : une candidature Workday complète en moins de 3 minutes, relecture comprise.

## Phase 6 : questions ouvertes
- [ ] Détection des questions de motivation
- [ ] Brouillon LLM avec le contexte du poste (titre et description extraits de la page)
- [ ] Toujours en statut "À vérifier", jamais en cache
Critère : brouillons pertinents, à retoucher, jamais insérés sans repère.

## Phase 7 : confort
- [ ] Autres adaptateurs selon les portails rencontrés (SmartRecruiters, iCIMS, SuccessFactors, Oracle)
- [ ] Journal local des candidatures remplies (entreprise, poste, date, URL)
- [ ] Signature "unlisted" sur addons.mozilla.org pour une installation permanente

## Phase 8 : comptes candidat et mots de passe
Demandée le 2026-10-24 : beaucoup de portails (BNP Paribas, tal.net, Workday) imposent un compte par entreprise.
- [ ] Coffre local des identifiants par site (`bwelcome.hr.bnpparibas`, `rothschildandco.tal.net`…), chiffré avec un mot de passe maître (WebCrypto : PBKDF2 + AES-GCM), jamais dans git, jamais envoyé au LLM
- [ ] Création de compte : mot de passe fort généré, enregistré dans le coffre avant d'être saisi, champs « mot de passe » et « confirmation » remplis à l'identique
- [ ] Connexion : identifiant et mot de passe du site remplis, jamais le bouton « Se connecter » cliqué
- [ ] Fenêtre « Comptes » dans les options : liste des sites, copie, suppression, export chiffré
- [ ] Alternative à évaluer d'abord : laisser ces champs au gestionnaire de mots de passe de Firefox ou à Bitwarden, qui chiffrent et synchronisent déjà
Critère : un compte créé sur un portail, puis une reconnexion remplie sans retaper le mot de passe.
