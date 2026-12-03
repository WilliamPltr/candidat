# The job-search folder

```
<job-search folder>/
  cv/                         master CV: Overleaf project (Menu > Download > Source), unzipped, with its PDF
    <main>.tex                the one with \documentclass
    <main>.pdf                compiled by the user (Overleaf): the reference for fonts and line breaks
    cv-rules.json             optional: the user's house rules (below)
    <notes>.md                optional: the user's own notes on the CV (read them: they win over this skill)
    <script>.py               optional: the user's own .tex -> .docx converter (cv-rules.json "docx_script")
  profile.json                Candidat profile (extension options > Profil > Exporter)
  jobs.txt                    optional queue of links
  writing.md                  optional: how the user writes (letters, answers)
  Applications/
    2026-12-03 Company - Role/
      job-posting.md
      Firstname_Lastname_CV_Company.pdf   (+ .docx when the user has a converter)
      cv-src/                 the tailored source
      changes.md
      Firstname_Lastname_Cover_Letter_Company.pdf, cover-letter.txt
      application-record.md
  tracker.xlsx
```

## profile.json (Candidat)

Sections: `identity` (names, email, phone, phoneCountryCode, nationality), `address`, `links`, `education[]` (the first
item is the current degree), `experience[]`, `languages[]` (with CEFR levels), `programming[]`, `skills[]`, `answers`
(work authorization and sponsorship per region: `workAuthorizationEU|UK|Switzerland|US|Other`,
`requiresSponsorshipEU|...`; `availabilityStart`, `internshipDurationMonths`, `willingToRelocate`, `howDidYouHear`,
`knowsSomeoneAtCompany`, `previouslyApplied`, `governmentOfficial`...), `diversity` (null = always left to the user).

- A value `null`, empty, or starting with `<A COMPLETER` is unknown: ask, never guess.
- Facts for the CV and letters come from the master CV first, then the profile. When they differ (a city, a date), the
  master CV wins on the CV and in letters; the profile wins in forms (it is what the user chose to answer there).
- When the user answers a new reusable question (a question forms keep asking), tell them it can go into the profile's
  `answers` and Candidat will reuse it; Candidat also learns answers typed on the page after a fill (its memory).

## cv-rules.json

The user's house rules, checked by `cvcheck.py` and `cover_letter.py` (they live beside the master, never in this skill):

```json
{
  "max_pages": 1,
  "one_line_bullets": true,              // every bullet fits on one line: no orphan words
  "min_margin_in": 0.4, "min_text_pt": 9,
  "no_long_dash": true,                  // no em or en dash, only "-"
  "no_trailing_period": true,
  "no_bold_in_bullets_of": ["PROFESSIONAL EXPERIENCE"],
  "forbidden_chars": ["²", "~"],
  "forbidden_phrases": ["..."],          // removed on purpose, never bring back
  "locked_phrases": [{"if": "Acme", "must": "€50,000 in revenue and grants"},
                     {"if": "...", "must": "...", "scope": "cv"}],   // exact wording kept whenever the subject appears
  "keep_entries": ["School name"],       // never dropped
  "docx_script": "cv_tex_to_docx.py",    // the user's converter, run by cvcheck.py --docx
  "notes": ["facts to keep exact, in the user's words"]
}
```

Read `notes` before tailoring. A rule the user states in conversation goes into this file only if they say so.

## Writing

Letters and written answers follow `writing.md` when it exists. Without it: plain sentences, no em dash, no bold, no
exclamation marks, no buzzwords ("passionate", "dynamic", "leverage"), the posting's language (French posting, French
letter, unless the posting is in English or asks otherwise).
