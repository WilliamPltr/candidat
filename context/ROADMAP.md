# Feuille de route

Une phase à la fois. Une phase est terminée quand tous ses critères sont validés manuellement dans Firefox. Cocher et noter les écarts ici.

État revu le 2026-10-25 : phases 0 à 2 validées ; phase 3 non commencée. Des fonctionnalités des phases 4 et 5 ont été avancées dans le moteur générique, sans adaptateurs dédiés. Les cases cochées de ces phases indiquent les fonctionnalités présentes, pas la validation de leur critère global. Voir `AUDIT.md` pour les mesures et limites actuelles.

Vérification actuelle du lint : 0 erreur, 1 avertissement sur l’import dynamique (`UNSAFE_VAR_ASSIGNMENT`, documenté ci-dessous), 1 notice sur `data_collection_permissions`. Le résultat sans avertissement de la phase 0 est historique.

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
Écarts : Pixelify Sans est une police variable, deux fichiers `.woff2` (latin, latin-ext) couvrent les graisses 400 à 600. Les PDF (CV, lettre) sont stockés à part sous la clé `documents` et ne font pas partie du JSON exporté. L'import retire `_comment` et `documents`, et conserve les autres clés de premier niveau (dont `answerBank`). Fournisseur LLM configurable (Mistral par défaut, `mistral-small-latest`, ou Anthropic `claude-haiku-5-5`), clé et modèle mémorisés par fournisseur, `api.mistral.ai` ajouté aux `host_permissions`. `npm run dev` utilise un profil Firefox permanent (`~/.candidat-firefox-profile`, hors dépôt) : sans lui, `web-ext run` repart d'un profil vierge et le stockage est perdu à chaque lancement. Les cases de fermeture/réduction des barres de titre sont décoratives. Le fond « bureau » et la fenêtre « Mémoire des formulaires » arrivent avec la phase 3 pour cette dernière.

## Phase 2 : remplissage générique sans IA
- [x] `extract.js` : FieldDescriptor pour inputs, textarea, select, radio, checkbox, y compris dans les Shadow DOM ouverts
- [x] `rules.js` : dictionnaire FR/EN pour au moins 40 libellés courants
- [x] `fill.js` : setter natif + événements, selects natifs ; corriger uniquement les valeurs différentes issues directement du profil, préserver les réponses déduites déjà présentes
- [x] Surlignage par statut
Critère : sur un formulaire HTML simple et sur Lever, prénom, nom, email, téléphone, école, LinkedIn sont remplis.
Statut : validée manuellement le 2026-10-24 dans Firefox sur Morgan Stanley Campus (tal.net), de « Personal Details » à « Self Identification » (6 étapes, CV compris), et sur Lever (Palantir). `npm test` : 30 tests, dont 5 sur des pages réelles enregistrées dans `fixtures/`.
Écarts : le content script est chargé par `import()` dynamique depuis une fonction injectée avec `scripting.executeScript` (Firefox ne charge pas de module via `files`), d'où `web_accessible_resources` dans le manifest et un avertissement web-ext `UNSAFE_VAR_ASSIGNMENT` sur cet `import()`. Le profil est lu par le background et passé au content script. Pas encore de détection d'ATS : le popup affiche « Générique ». À cette première validation, les checkbox, combobox et fichiers n’étaient pas remplis ; ils ont été ajoutés ensuite (voir les ajouts ci-dessous et les phases 4 et 5). Un champ déjà rempli est compté à part (« déjà rempli, laissé tel quel »). Corrections issues des fixtures : libellé des questions radio/select lu dans le bloc au-dessus (limite 300 caractères), placeholders génériques ignorés, `✱` retiré, exclusion des libellés secondaires (secondary/home/work…), indicatif téléphonique distinct du téléphone, blocs `Instance 2+` ignorés, année/mois de diplôme pour les listes. Ajout : lien « Enregistrer la page » du popup (snapshot nettoyé : sans scripts, styles, valeurs saisies ni jetons, shadow DOM inclus) qui télécharge dans `fixtures/` (`npm run dev` règle le dossier de téléchargement du profil de dev sur `fixtures/`, permission `downloads`), et suggestion d'enregistrer la page quand plus de 40 % des champs sont non reconnus ou à vérifier. Saisie touche par touche (keydown/keypress/beforeinput/input/keyup, 4 ms par caractère, collage au-delà de 80 caractères) puis vrai `blur`. Après une liste dont dépend une liste encore vide ou désactivée (pays -> état), attente que cette liste reçoive ses options ou soit activée (jusqu'à 6 s après un pays ou une région, 1,2 s sinon ; les re-rendus d'autres widgets comme Select2 ne comptent pas), puis relecture du formulaire. Vérification finale : un champ que la page a vidé après coup (liste rechargée après le code postal) est rempli une seconde fois, une seule, avec les options fraîches. Après un pays, une liste de type région déjà remplie (liste mondiale) est aussi attendue jusqu'à ce que la page la remplace (Morgan Stanley : AJAX de 0,8 à 2,2 s, puis fondu du champ). La surveillance des valeurs perdues tourne 5 s en arrière-plan après le remplissage, sans bloquer le popup. Outils de diagnostic : `npm run dev:debug` (Firefox pilotable en WebDriver BiDi sur le port 9222), `node scripts/bidi.js tabs|eval`, `scripts/debug/trace-select.js` (journal des changements d'une liste et des écritures faites par la page), `npm run watch` (enregistreur continu : réinstallé sur chaque page, journal JSONL dans `~/.candidat-debug/logs/`, hors dépôt ; textes saisis jamais enregistrés, seulement leur longueur ; `bidi.js` passe par lui pendant qu'il tourne). Déclarations (questions à choix uniquement) : liens avec un employé ou un agent public, référé par quelqu'un, registered representative, visa étudiant US → Non via le profil (`knowsSomeoneAtCompany`, `governmentOfficial`, `registeredRepresentative`, `holdsUsStudentVisa`), questions de suivi → N/A ; « previously employed by X » comparé aux expériences. Blocs répétés de langues (`Language/Proficiency Instance N` → `languages[N-1]`), nombre de langues, niveaux convertis (CECRL). Zone du poste choisie dans le popup ou détectée, mémorisée par site pour les étapes suivantes. Relecture du formulaire quand une réponse fait apparaître des champs. Option la plus courte préférée quand plusieurs contiennent les mêmes mots. Sources de candidature (principale et secondaire) : liste de préférence (site carrière de l'entreprise, site internet, job board, LinkedIn), jamais une source traçable (événement, salon, cooptation, ambassadeur, recruteur…). Niveau de langue : le CECRL décide (B2 → Intermediate). Valeurs par défaut (Non) pour les déclarations, appliquées aux profils enregistrés avant leur ajout. Seconde passe après le remplissage pour les blocs apparus en fondu et pour les listes encore vides au moment du choix. Dates en plusieurs listes dans un fieldset (« Start Date » : Month / Year) : libellé composé « Start Date (Month) », étoile du legend prise en compte, année préremplie par la page ignorée si le mois est vide ; les legends ne servent plus de section aux champs suivants. Niveau d'études (Undergraduate/Graduate), type de diplôme (Bachelor of Science → BSc / BS), GPA (« 4.0 / 4.0 » → « GPA 4.0 /4 »), diplôme Expected/Obtained, autre diplôme en cours et formation universitaire antérieure → Non. Double diplôme : `education[0].jointSchool` (école partenaire) remplit le 2e bloc de formation quand `answers.studyingAdditionalDegree` vaut true ; les répétitions d'un champ de formation ou d'expérience comptent comme des instances (2e « University/School » sans numéro = bloc 2) ; « Location of Study » = pays de la formation. `degreePreferences` : ordre de préférence des intitulés dans les listes (BEng Hons > BEng > BSc Hons > BSc). Questionnaires de diversité : section `diversity` du profil (identité de genre, orientation, pronoms, origine ethnique par ordre de préférence avec équivalents UK/US, hispanique, service militaire, handicap ; null = laissé à l'utilisateur). Listes à préférence ordonnée en correspondance stricte (pas de « Black » pour « White and Black »). Liste remplacée par un nouvel élément `<select>` (Morgan Stanley « Secondary Source ») : retrouvée par id/nom, attendue jusqu'à ce que le nouvel élément ait ses options. Région et département ajoutés au profil (`address.region`, `address.department`), le département sert de repli dans les listes. Question « campus address » : `answers.hasCampusAddress`. `npm run analyze` liste, pour chaque fixture, les données absentes du profil, les champs non reconnus et les choix impossibles ; les snapshots embarquent le rapport du dernier remplissage (libellés et statuts, sans valeurs). Réponses par zone (`workAuthorization*` et `requiresSponsorship*` pour EU/UK/Switzerland/US) : une question générique prend la réponse commune, sinon celle de la zone du poste lue dans la page (statut « À vérifier »). Nouvelles clés : civilité, deuxième prénom, études commencées, consentement à l'enregistrement IA, prononciation du nom. Les clés inconnues de premier niveau (ex. `answerBank`) sont conservées à l'import. Champs obligatoires vs facultatifs : un facultatif non reconnu est ignoré (sans repère, hors compteurs), un obligatoire non reconnu est marqué « À compléter » ; `npm run analyze` liste d'abord les obligatoires. Un champ masqué pendant le remplissage (bloc conditionnel) est sauté. Cases à cocher groupées (même `name`) traitées comme une question à choix multiples (langues du profil cochées) ; une case isolée n'est cochée que si c'est un consentement et que `answers.acceptConsents` vaut true (réglage choisi : tout accepter) ; rien n'est jamais décoché. « Current location » rempli « Ville, Pays » en « À vérifier ». Listes de pays reconnues par leurs options (Morgan Stanley « Location », Select2). Les dates sans format détectable sont remplies en JJ/MM/AAAA ou MM/AAAA et passent en « À vérifier ». Repris du remplissage de Bitwarden (code GPL lu, idées réécrites) : libellés trouvés sans `<label for>` (texte collé au champ, `<dt>`/`<dd>`, cellule de gauche ou en-tête de colonne d'un tableau, `label[for]` pointant sur le `name`, texte après une case à cocher), arrêt de la recherche du libellé au premier bloc qui contient un autre champ, repli sur les mots de l'`id`, du `name` ou du `data-automation-id` quand le libellé ne dit rien, éditeurs de texte riche (`contenteditable`) remplis comme des zones de texte. Non repris : leurs règles de visibilité (elles masqueraient les `<select>` cachés par Select2) et le clic avant saisie.

## Rangement : pilotes de widgets (2026-10-25)
Le code d'écriture de `fill.js` est découpé en un pilote par widget dans `src/content/drivers/` (texte, `<select>` natif, Select2, combobox, bouton-liste, radio, cases, fichier), tous avec le même contrat `detect / read / options / write / verify` (+ `retry`). Toute écriture est relue : une valeur que la page n'a pas gardée n'est plus comptée comme remplie (`entry.unverified`, champ « À vérifier », surveillance de 5 s maintenue). La trace du recorder indique le pilote et le résultat de chaque étape (`kept` / `unverified` / `none`). Comportement inchangé pour le reste : 64 tests d'avant toujours verts, 9 tests de pilotes ajoutés. Voir ARCHITECTURE.md, « Pilotes de widgets ».

## Phase 3 : cache + LLM
- [x] `llm.js` : un seul appel groupé par page, JSON validé, gestion des erreurs (clé invalide, réseau, quota) (2026-11-28 : `background/llm.js`, Anthropic `claude-haiku-5-5` effort bas ou Mistral ; seulement les questions sans règle ni mémoire ; réponses en statut « IA »)
- [x] `cache.js` : écriture après résolution, lecture en priorité (écart : cache des questions posées au LLM dans `llmCache` (`llm.js`), et mémoire des réponses `answerMemory` (`shared/memory.js`) consultée après les règles, pas avant : une règle du profil reste prioritaire, sauf correction faite sur le même site)
- [x] "Retenir cette correction" dans l'overlay (écart : sans overlay, l'apprentissage est automatique après « Remplir » : réponses tapées à la main, corrections d'un champ rempli, confirmation au passage à l'étape suivante ; plus le lien « Retenir cette page » du popup)
- [x] Page d'options : fenêtre "Mémoire des formulaires" (« Mémoire des réponses » : chercher, oublier, exporter, importer, tout effacer)
Critère : deuxième passage sur le même formulaire = zéro appel API (vérifié par `tests/llm.test.js` ; à confirmer en vrai avec une clé).

Ajouts du 2026-11-28 : filtres des widgets parasites (cookies, chats, captchas, cartes), vetos de règles (contacts d'un tiers, entreprise, naissance, autre sujet), entreprise de la page, tranches numériques, formulaires dans un cadre, « Champ suivant », profil complété depuis le CV.

## Phase 4 : overlay + adaptateurs simples
- [ ] Overlay flottant dans un Shadow DOM, déplaçable
- [ ] Adaptateurs Greenhouse et Lever
- [x] Upload du CV via DataTransfer (avancé pendant la phase 2 : CV et lettre reconnus par le libellé du champ fichier, PDF stocké injecté via `File` + `DataTransfer` ; validé seulement sur Morgan Stanley, champ `<input type=file>` natif)
Critère : une candidature Greenhouse complète remplie à plus de 90 %, il ne reste qu'à relire.

## Phase 5 : Workday
- [ ] Détection des étapes et relance à chaque étape
- [x] Combobox custom (pilotes génériques, dont recherche Workday validée par Entrée)
- [x] Sections répétables (Expérience, Formation ; école partenaire du double diplôme et liens inclus)
- [x] Dates mois/année (champs et listes séparés, comparaison numérique des mois)
Critère : une candidature Workday complète en moins de 3 minutes, relecture comprise.
Statut : partiellement implémentée. Le test en direct Blackstone consigné dans `TEST_PORTALS.md` rapporte 52 champs remplis en 27 s et 8 blocs ajoutés. Le parcours complet avec relecture et la relance automatique entre étapes ne sont pas validés ; la phase reste ouverte.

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

## Fiabilité et audit (2026-10-25)
- [x] Une exception pendant la vérification d’un pilote laisse la valeur écrite en statut « À vérifier », sans nouveau clic ni nouvelle écriture. Elle ne compte plus comme un succès.
- [x] Tests de régression : exception synchrone, promesse rejetée, compteurs et repère visuel du formulaire.
- [x] Analyse des 7 captures locales et inspection en lecture seule de 3 formulaires ouverts (voir `AUDIT.md`).
- [x] Corriger la confusion entre « Date Degree Obtained » (mois/année) et le statut Expected/Obtained ; régressions FR/EN et scénario commun aux navigateurs.
- [ ] Vérifier en direct la visibilité des suivis conditionnels avant de traiter les champs signalés dans les anciennes captures comme des réponses manquantes.

## Banc de tests Chromium (2026-10-25)
Décision de l'utilisateur : tester les portails en autonomie, connexions et étapes intermédiaires comprises, sans envoi définitif. Le moteur reste partagé avec Firefox ; les helpers de navigation appartiennent au pilote de test.
- [x] Paquet Chromium généré séparément, API `browser.*` conservée, manifeste Firefox inchangé.
- [x] Profil Chromium dédié et persistant, inspection, remplissage et captures nettoyées.
- [x] Helpers de connexion et de navigation intermédiaire ; arrêt sur relecture finale et actions finales explicites.
- [x] Tests navigateur locaux : extension réelle, upload, connexion, étape suivante, refus d'envoi et cookie persistant.
- [x] Essais sur des formulaires publics Greenhouse et Workable avec profil fictif (résultats dans `TEST_PORTALS.md`).
- [x] Parcours de connexion et multi-étapes sur des portails réels avec comptes fictifs : Ardian jusqu’à Review, Barclays et Taleo sur plusieurs étapes ; blocages documentés. SSO et authentification supplémentaire restent à étendre.
- [ ] Campagnes reproductibles sur davantage de portails, avec fixtures nettoyées et règles de non-régression.
Le garde-fou de navigation est conservateur et fondé sur les libellés et les titres : examiner chaque étape et ajouter un parcours spécifique quand sa signification est ambiguë. La reprise automatique de la phase 5 dans l'extension n'est pas implémentée par ce pilote.

## Campagne du 25 octobre : acquis et suites

Voir `CAMPAIGN_2026-10-25.md` pour les mesures et interventions du pilote. Les comptes locaux de test ne constituent pas le coffre chiffré de la phase 8 : cette fonctionnalité produit reste à faire.

- [x] Contrôle de valeur conservée : champs retirés, combobox fermée sans sélection, tag incorrect après Entrée, liste Workday polluée par les tags d’autres questions.
- [x] Date/statut du diplôme, années accessibles, langues répétées, menus hiérarchiques, uploads groupés, catalogues legacy laissés à vérifier.
- [x] Iframe explicitement ciblée ; choix de zone manuel distingué du dernier choix automatique.
- [x] Scénario Chromium/Firefox réel partagé avec profil synthétique et aucune soumission.
- [ ] Pilote de catalogues Taleo réutilisable ; gestion complète des widgets d’import Avature.
- [ ] Mesure de couverture par question et validation serveur, avec conservation des détails « à vérifier » entre les passes.
- [ ] Refaire la formation Morgan Stanley en direct après franchissement d’une porte de consentement dont le bouton Submit reste ambigu.
- [ ] Étendre la validation Firefox aux portails réels authentifiés ; seul le scénario local partagé est automatisé à ce stade.


### Acquis de la reprise et suites identifiées

- [x] Relectures finales Oracle, Macquarie, Barclays et Blackstone atteintes sans soumission ; EY brouillon conservé après reconnexion.
- [x] Pickers readonly et surrogate required ; radios natives correctement nommées ; langues non numérotées et ancrage des expériences importées.
- [x] Consentement futures offres séparé ; garde No remote-only ; source universitaire non inventée ; catégorie/intitulé de diplôme distincts.
- [x] Dates de précision mois : conserver durablement le besoin de relecture quand un jour a été ajouté pour le format du portail, sans réécriture répétée. La précision réelle demeure à fournir dans le profil.
- [x] Comparaison stricte des spécialités de catalogue, équivalences générales restant À vérifier, y compris après recherche ; validation EY et tests communs Chromium/Firefox.
- [ ] Enrichir les équivalences de niveaux et les alias explicites des catalogues sans inventer une spécialité.
- [ ] Ajouter les lignes répétées SuccessFactors automatiquement ; extension des widgets SmartRecruiters à leurs titres de composants.
- [ ] Reprendre les parcours bloqués uniquement quand un accès ou choix cohérent est disponible : DataDome/403, récupération iCIMS, options de mobilité Cornerstone.

Voir [journal et résultats vérifiés](CAMPAIGN_2026-10-25.md). Dernière suite : 159 tests unitaires, Chromium 6, Firefox 15 champs.


### Perfectionnement après le bilan statistique

- [x] Empêcher Entrée de choisir un résultat React non correspondant ; cas Xantium reproduit puis corrigé.
- [x] Reconnaître la question de diplôme avant de normaliser la partie Year/Month/Day.
- [x] Lire les titres de composants pour les uploads Shadow DOM ; séparer Resume et l’import facultatif.
- [x] Ne jamais substituer le CV à un relevé de notes ou document d’identité.
- [x] Refuser l’ancienne zone automatique pour une offre multi-régions ; utiliser un bureau explicitement choisi pour désambiguïser.

Validation : 169 tests unitaires ; Chromium et Firefox réussis. Deux nouveaux employeurs testés : Xantium et Point72 ; limites et résultats dans le journal. Les comptes et parcours réels Firefox restent à couvrir.


### Enrichissement après nouveaux portails

- [x] Disponibilité de stage structurée : fin, temps plein, jours, type ; ne pas déduire une convention ou présence sur site de ces seules données.
- [x] Salaire mensuel souhaité SGD distinct de l’actuel, de l’annuel et des autres devises.
- [x] Besoin de visa distinct de citoyenneté/résidence ; langue nommée et priorité aux codes CECR explicites.
- [x] Marqueurs Required d’accessibilité, CV traité conservé après FileList vidé, téléphone masqué sans réécriture.
- [x] Recruitee et Teamtailor explorés et testés ; 25 parcours principaux / 15 familles.
- [ ] Généraliser les suggestions de localisation Lever et la vérification de leur valeur structurée.

Dernière validation : **191 tests unitaires**, Chromium 6 résultats, scénario Firefox commun (22 confirmés / 2 à vérifier). Voir [résultats et limites](ENRICHMENT_2026-10-25.md).
