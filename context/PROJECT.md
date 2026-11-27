# Projet : Candidat

## Problème
Chaque candidature de stage demande de ressaisir les mêmes informations (identité, école, dates, expériences, langues, CV) dans des portails qui se ressemblent tous. Aucune valeur ajoutée, beaucoup de temps perdu. Les agents IA qui "regardent l'écran" sont trop lents (une décision par champ).

## Solution
Une extension Firefox qui :
1. détecte le portail (ATS) de la page courante
2. extrait la liste des champs du formulaire
3. associe chaque champ à une donnée du profil, en essayant dans l'ordre : cache, règles déterministes, LLM
4. remplit les champs et colore chacun selon son statut (rempli, à vérifier, non reconnu)
5. mémorise les associations apprises pour ne plus jamais appeler le LLM sur un champ déjà vu

Décision du 2026-10-25 : utiliser Chromium comme navigateur principal des tests autonomes, tout en conservant le moteur commun et la cible Firefox. Le pilote de test est autorisé à se connecter et à avancer entre les étapes ; la soumission reste manuelle et le bouton « Remplir » reste limité à l'étape courante. Voir `TEST_AUTONOMY.md`.

## Utilisateur
Une seule personne : moi. Candidatures en finance (banque privée, gestion de fortune, M&A, sales & trading) en France, Suisse, Royaume-Uni. Formulaires en français et en anglais.

## Dans le périmètre
- Champs simples : identité, contact, adresse, liens (LinkedIn, GitHub, site)
- Formation : école, diplôme, spécialité, dates de début et de fin, diplôme attendu
- Expériences : entreprise, poste, dates, lieu, description courte
- Langues et niveaux
- Questions fermées récurrentes : nationalité, autorisation de travail, disponibilité, durée de stage, source de la candidature
- Upload du CV et de la lettre si le portail l'accepte
- Questions ouvertes : proposition de brouillon par le LLM, toujours marquée "à vérifier"
- Formulaires multi-étapes (le remplissage reprend à chaque étape)

## Hors périmètre
- Soumission automatique. Jamais.
- Création automatique de comptes sur les portails
- Résolution de captchas
- Recherche ou scraping d'offres
- Synchronisation cloud, multi-utilisateurs, publication sur addons.mozilla.org (sauf signature "unlisted" pour usage perso)

## Critère de réussite
Sur un formulaire déjà vu, 90 % des champs remplis correctement en moins de 2 secondes, zéro appel LLM. Sur un formulaire nouveau, moins de 10 secondes et un coût API négligeable.
