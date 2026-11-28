# Fixtures

These files are real application pages saved locally for the analysis script and the fixture tests. I ignore them in git because they come from real accounts and can contain personal data.

How to save them manually (Firefox: Ctrl+S, "Web Page, complete" or "HTML Only"):
Naming format: `<ats>-<company>-<step>.html`, for example `workday-natixis-step2.html`.

I use them to:
- test the matching and the widget drivers offline
- check that changes to matching logic do not break forms that already work

Before saving a page, leave fields blank (or clear them).

## Save a page from the extension

In the popup, the "Enregistrer la page" link downloads a cleaned snapshot (scripts, styles, entered values, and tokens removed; shadow DOM included) into this folder as `generic-<domain>-<date>.html`.

When running `npm run dev`, the download folder for the dev Firefox instance is `fixtures/`: all downloads from this profile end up here, including profile exports (`profile.json`, ignored by git).

The popup suggests this link when too many fields are not recognized. Nothing is saved until you click it.
