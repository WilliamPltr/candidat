# Candidat

Extension Firefox personnelle qui pré-remplit les formulaires de candidature (stages, graduate programmes).
Elle remplit, signale ce qui reste à vérifier, et s'arrête : la relecture et l'envoi restent manuels.
Usage strictement personnel, non publiée.

## Démarrer

```sh
npm install
npm run dev        # Firefox de dev avec l'extension (profil permanent ~/.candidat-firefox-profile)
```

Puis, dans les options de l'extension : importer un profil JSON (modèle : `context/profile.example.json`,
à copier en `profile.json`, ignoré par git), ajouter le CV, saisir la clé API.

## Commandes

| Commande | Rôle |
|---|---|
| `npm run dev` | `web-ext run`, rechargement automatique |
| `npm test` | tests (node --test + jsdom) |
| `npm run lint` | `web-ext lint` |
| `npm run build` | archive dans `dist/` |
| `npm run analyze` | ce que les règles ou le profil ne couvrent pas, pour chaque page de `fixtures/` |
| `npm run dev:debug`, `npm run watch` | diagnostic en direct d'un portail |
| `npm run test:firefox` | scénario commun dans Firefox réel, avec profil éphémère (`FIREFOX_BIN` configurable) |
| `npm run test:chromium` | tests de l'extension réelle dans Chromium, sur un portail local fictif |
| `npm run build:chromium` | paquet de test Chromium dans `dist/chromium/` |
| `npm run dev:chromium -- --url <adresse>` | inspection d'un portail dans un profil Chromium dédié |

## Ce qui remplit les champs

1. Le profil, par des règles FR/EN (`src/content/rules.js`), avec des vetos contre les faux positifs.
2. La mémoire des réponses : ce que tu as répondu aux questions hors profil, appris tout seul après
   « Remplir » (options : « Mémoire des réponses »).
3. L'IA (clé Anthropic ou Mistral dans les options) pour ce qui reste, en un appel par page, réponses
   marquées « IA · à vérifier ». Sans clé, cette étape est sautée.

Le popup propose aussi « Retenir cette page », « Champ suivant » et l'accès aux formulaires
embarqués dans un cadre. Les options lisent le CV pour compléter un profil vide.

## Documentation

Tout est dans `context/` : objectif et périmètre (`PROJECT.md`), architecture, feuille de route,
système visuel (`DESIGN.md`, maquette `design-preview.html`), notes par portail.
Les tests autonomes (connexion, étapes, captures et arrêt avant envoi) sont décrits dans
[`context/TEST_AUTONOMY.md`](context/TEST_AUTONOMY.md). Installer leur navigateur avec
`npx playwright install chromium` après `npm install`.

## Données personnelles

Aucune dans le dépôt. Le profil et les documents vivent dans `browser.storage.local`.
`profile.json`, les PDF et les pages enregistrées dans `fixtures/` sont ignorés par git.

Campagne avec profil fictif, comptes dédiés, résultats et limites : [journal du 25 octobre 2026](context/CAMPAIGN_2026-10-25.md).
