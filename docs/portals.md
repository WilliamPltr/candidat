# Portal notes

Portals change their DOM regularly, so I check anything written here against a saved page in `fixtures/` before relying on it.

Candidat has no per-portal adapter: one generic engine reads every portal (see `how-it-works.md`). These notes keep track of each portal's quirks, so a fix for one does not break another.

## Greenhouse
- URL: `boards.greenhouse.io`, `job-boards.greenhouse.io`, or an embedded Greenhouse iframe on the company website.
- Pretty standard HTML. Clear ids like `first_name`, `last_name`, `email`, `phone`.
- Custom questions at the bottom, often select inputs.

## Lever
- URL: `jobs.lever.co/<entreprise>/<id>/apply`.
- Often a single "Full name" field: concatenate first name + last name.
- Links are in fields like `urls[LinkedIn]`.
- Single page, simple.

## Workday
- URL: `*.myworkdayjobs.com`, sometimes `*.myworkdaysite.com`.
- React application with multiple steps (My Information, My Experience, Questions, Disclosures, Review).
- Stable `data-automation-id` attributes: when a label says nothing, the rules read them (`legalNameSection_firstName` becomes "legal name section first name").
- Custom dropdowns (no `<select>` tags): open, type, wait, click the option.
- Dates are often split into separate month / year fields.
- Repeatable sections (Experience, Education): click "Add", then fill the new block.
- Resume upload happens at the start: Workday tries to parse the resume and autofills fields (often poorly). Fill the fields after this parsing step: the extension rewrites what the parser got wrong.
- Separate account required per company: I have to create these manually.
- The hardest portal: most of the widget drivers exist because of it.

## SmartRecruiters
- URL: `jobs.smartrecruiters.com`.
- Web components with Shadow DOM: extraction must traverse `element.shadowRoot` recursively.

## iCIMS
- URL: `*.icims.com`.
- Form inside an iframe: the extension fills the frame once you allow its site from the popup.

## Oracle Recruiting Cloud / Taleo
- URL: `*.oraclecloud.com` (CandidateExperience), `*.taleo.net`.
- Taleo: old, heavy pages, generated ids. Rely on text labels.

## SAP SuccessFactors
- URL containing `successfactors`.
- Used by several large European groups. Long forms, usable text labels.

## Welcome to the Jungle
- Embedded application form used by many French companies. Few fields, usually resume + cover letter + a few questions.

## Custom bank portals
- Variable structures. The generic engine and the LLM step handle them; quirks worth fixing go in the drivers.
- Save a fixture for every new portal encountered.

## Recruitee - CM.com observed on October 25, 2026

The Apply button on the job posting sits outside the form; wait for hydration and field presence before inspecting. The driver must never click the final Send button. Phone country code sits behind a dropdown button, resume upload, open questions, and checkbox language assessments. "Proficiency in the English language" names the language; the explicit C1 code must take priority over B2 - Advanced. Languages not present in the profile stay marked unknown.

## Teamtailor - Deezer observed on October 25, 2026

Apply for this job opens an overlay form. Some labels have an asterisk and a sr-only Required span without input.required. The resume field appears after the component initializes; its FileList can be cleared after processing. The widget exposes a remote reference and a filename in upload-preview targets; both items, when not marked removed, allow review without re-uploading. The phone input mask can convert 06... into +33 6...: compare with the profile dial code. Optional cover letter notes and future contact options do not require automated answers. No final submission during the test.
