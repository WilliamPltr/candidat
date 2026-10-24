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

## Documentation

Tout est dans `context/` : objectif et périmètre (`PROJECT.md`), architecture, feuille de route,
système visuel (`DESIGN.md`, maquette `design-preview.html`), notes par portail.

## Données personnelles

Aucune dans le dépôt. Le profil et les documents vivent dans `browser.storage.local`.
`profile.json`, les PDF et les pages enregistrées dans `fixtures/` sont ignorés par git.
