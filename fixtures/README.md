# Fixtures

Pages de formulaires réels enregistrées (Firefox : Ctrl+S, "Page web, complète" ou "HTML uniquement").
Nommage : `<ats>-<entreprise>-<etape>.html`, par exemple `workday-natixis-step2.html`.

Ces fichiers sont ignorés par git car ils peuvent contenir des données personnelles.
Ils servent à :
- écrire et tester les adaptateurs ATS sans être connecté
- vérifier qu'une modification du matching ne casse pas un formulaire déjà géré

Avant d'enregistrer une page, ne remplis pas les champs (ou vide-les).

## Enregistrer une page depuis l'extension
Dans le popup, le lien « Enregistrer la page » télécharge un snapshot nettoyé (sans scripts, styles, valeurs saisies ni jetons, shadow DOM inclus) dans ce dossier, sous le nom `generic-<domaine>-<date>.html`.
Avec `npm run dev`, le dossier de téléchargement du Firefox de dev est `fixtures/` : tous les téléchargements de ce profil y atterrissent, y compris l'export du profil (`profile.json`, ignoré par git).
Le popup suggère ce lien quand trop de champs ne sont pas reconnus. Rien n'est enregistré sans ton clic.
