# Architecture

## Vue d'ensemble

```
 Page web (formulaire)
 ┌──────────────────────────────┐
 │ content script               │   browser.runtime.sendMessage
 │  detect ATS -> adapter       │ ───────────────────────────────┐
 │  extract fields              │                                 v
 │  match (cache, rules)        │                    ┌──────────────────────────┐
 │  fill + highlight            │ <───────────────── │ background script        │
 │  overlay UI (Shadow DOM)     │                    │  LLM calls (Anthropic)   │
 └──────────────────────────────┘                    │  cache read/write        │
                                                     │  storage access          │
 Popup (icône)  ── "Remplir" ──> background ──> injecte/active le content script
 Options        ── profil, clé API, réglages, gestion du cache
```

## Arborescence

```
manifest.json
package.json
src/
  background/
    index.js          # routeur de messages, injection du content script, zone du poste par site
    llm.js            # (phase 3) appel LLM, prompt, parsing JSON
    cache.js          # (phase 3) lecture/écriture du cache de mappings
  content/
    index.js          # point d'entrée : extract -> match -> fill -> highlight, seconde passe, surveillance
    extract.js        # DOM -> FieldDescriptor[] (shadow DOM, groupes radio/cases, dates en plusieurs listes)
    availability.js   # disponibilités explicites, questions de mois/durée/temps plein
    upload-state.js   # pièce traitée : nom et référence distante du widget
    match.js          # pipeline autocomplete -> type -> règles -> listes de pays ; valeurs et options
    rules.js          # dictionnaire de libellés FR/EN -> clé de profil
    fill.js           # façade : réexporte applyEntry, typeText, fillFile, waitForDependents (le code est dans drivers/)
    items.js          # blocs ajoutés un à un : langues (Oracle), expériences / formations / sites (Workday)
    drivers/          # un pilote par widget, même contrat (voir « Pilotes de widgets »)
    highlight.js      # contours par statut + étiquettes « À vérifier » / « À compléter » (Shadow DOM)
    job-context.js    # zone du poste (EU / UK / Switzerland / US) lue dans la page
    capture.js        # snapshot nettoyé de la page pour fixtures/
    overlay.js        # (phase 4) fenêtre rétro flottante
    adapters/         # (phase 4+) un adaptateur par ATS
  popup/   popup.html popup.css popup.js
  options/ options.html options.css options.js
  shared/
    profile-schema.js # sections du profil, valeurs par défaut, validation, réglages LLM
    profile-path.js   # lecture par clé pointée ("education[0].school", "languages[*].language")
    normalize.js      # normalisation des libellés
    messages.js       # noms des messages entre contextes
    retro.css         # tokens et composants de DESIGN.md
assets/
  fonts/              # Pixelify Sans (OFL), embarquée
  icons/              # icônes originales 48/96 px
scripts/
  analyze-fixtures.js # npm run analyze : ce qui manque au profil / aux règles, par fixture
  watch.js, bidi.js   # diagnostic en direct (WebDriver BiDi), voir « Outils de diagnostic »
  debug/              # mouchards injectés dans une page pendant un diagnostic
tests/
  pages/              # pages synthétiques (structures de portails réels, sans données)
  *.test.js           # node --test + jsdom ; fixtures.test.js tourne seulement si fixtures/ est présent
fixtures/             # pages réelles enregistrées, ignorées par git
```

## manifest.json (base)

```json
{
  "manifest_version": 3,
  "name": "Candidat",
  "version": "0.1.0",
  "description": "Pré-remplit les formulaires de candidature. Usage personnel.",
  "browser_specific_settings": {
    "gecko": { "id": "candidat@local.dev", "strict_min_version": "128.0" }
  },
  "permissions": ["storage", "activeTab", "scripting"],
  "host_permissions": ["https://api.anthropic.com/*", "https://api.mistral.ai/*"],
  "optional_host_permissions": ["<all_urls>"],
  "background": { "scripts": ["src/background/index.js"], "type": "module" },
  "action": { "default_popup": "src/popup/popup.html", "default_title": "Candidat" },
  "options_ui": { "page": "src/options/options.html", "open_in_tab": true },
  "icons": { "48": "assets/icons/icon-48.png", "96": "assets/icons/icon-96.png" }
}
```

Ajouts par rapport à cette base : `downloads` (enregistrement de snapshots), `host_permissions` Mistral, et `web_accessible_resources` sur `src/content/*.js` et `src/shared/*.js` (voir ci-dessous).

Choix des permissions :
- `activeTab` + `scripting`. Le content script est injecté au clic sur "Remplir". Pas d'accès permanent à toutes les pages.
- Firefox ne sait pas injecter un module ES avec `executeScript({ files })`. Le background injecte donc une petite fonction (`func`) qui fait `import(browser.runtime.getURL("src/content/index.js"))` puis appelle `fillPage`, `clearMarks` ou `capturePage`. D'où les `web_accessible_resources`, et un avertissement web-ext `UNSAFE_VAR_ASSIGNMENT` accepté sur cet `import()`.
- Plus tard (iframes d'iCIMS, reprise auto sur formulaires multi-étapes) : demander `<all_urls>` en permission optionnelle, avec `allFrames: true`.

## Types de données

### FieldDescriptor (produit par extract.js)
```js
{
  fieldId: "string",          // identifiant stable : data-automation-id, name, id, ou chemin CSS
  element: HTMLElement,        // non sérialisé, reste côté content script
  kind: "text|email|tel|date|textarea|select|radio|checkbox|checkboxes|combobox|file",
  label: "string",            // texte du <label>, aria-label, placeholder, ou texte voisin
  name: "string|null",
  autocomplete: "string|null",
  options: ["string"] | null, // pour select/radio/combobox
  required: true,
  section: "string|null",     // titre de la section parente (ex. "Education")
  currentValue: "string|null"
}
```

### Profil (browser.storage.local, clé `profile`)
Voir `profile.example.json`. Les clés sont plates et en notation pointée pour le matching : `identity.firstName`, `education[0].school`, `languages[1].level`, etc. Les questions récurrentes vivent dans `answers` (ex. `answers.workAuthorizationEU`).

### Cache (browser.storage.local, clé `mappingCache`)
```js
{
  "<ats>::<normalizedLabel>::<kind>": {
    profileKey: "education[0].endDate",   // ou null si le champ doit rester vide
    transform: "date:MM/YYYY" | null,     // format attendu par le champ
    optionMatch: "string|null",           // pour les listes : valeur d'option choisie
    source: "rule|llm|user",
    confidence: 0.0,
    hits: 0,
    updatedAt: "ISO date"
  }
}
```
La clé de cache utilise l'ATS et le libellé normalisé (minuscules, sans accents, sans ponctuation, espaces réduits), pas l'URL : un mapping appris sur Workday chez une banque sert pour toutes les autres.

Quand je corrige un champ à la main après remplissage, l'overlay propose "Retenir cette correction", qui écrit le mapping avec `source: "user"` (prioritaire sur tout).

## Pipeline de matching (match.js)

Pour chaque champ, dans l'ordre (phase 2, sans cache ni LLM) :
1. Champ marqué interne par le site (« hidden », « do not delete ») -> ignoré.
2. **Attribut autocomplete** (`given-name`, `family-name`, `email`, `tel`, `postal-code`, `address-level1`...).
3. **Type** du champ (`email`, `tel`).
4. **Règles** (rules.js) sur le libellé normalisé, éventuellement restreintes à une section ou à des types de champ. Les déclarations (liens avec un employé, agent public, visa étudiant US...) passent en premier et ne s'appliquent qu'aux questions à choix.
5. **Liste de pays** reconnue par ses options (≥ 100 options dont France, Germany, Spain, Italy).
6. Rien -> `unknown` : laissé vide, marqué « À compléter » seulement si le champ est obligatoire.
(Phase 3 : le cache passera avant tout le reste, le LLM après les règles.)

Valeurs :
- Blocs répétés (« Language Instance 2 », 2e « University/School » de la page) -> entrée N de la liste du profil. Bloc 2 de formation = école partenaire (`jointSchool`) si `studyingAdditionalDegree`.
- Questions dépendant du pays (autorisation de travail, sponsorship) : réponse commune aux zones, sinon celle de la zone du poste (choisie dans le popup, détectée dans la page ou mémorisée pour le site), en statut `review`.
- Dates : format déduit du type, du placeholder ou du libellé (mois / année seuls) ; sans indice, JJ/MM/AAAA ou MM/AAAA en `review`.
- Choix dans une liste : égalité, puis mots entiers (option la plus courte), puis inclusion. Pour les listes à préférence ordonnée (sources de candidature, diplôme, diversité), chaque candidat est essayé entièrement avant le suivant, sans inclusion inverse.
- Sources de candidature : jamais une option traçable (événement, salon, cooptation...).
- Spécialités de catalogue : égalité sur les matières explicites ou familles reconnues, sans spécialisation ajoutée par simple mot commun. Une famille plus large reste À vérifier après écriture et aux passes suivantes. Les recherches combobox/Select2 appliquent le même contrat de choix et les mêmes exclusions.
- Combobox React : ne pas utiliser Entrée pour lancer une recherche lorsque cette touche accepte en réalité le premier résultat surligné. Les prompts Workday qui recherchent sur Entrée restent pris en charge.
- Zone du poste : une offre multi-régions reste ambiguë, sans reprise d’une ancienne zone automatique du même domaine. Le choix manuel de région ou un bureau explicitement choisi désambiguïse ; une adresse personnelle ne le fait pas.

Questions ouvertes (phase 6) : brouillon LLM, statut toujours `review`, jamais mis en cache comme valeur.

## Pilotes de widgets (content/drivers/)
Un fichier par type de widget. Chaque pilote répond aux mêmes questions :

| Fonction | Rôle |
|---|---|
| `detect(entry)` | cette entrée du plan est-elle pour mon widget ? |
| `read(field)` | ce que la page contient maintenant, tel qu'elle l'a enregistré |
| `options(field)` | les choix connus sans interagir (`null` s'ils n'apparaissent qu'à l'usage) |
| `write(entry, ctx)` | agir comme une personne ; un résultat vrai si quelque chose a été fait |
| `verify(entry, résultat)` | relire : la page a-t-elle gardé la valeur ? |
| `retry(entry, résultat)` | (facultatif) une seconde façon d'écrire, tentée une fois si `verify` échoue |

`drivers/index.js` contient la liste (du plus spécifique au plus général) et `applyEntry` : choix du pilote, écriture, relecture, seconde tentative. Une valeur que la page n'a pas gardée n'est jamais comptée comme remplie : `applyEntry` renvoie `false`, `entry.written` reste vrai et `entry.unverified` aussi, l'appelant passe le champ en « À vérifier » et la surveillance de 5 s continue d'essayer.

| Pilote | Widgets | Vérification |
|---|---|---|
| `text` | champs texte, zones de texte, éditeurs `contenteditable` | valeur relue (casse, espaces, masque de téléphone, troncature tolérés), `aria-invalid` doit retomber ; seconde tentative collée avec événements de focus explicites |
| `native-select` | `<select>` ; attente des listes dépendantes (`waitForDependents`) | l'option choisie est sélectionnée, sur l'élément tel que la page le dessine maintenant |
| `select2` | Select2, catalogue interrogé directement ou liste ouverte | une option est sélectionnée |
| `combobox`, `combobox-multiple` | combobox ARIA, recherches Workday (Entrée, élément intérieur, Échap), compétences | la valeur choisie est celle de la boîte ou une pastille |
| `listbox` | boutons qui ouvrent une liste (Workday), sous-listes | le bouton affiche un choix |
| `radio` | boutons radio natifs et « pilules » ARIA | l'option est active (délai laissé aux pilules React) |
| `checkbox`, `checkbox-group` | case seule, groupe de cases (jamais décochées) | case cochée après 150 ms, sur la case que la page redessine |
| `file` | `<input type="file">` | le fichier relu porte le bon nom |

Ajouter un widget = un fichier `drivers/xxx.js`, une ligne dans `DRIVERS`, une page dans `tests/pages/`, un test. Les événements sont créés et envoyés dans le contexte de la page (`events.js`), avec des événements de focus explicites quand la page n'a pas le focus (popup ouvert).

## Remplissage (content/index.js)

- Texte : saisie caractère par caractère (keydown, keypress, beforeinput, setter natif, input, keyup), puis `change` et un vrai `blur`. Au-delà de 80 caractères, insertion en une fois (comme un collage).
- Listes : setter natif + `input`/`change` (Select2 et jQuery écoutent l'événement natif).
- Listes dépendantes : après un choix, si une liste juste en dessous est vide ou désactivée (ou, après un pays, une liste de régions), attente qu'elle reçoive ses options, même si la page remplace l'élément `<select>`, puis relecture du formulaire.
- Seconde passe : champs apparus en fondu et listes encore vides au moment du choix.
- Surveillance (5 s, en arrière-plan) : une valeur effacée par la page après coup est réécrite une fois.
- Fichiers : PDF stocké (base64) -> `File` -> `DataTransfer` -> `input.files`. CV ou lettre selon le libellé.
- Cases : un groupe (même `name`) est une question à choix multiples ; une case seule n'est cochée que pour un consentement avec `acceptConsents`.
- Jamais de clic sur un bouton d'envoi. Jamais d'écrasement d'un champ déjà rempli.

## Outils de diagnostic

- `npm run analyze [-- fixtures/x.html]` : pour chaque fixture, données absentes du profil, champs obligatoires non reconnus, choix impossibles, facultatifs ignorés.
- Lien « Enregistrer la page » du popup : snapshot nettoyé (sans scripts, styles, valeurs ni jetons) avec le rapport du dernier remplissage, téléchargé dans `fixtures/`.
- `npm run dev:debug` : Firefox de dev pilotable en WebDriver BiDi (port 9222). `npm run watch` : enregistreur continu (journal dans `~/.candidat-debug/logs/`, textes saisis jamais enregistrés). `node scripts/bidi.js tabs|eval` : inspection d'une page en direct.
- `npm run dev:profile` : envoie `profile.json` à l'extension du Firefox de dev (même chemin que `dev:fill`), sans passer par l'import des options.
- `npm run dev:fill [-- --url <partie de l'adresse>] [-- --open <adresse publique>] [-- --close]` : déclencheur de développement. Lance « Remplir » sur un onglet comme le fait le popup, sans toucher à l'onglet, et affiche le rapport. Fonctionnement : la page d'options, laissée ouverte dans un onglet, envoie le message `FILL_PAGE` avec le `tabId` visé (seule une page de l'extension peut nommer l'onglet, voir `src/shared/sender.js`) ; Firefox n'autorise pas BiDi à naviguer vers une page d'extension, mais autorise à exécuter du code dans une page déjà ouverte. Prérequis : `dev:debug`, `watch`, la page d'options ouverte, et l'accès aux pages accordé une fois par un clic (Options > « Pilotage de développement » > Autoriser, permission facultative révocable). Il remplit seulement : aucun clic dans la page. Le relais de `watch.js` (127.0.0.1:9333) refuse toute requête portant un en-tête `Origin` ou un autre `Host`, pour qu'une page web ne puisse pas lui parler.

## Appel LLM (llm.js)

- Fournisseur configurable dans les options (`settings.provider`, clés et modèles par fournisseur). Mistral par défaut.
- Anthropic : `POST https://api.anthropic.com/v1/messages`, réponse dans `content[0].text`.
- Mistral : `POST https://api.mistral.ai/v1/chat/completions`, en-tête `Authorization: Bearer <clé>`, réponse dans `choices[0].message.content`, `response_format: {"type": "json_object"}`.
- Le reste de la section (en-têtes ci-dessous) décrit Anthropic.
- En-têtes : `x-api-key`, `anthropic-version: 2023-06-01`, `content-type: application/json`, `anthropic-dangerous-direct-browser-access: true`
- Modèle : configurable dans les options, par défaut le plus petit modèle Claude disponible (Haiku). Vérifier le nom exact du modèle dans la doc Anthropic.
- La clé API est stockée dans `browser.storage.local`, saisie dans la page d'options, jamais dans le code.
- Entrée envoyée : la liste des champs (label, kind, options, section) + la LISTE DES CLÉS du profil avec un exemple de format. Ne pas envoyer les valeurs personnelles quand ce n'est pas nécessaire au mapping. Pour les brouillons de questions ouvertes, envoyer le profil et l'intitulé du poste.
- Sortie exigée : JSON strict, un objet par champ `{ fieldId, profileKey, transform, optionMatch, confidence }`. Retirer les éventuelles balises ```json avant parsing, valider le schéma, ignorer les entrées invalides.

## Messages entre contextes (shared/messages.js)
- `FILL_PAGE`, `CLEAR_MARKS`, `SAVE_FIXTURE` (popup -> background -> content). Le rapport (filled / ai / review / unknown / ignored / skipped, zone du poste) revient en réponse à `FILL_PAGE`.
- `GET_JOB_REGION`, `SET_JOB_REGION` (popup -> background) : zone du poste mémorisée par site.
- Phase 3 : `LLM_MAP_FIELDS`, `LLM_DRAFT_ANSWER`, `CACHE_PUT` (content -> background).

## Statuts et surlignage
- `filled` : contour vert lime
- `review` : contour mandarine + petite étiquette "À vérifier"
- `unknown` : contour fraise en pointillés + étiquette "À compléter", seulement pour un champ obligatoire
- `ignored` : champ facultatif non reconnu, laissé sans repère et hors des compteurs
Couleurs exactes dans DESIGN.md. Le surlignage est retirable via "Effacer les repères".

## Contrats vérifiés pendant la campagne du 25 octobre

Le moteur de remplissage reste identique dans les deux navigateurs ; les lanceurs et manifestes de test sont séparés. Un pilote de champ ne peut confirmer une valeur que s’il relit le contrôle vivant ou son remplacement. Une liste fermée, un contrôle retiré ou un tag sans rapport ne prouvent pas le succès. Les tags sélectionnés sont exclus des listes de suggestions. Le repli d’école Other reste à vérifier ; un catalogue texte + identifiant caché exige une sélection réelle, son changement de page relève du pilote externe.

Les messages issus des options peuvent cibler une iframe précise de l’onglet identifié. Le popup conserve son ciblage habituel ; aucun remplissage implicite de toutes les frames. Pour la zone d’autorisation : choix manuel explicite, sinon détection de l’offre courante, sinon dernière zone automatique mémorisée.


### Enrichissements de validation

Les questions de stage utilisent `availability.js` : données indépendantes, bornes explicites, interprétations restant À vérifier. Le salaire est associé à une devise et une période précises ; les clés de profil n’ont pas de nouveau défaut. Les langues nommées utilisent leur entrée de profil et donnent priorité au CECR explicite sur les adjectifs des options.

Les widgets de pièce traitée peuvent vider FileList. `upload-state.js` reconnaît un nom associé à une référence HTTP(S) non supprimée dans le widget observé ; le pilote attend un nouveau reçu, puis l’extraction reconnaît le document conservé. Aucun reçu ou contenu de fichier ne figure dans les rapports de matching. Le téléphone utilise une comparaison commune avec indicatif (`shared/phone.js`) avant toute comparaison numérique ; les formats national/international incertains restent à vérifier sans réécriture.
