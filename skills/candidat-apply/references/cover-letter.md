# Cover letter

Write one when job-posting.md's `Cover letter:` line says `required`, `optional`, `asked` or `unknown`, and for a posting
read in the browser, except on Workday when the posting doesn't ask for one. Skip it for `none`.

## Content

- The posting's language (a French posting gets a French letter, unless it is written in English or asks for English).
- Plain text from the greeting to the sign-off, paragraphs separated by a blank line. No header: the build adds the name,
  contact line (as the master CV shows it), city and date, company and the subject line.
- English: 180 to 320 words. French: 200 to 380 words ("Madame, Monsieur," and a French closing formula are expected in
  French finance; keep the closing to one sentence).
- Three or four short paragraphs:
  1. Open with one specific thing from the posting (the desk's business, a product, a deal type, a market it covers) and
     the user's work that connects to it, then name the role. Never open with "I am writing to", "I am excited",
     "Je me permets", "Par la présente", "Actuellement étudiant".
  2. One or two pieces of evidence from the master CV: the user's own part, the master's numbers, unchanged.
  3. Why this firm and team, from the posting or the firm's own words (no generic praise).
  4. Availability (from the profile: start date, length) and one concrete line on how the user would help this team.
- Facts only from the master CV and the profile. A skill the posting asks for and the master doesn't show stays out.
- Specific, not generic: the posting's own elements (desk, strategy, products, markets, programme) in its own words, and the
  experiences most relevant to this role, each with its own company, title and dates: never merge two positions into
  one sentence that makes them one job. A signed future role is said in the future tense. Same rules as
  written-answers.md, which also says what to do when a question asks for a fact no source holds.
- The checks see numbers, names, titles and dates, not qualifiers: reread each sentence against its master line for
  details the master doesn't give ("1st/74" is not "first of 74 teams"; a company is not "the fund" unless the master
  says so).
- The user's writing rules (folder.md, "Writing") and house rules (no long dash when cv-rules.json says so).

## Build and check

Write it with the Write tool as `<scratch>/cover-letter.txt`, then:

```
python scripts/cover_letter.py "<scratch>/cover-letter.txt" --profile "<folder>/profile.json" --master "<folder>/cv/<main>.tex" --company "<Company>" --role "<Role>" --posting "<job folder>/job-posting.md" --out "<scratch>/Firstname_Lastname_Cover_Letter_Company.pdf"
```

- Change everything under `fix` (invented numbers, stock opening, company not named, too long, house rules).
- `review`: a term from the posting may name the company's work, never a skill of the user's; a term from nowhere goes.
- For a form with a single upload box that wants both, add `--combine "<the checked CV PDF>"`: it writes the CV followed
  by the letter as one PDF.
- Exit 3 (no LaTeX here): give the user the text to paste, or make a .docx with the docx skill.
- Save into the job folder: the PDF and cover-letter.txt (an earlier letter goes to `_old/` first).

When the form has a text box for the letter instead of an upload, paste the same text (without the greeting line if the
box says so).
