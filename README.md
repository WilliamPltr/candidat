# Candidat

A Chrome and Firefox extension that fills in job application forms for me, then stops. I check the page and click Submit myself, or I let Claude finish the application around it (version 1, see [With Claude](#with-claude)).

I started it while applying for finance internships in France, the UK and Switzerland. Every portal (Workday, Greenhouse, Oracle, SuccessFactors, the banks' own sites...) asks for the same things in a slightly different way, and typing my school, my dates and my languages for the fortieth time was not a good use of an evening. Candidat reads the form, matches each field to my profile and writes the answer the way the widget expects it: typed, picked in a list, searched in a combobox, attached as a file.

The interface is in French, since that is who it was built for. The code and the docs are in English.

## What fills the fields

For each field, in this order:

1. **The profile**, through about 150 French and English label rules (`src/content/rules.js`). Rules know when a label is about someone else ("Your manager's email", "Téléphone de votre maître de stage") and leave it alone.
2. **The answer memory.** What you type by hand after a fill is remembered: the office you prefer, your level in Python, why you are interested in the bank. The next form that asks the same question, even worded differently, gets the same answer. Corrections you make to a field the extension filled are kept for that site.
3. **An LLM, if you want one.** With an Anthropic or Mistral key in the options, the questions still empty are sent in one call per page. Those answers are marked in purple and always left for you to check.

Every write is read back. If the page did not keep the value, the field is marked "À vérifier" instead of being counted as filled.

Some things it never does:

- click Submit or anything that sends the application (it moves to the next step of a form only from the Candidat panel, and only when the page is complete: no required field empty, nothing left to check, no error shown, not the final review page);
- overwrite a value you typed;
- answer a diversity question you left empty in your profile;
- send anything anywhere, except the optional LLM call to the provider you chose.

## Getting started

You need Node 20 or later, and Chrome 121+ or Firefox 128+.

```sh
npm install
npm run build:chrome   # dist/chrome (load it unpacked in chrome://extensions) and a zip for the Chrome Web Store
npm run dev            # or: a development Firefox with the extension loaded
```

Then, in the extension options:

1. Import a profile. `profile.example.json` is a fictional one to start from: copy it to `profile.json` (ignored by git) and edit it, or import your CV with "Compléter le profil avec le CV" (needs an Anthropic key).
2. Add your CV (PDF) and, if you have one, a cover letter.
3. Optionally, add an API key for the LLM step.

Opening the popup on a job posting also checks it for visa wording ("we are unable to offer sponsorship", "must have the right to work in the UK", "U.S. citizens only", security clearance) and compares it with the work authorization in your profile for the job's country. The verdict shows in the popup and as a small badge on the page: green if you can apply, red if the posting rules you out, orange if it is worth a closer look.

Open an application form, click the extension icon, then **Remplir**. Fields go green (filled), orange (to check), purple (filled by the LLM) or red (required and still empty). **Champ suivant** scrolls to the next one that needs you.

## With Claude

Version 1 adds two things, so that Claude can do the parts a rule-based filler can't: tailor the CV to each posting,
write the open answers and the cover letter, and finish the form.

- **The Candidat panel.** In the options, **Pilotage par Claude > Activer** shows a small tab on the right edge of
  application sites (Workday, Greenhouse, Lever, Ashby, Workable, SmartRecruiters, iCIMS, Oracle, Taleo, SuccessFactors
  and others, plus any site you add). It has **Remplir**, two file boxes for this application's CV and
  letter, **Champs vérifiés**, **Étape suivante vérifiée**, and the report as plain text in the page. Claude in Chrome
  reads and clicks it like a person would; so can you.
- **Skills** in `skills/`: `candidat-apply` (read the posting, check the visa, tailor a LaTeX CV to it on one page with
  every fact traced to your master CV, check how an ATS reads it, write a cover letter, fill the form with the panel,
  record and track the application, submit only when you say so) and `candidat-tracker` (keep `tracker.xlsx` up to
  date). Three modes: Review (default, stops before Submit), Fill all, Submit; agreement boxes are ticked in all three.

How to set it up and what each part checks: [docs/claude.md](docs/claude.md).

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Firefox with the extension, reloaded on every change |
| `npm test` | the test suite (`node --test` + jsdom, about 240 tests) |
| `npm run test:python` | the skill scripts' tests (needs Tectonic or XeLaTeX and poppler for the build tests, openpyxl for the tracker) |
| `npm run build:chrome` | Chrome package in `dist/chrome` and `dist/candidat-chrome-<version>.zip` |
| `npm run lint` | `web-ext lint` |
| `npm run build` | Firefox zip in `dist/` |
| `npm run analyze` | for each saved page in `fixtures/`, what the rules or the profile do not cover |
| `npm run test:chromium` | the real extension in Chromium on local test portals, the Candidat panel included (`npx playwright install chromium` first) |
| `npm run test:firefox` | the same scenario in a real Firefox |
| `npm run dev:debug`, `npm run watch` | live diagnosis of a portal over WebDriver BiDi |

`tools/sign.py` signs an unlisted build with Mozilla, so it can be installed in a normal Firefox.

## How it is built

Plain JavaScript modules, no framework, no bundler and no runtime dependency. One generic engine handles every portal; the quirks of each widget live in `src/content/drivers/`, one file per widget type, all with the same detect / write / verify contract.

- [docs/how-it-works.md](docs/how-it-works.md): the pipeline, the memory, the LLM call, the drivers.
- [docs/portals.md](docs/portals.md): what I learned about each portal.
- [docs/design.md](docs/design.md): the look (the wp.css kit: tokens, status colours, rules).

## Where it stands

It works well on the portals I used it on: Workday, Greenhouse, Lever, SmartRecruiters, Oracle Recruiting Cloud and Taleo, SuccessFactors, Teamtailor, Recruitee, Welcome to the Jungle and a few Select2-based bank portals. New portals still surprise it now and then, which is what `npm run analyze` and the "Enregistrer la page" link in the popup are for: save the page, see what was missed, fix the rule or the driver.

Things I would like to add: per-step resume on multi-page forms.

## Your data

The profile, the CV, the answer memory and the API key stay in the extension's local storage. Nothing is synced. The CV and letter given in the panel are kept for that tab only, in session storage, and forgotten when the tab closes. Saved pages go to `fixtures/`, which git ignores, and the snapshot removes typed values before saving.

The skills work in your own job-search folder: your master CV, profile and tracker never go into this repository. `examples/cv` holds an invented CV used by the tests.

## License

MIT, see [LICENSE](LICENSE).
