# Design : Mac OS 8/9 "Platinum" + couleurs iMac G3

Référence visuelle : `design-preview.html` (ouvre-le dans Firefox). En cas de doute, la maquette fait foi.

## Intention
L'interface d'un Mac de 1998 : fenêtres gris platine, barres de titre à rayures, bordures noires d'un pixel, reliefs nets, aucune ombre floue, aucun dégradé moderne. La couleur vient des iMac G3 translucides (Bondi, Lime, Mandarine, Fraise, Raisin) et elle porte du sens : chaque couleur correspond à un statut, jamais à de la décoration gratuite.

Pas de logo, d'icône ni de nom de marque Apple. Tout pictogramme est dessiné à la main en pixel art, original.

## Couleurs (tokens CSS dans src/shared/retro.css)

```css
:root {
  /* Chrome platine */
  --platinum: #DDDDDD;        /* fond des fenêtres */
  --platinum-hi: #FFFFFF;     /* relief clair (haut/gauche) */
  --platinum-lo: #888888;     /* relief sombre (bas/droite) */
  --platinum-mid: #BBBBBB;    /* rayures de barre de titre, séparateurs */
  --ink: #000000;             /* texte, bordures */
  --paper: #FFFFFF;           /* champs de saisie, listes */
  --dim: #6B6B6B;             /* texte désactivé */

  /* Couleurs iMac, chacune avec un rôle */
  --bondi: #0095B6;           /* action principale, sélection, progression */
  --bondi-dark: #006A82;
  --lime: #7DBA00;            /* statut : rempli */
  --tangerine: #F28C00;       /* statut : à vérifier */
  --strawberry: #E8336D;      /* statut : non reconnu / erreur */
  --grape: #7A3FA8;           /* IA : champ résolu ou brouillon généré par le LLM */
  --blueberry: #2F5DBE;       /* liens, info */

  /* Bureau (fond de la page d'options) */
  --desktop: #5C8FA3;
}
```

Règles :
- Le texte reste noir sur platine ou blanc. Les couleurs iMac servent aux contours, pastilles, barres et fonds de badges avec texte noir ou blanc selon le contraste (blanc sur bondi, grape, strawberry ; noir sur lime, tangerine).
- Sélection dans une liste : fond `--bondi`, texte blanc.

## Typographie
- **Titres de fenêtres, boutons, menus** : police pixel embarquée localement, "Pixelify Sans" (Google Fonts, licence OFL), 13 px, graisse 400 ou 600. Fichier `.woff2` copié dans `assets/fonts/`, déclaré en `@font-face`. Aucun chargement de police distante (la CSP des pages et le content script ne le permettent pas de façon fiable).
- **Texte courant, champs, listes** : `Geneva, Verdana, sans-serif`, 12 px, interligne 1.35.
- Casse de phrase partout. Pas de majuscules intégrales pour les libellés.
- Pas de lissage forcé : `-webkit-font-smoothing: none` uniquement sur la police pixel.

## Composants

### Fenêtre
- Bordure 1 px `--ink`, fond `--platinum`, ombre dure `2px 2px 0 var(--ink)`.
- Relief intérieur : `box-shadow: inset 1px 1px 0 var(--platinum-hi), inset -1px -1px 0 var(--platinum-lo)`.
- Barre de titre 20 px : fond à rayures horizontales
  `repeating-linear-gradient(to bottom, var(--platinum-hi) 0 1px, var(--platinum-mid) 1px 2px)`,
  titre centré dans un rectangle `--platinum` qui masque les rayures, case de fermeture carrée 11 px à gauche, case de réduction à droite.
- Fenêtre active : rayures visibles. Fenêtre inactive : barre unie `--platinum`, titre en `--dim`.

### Boutons
- Hauteur 20 px, rayon 4 px, bordure 1 px `--ink`, fond `--platinum`, relief clair en haut/gauche.
- Pressé (`:active`) : fond `--platinum-lo`, relief inversé, texte blanc.
- Bouton par défaut : anneau extérieur de 3 px `--bondi` autour du bouton (comme le bouton par défaut du Mac OS classique, recoloré).
- Focus clavier : contour pointillé 1 px noir à 2 px du bouton. Toujours visible.

### Champs de saisie
- Fond `--paper`, bordure 1 px, relief creusé : `inset 1px 1px 0 var(--platinum-lo)`.
- Focus : contour 2 px `--bondi`.

### Barre de progression
- Cadre creusé, hauteur 12 px.
- En cours : rayures diagonales animées `--bondi` / `--platinum-hi` (barber pole), désactivées si `prefers-reduced-motion`.
- Terminé : remplissage segmenté par statut, proportionnel au nombre de champs : lime, puis grape, puis tangerine, puis strawberry. C'est l'élément signature de l'interface : on lit le résultat du remplissage d'un coup d'oeil.

### Pastilles de statut
Petit carré 10 px bordé de noir + libellé : "Rempli" (lime), "IA" (grape), "À vérifier" (tangerine), "Non reconnu" (strawberry).

### Surlignage des champs dans la page
- Rempli : `outline: 2px solid var(--lime); outline-offset: 1px`
- Rempli par IA : `outline: 2px solid var(--grape)`
- À vérifier : `outline: 2px solid var(--tangerine)` + étiquette pixel "À vérifier" en haut à droite du champ
- Non reconnu : `outline: 2px dashed var(--strawberry)`, uniquement pour les champs obligatoires, avec une étiquette pixel « À compléter » (texte blanc sur fraise) en haut à droite. Un champ facultatif non reconnu est laissé tel quel, sans repère, et n'entre pas dans les compteurs (le popup indique seulement « N facultatifs ignorés »). La pastille du popup se lit « À compléter ».
- Ne modifie jamais la mise en page du site (pas de bordure qui change la taille, uniquement `outline`).

### Boîte d'alerte
Fenêtre modale sans barre de rayures, icône pixel 32 px à gauche (point d'exclamation original dans un losange tangerine), texte, boutons alignés à droite, bouton par défaut à droite.

## Écrans

### Popup (320 px de large)
```
┌─[■]≡≡≡≡≡≡≡≡ Candidat ≡≡≡≡≡≡≡≡≡[▭]┐
│ Portail détecté : Workday         │
│ Étape 2 sur 5                     │
│ [████████░░░░░░░░░░░░░░░░░░░░░]   │
│ ■ Rempli 14  ■ IA 3               │
│ ■ À vérifier 2  ■ Non reconnu 1   │
│                                   │
│ [ Effacer les repères ] ((Remplir))│
└───────────────────────────────────┘
```
"Remplir" est le bouton par défaut (anneau bondi).

### Fenêtre flottante dans la page (overlay)
- Injectée dans un Shadow DOM, `position: fixed`, en bas à droite, 280 px, déplaçable par sa barre de titre, refermable.
- Contenu : même résumé que le popup + liste des champs "À vérifier" et "Non reconnu", cliquer sur une ligne fait défiler jusqu'au champ.
- Bouton "Retenir cette correction" quand l'utilisateur a modifié un champ rempli.
- `z-index: 2147483647`. Styles entièrement isolés : `all: initial` sur l'hôte.

### Page d'options (onglet complet)
- Fond `--desktop` avec motif de trame 2x2 pixels (comme un bureau Mac OS), fenêtres platine posées dessus.
- Fenêtres : "Profil" (formulaire par sections : Identité, Formation, Expériences, Langues, Réponses types, Documents), "Clé API et modèle", "Mémoire des formulaires" (liste du cache, recherche, suppression d'une entrée, "Tout oublier").
- Import/export du profil en JSON.

## Ton des textes
Phrases courtes, verbes d'action, en français. "Remplir", "Rempli", "Effacer les repères", "Retenir cette correction". Les erreurs disent ce qui s'est passé et quoi faire : "Clé API refusée. Vérifie-la dans les options." Pas d'excuses, pas d'émojis.
