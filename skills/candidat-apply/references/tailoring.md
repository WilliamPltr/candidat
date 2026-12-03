# Tailoring the CV to a posting

One page that shows, to a recruiter skimming for ten seconds and to an ATS searching keywords, that the user has done
what this role needs. Choose, order and rewrite; never add a fact. Every line must be something the user can defend in an
interview with the person who hired them for that job.

Work only from the master (cv/): never from CVs, sources or changes.md of other job folders.

## Three passes

1. **The angle.** Write down for yourself the three to five things this team will judge on, in the posting's own words
   ("financial modelling and valuation", "bond markets", "Excel/VBA", "client-facing communication", "French and English").
   In finance, read the desk or team (DCM, M&A, S&T, Risk, Asset Management, Private Equity, Quant) and what the analyst
   actually does there.
2. **Choose and order** what goes on the page (sections below), strongest evidence first within the master's rules on
   order (a house rule such as "reverse chronological in Experience" wins over relevance: then relevance decides only
   which bullets lead inside each entry).
3. **Rewrite every kept bullet for that angle** (next section).

When the check says more than about half the bullets are word for word, redo pass 3, unless the master already leads with
what this posting wants (say so in changes.md).

## Rewrite every kept bullet

For each kept bullet:

- **Its job**: which of the three to five things it proves.
- **Lead with that**: the action, then the posting's word for the skill when it is true of what the user did
  ("Stress-tested a bond portfolio under rate shocks" for a risk role; "Priced options in Python" for a quant role).
- **Pull the matching facts forward** from that entry. You may merge two bullets of the same entry or split one, as long
  as every fact comes from the master and the entry keeps its bullets ("Bullets per entry").
- **End with the master's result** (amounts, percentages, time saved, clients, ranks) when it has one.
- **Word for word** only when it already leads with what this posting wants.

The same master bullet, three postings (fictional master: "Wrote VBA macros consolidating weekly loan reports, cutting
preparation time by 40%", from a leveraged finance internship):

| Posting | Rewritten |
|---|---|
| Leveraged finance analyst | Consolidated the desk's weekly loan reports with VBA macros, cutting preparation time by 40% |
| Data / automation | Wrote VBA macros consolidating weekly loan reports, cutting preparation time by 40% (kept: it already leads) |
| Operations / middle office | Cut weekly loan report preparation time by 40% by automating consolidation in VBA |

"The desk's" is fair because the entry's title says which desk. Versions for different roles must read
differently.

## What may never change

- Organisations, titles, places and dates (the check compares them with the master: `Entry changed` is a `fix`).
- Any number: GPA, amounts, percentages, team sizes, ranks, hours. No rounding, no combining, no new unit.
- School, degree title, courses (their master names), graduation date. Contact details.
- Scope: "contributed to" doesn't become "led", "assisted" doesn't become "managed", an incoming internship stays
  "Incoming" until it starts, a competition is not an employer.
- Anything the user's notes or cv-rules.json lock (`locked_phrases`, `forbidden_phrases`, `notes`).
- Details the master doesn't give, even small ones: who a result was for ("for the fund"), what a rank was among
  ("of 74 teams"), a place or a scale. The checks catch numbers, names, titles and dates, not these: before saving,
  read each rewritten bullet beside its master bullet.

What the posting wants and the master doesn't show goes in changes.md's gaps, never on the CV, not even in Skills.

## Mapping vocabulary honestly

Test: would the user's manager on that job agree the line describes what they did? A term flagged by the check that is
the posting's word for something the master shows ("credit analysis" for "reviewed 4 credit files with the Risk team")
is fair. A tool, number, product or responsibility the master doesn't have is not.

| Master says | Posting asks for | Good | Not allowed |
|---|---|---|---|
| Reviewed 4 credit files with the Risk team | Credit analysis | Reviewed 4 credit files with the Risk team | Led credit analysis on the bank's loan book |
| Priced vanilla options in Python for a course project | Derivatives pricing | Priced vanilla options in Python (course project) | Built a derivatives pricing library |
| Treasurer of the student union, €5K budget | Budgeting | Managed the student union's €5K budget as treasurer | Ran budgeting for a €5K organisation |
| Course: Econometrics | Statistics | (coursework line) Econometrics | Applied econometrics on desk data |

Synonyms are fine. Upgrades in seniority, ownership, tools or results are not.

## Page and section order

- One page, filled to the bottom when the master has enough ("Filling the page"). The master's margins, fonts and spacing
  unless squeezing.
- Education first while the user is a student. Then the master's other sections in its own order.
- Keep the master's section names (they are already ATS-standard when the check says nothing).

## Bullets per entry

- Every job, research role and activity keeps at least two bullets, unless the master gives it one (education lines,
  skills lines and one-bullet master entries don't count).
- When an entry's two bullets don't fit, drop the whole entry, except entries cv-rules.json keeps (`keep_entries`), a
  research role, and the user's current or incoming roles.
- A line or two free at the bottom is better than an entry with one bullet.

## Trimming to one page

When the check reports `lines_over`, cut about that many lines in one pass, in this order, then build again:

1. Award lines and honours that show nothing the posting asks for (keep at most one).
2. Activities, travel and interest lines that show nothing the posting asks for.
3. Third and later bullets on the less relevant entries.
4. The coursework lines down to the four most relevant courses (master names).
5. Long bullets shortened to one line, keeping every fact and number.
6. The least relevant entry beyond the user's current, incoming and finance roles: the whole entry.

Never cut the name and contact line, the current degree (school, degree, dates, GPA if shown), or the strongest match.

**Squeezing** (about six or fewer lines over and the next cut is a strong match): tighten wording first; then one or two
points less in existing `\vspace`, `itemsep` or gap commands (change only numbers in existing commands); then margins,
never below `min_margin_in`; font size last, never below `min_text_pt`. Mention any squeeze in changes.md.

## Filling the page

Done when the last line is within about a line of the bottom margin (or no lower than the master's own page), or nothing
left in the master fits. At `free_lines` 2 or more (the check compares with the master), add about that many lines, then
build again:

1. More bullets on the entries kept, most relevant first.
2. Split merges made only for space.
3. The next most relevant entry left out, with its bullets.
4. Keywords the user really has: more master courses, master skills the check lists as `in_master_not_resume`.
5. One more activity line, if it shows something the posting asks for.

Every addition goes through the rewrite pass. Never pad with unrelated material or stretch spacing.

## One line per bullet

When cv-rules.json says `one_line_bullets`, the check lists every bullet that wraps (`Bullet on two lines`). Shorten the
wording (drop filler, use the shorter synonym, move a clause to another bullet of the same entry) without losing a fact.
If a bullet cannot fit without losing a fact, keep the master's wording of it.

## ATS

- One column, standard section names, contact details as text in the body, links written out.
- Use the posting's exact wording for skills the user really has ("financial modelling" vs "financial modeling": the
  posting's spelling; "Excel" not "spreadsheets").
- The check's `keywords`: `in_resume` (shown), `in_master_not_resume` (bring back the ones that matter),
  `not_in_master` (gaps for changes.md, never CV content).
- Never hide keywords in white or tiny text. Never cut content to clear a layout flag.

## changes.md

`cvcheck.py` writes `<out>.changes.md` with the Reworded list. Replace each `<...>` slot (angle, what changed,
requirements covered, keywords covered and gaps, gaps with one way to address each), keep it short, and save it in the job
folder as `changes.md`. The Page line says "filled to the bottom" or why lines are free.

## Language of the CV

The master's language, always (a French posting does not make an English master French). If the user keeps a second
master in another language (cv-fr/), use it for postings in that language.

## Written answers and letters

The same evidence feeds the open questions of the form and the cover letter: see written-answers.md and cover-letter.md.
Pick for each question the experiences that answer it (the market-facing roles for "trading experience"), use the
posting's own elements, never merge two positions, and never state what the user lacks.

