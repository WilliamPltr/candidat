# Batch runs: one subagent per posting

Use the subagent tool (Agent or Task, type `general-purpose`) when it exists; without it, apply to the postings one after
the other in this conversation.

- **Keep this conversation small.** You pick the queue, start subagents, relay what the user must do, and in Submit mode
  click Submit. You never fill a form or tailor a CV here.
- **Models.** Every text the employer reads (CV, cover letter, written answers) is written by the default model (Opus):
  this conversation or a tailoring subagent, never a filling subagent. Filling and check subagents: `sonnet` (medium
  effort) when the tool lets you choose: they upload, click and paste the texts prepared in the job folder, nothing
  more. A question with no prepared answer goes back to you (their "Questions:" line): write the answer here or in a
  tailoring subagent, save it in written-answers.md, then start a new filling subagent to paste it.
- **Short messages.** When a subagent replies and the user has nothing to do, one line ("Acme : prête dans son onglet.")
  or nothing. Relay only what the user must do, in your words.
- Never schedule wakeups or loops: each subagent tells you when it finishes.

## The run

1. **Queue.** `python scripts/queue.py pick "<folder>/jobs.txt" --n <N> --tracker "<folder>/tracker.xlsx"` returns the next
   N links (two per company per day at most, links already in the tracker moved below `# done`). For links the user just
   gave, use those.
2. **Fetch** each with posting.py into `<scratch>/postings` (in parallel, with `--master`). Drop closed postings and visa `no` (log
   `Skipped` with the reason, move the link below `# done` with `queue.py done`). Take the next links to keep N.
3. **Tailor**: one subagent per posting with the tailoring prompt, all at once.
4. **Checkpoint**: one message for the batch: per posting, the angle in a line, gaps, visa notes, overlaps with a signed role; then the drafted written
   answers. Skip in auto mode.
5. **Sign-ins**: open one tab per site that needs an account (Workday, iCIMS, Taleo, SuccessFactors...) at its sign-in page,
   and tell the user in one message: "Connecte-toi (ou crée un compte) dans ces onglets, puis laisse-les : Acme (Workday),
   Globex (iCIMS)." Each company's site needs its own account.
6. **Fill**: one filling subagent per application with the filling prompt, all at once; a form behind a sign-in waits for
   the user's "c'est bon".
7. **Hand-off**: one message: one line per tab with what's needed, then every open question grouped so one answer covers
   all forms. Before sending, check each question against profile.json yourself; start that form's next subagent at once
   for the ones it answers.
8. **Continue**: when the user answers, a new filling subagent per application, with what they did and their answers
   ("The user said: ..."). Never message a running subagent; never send one back to a page it saved.
9. **Submit** (Submit mode only): a check subagent per application on its last page (submitting.md "The check before
   Submit"), then you click Submit in each tab whose check passed and look for the confirmation, as submitting.md says.
10. **Report**: one line per posting: submitted (time), ready in its tab, needs you (what), skipped (why).

## Sharing the browser

- Create the tab group first (your browser tool's tab context), keep its first tab blank and open; every other tab is
  opened with the tab-creation tool.
- Each subagent gets its own tab, passes that tab's id on every browser action, and never touches another tab.
- If subagents report clicks that didn't take or missing tabs, let the running ones finish, then fill the rest one at a
  time.

## Tailoring prompt

```
Tailor the CV for one posting, following the candidat-apply skill (SKILL.md step 3, references/tailoring.md and
references/latex.md; read the user's notes and cv-rules.json in cv/ first).
- Job-search folder: <folder>
- Posting file: <scratch>/postings/<file>.md (copy it into the job folder as job-posting.md)
- Job folder: <folder>/Applications/<YYYY-MM-DD Company - Role>/
- Scratch: <scratch>/<company-role>/
- Mode: <Review | Fill all | Submit>
Do the eligibility check (SKILL.md step 2) first; if it rules the user out, reply "Eligibility: skip: <reason>" and stop.
Then tailor, check until `fix` is empty, look at the page, save CV, cv-src/, changes.md; write the written answers
(references/written-answers.md, checked with scripts/answers.py, saved as written-answers.md in the job folder) and the
cover letter when needed. Don't open the application form, don't touch the tracker, don't start subagents.
Reply in at most 10 lines: Eligibility, CV file, angle, gaps, written answers drafted (count), letter (file or none),
anything the user must decide.
```

## Filling prompt

```
Fill one application, following the candidat-apply skill (references/filling.md; and references/submitting.md in Fill
all or Submit mode). You never click Submit.
- Mode: <Review | Fill all | Submit>   <"The user said: ..." lines>
- Application form: <URL>
- Tab: <open a new tab of your own | continue in tab <id>: the user signed in there | continue in tab <id>: <what the user did>, answers: <...>>
- Job folder: <folder>/Applications/<...>/ (CV, letter, written answers, application-record.md)
- Profile: <folder>/profile.json
Upload the CV and letter through the Candidat panel, click Remplir, finish what the report leaves, go
through the steps with Étape suivante vérifiée, write application-record.md page by page, log the tracker row.
Written answers: paste the prepared ones from written-answers.md, word for word. Never write a new text yourself,
even a short one: an open question with no prepared answer goes under "Questions" with its exact wording and limit.
Pass your tab's id on every browser action; never use another tab.
Reply in at most 8 lines: Status (ready | needs the user | stopped), Tab: <id> <address>, For the user: <what, one line
each>, Questions: <exact wording, form>, Submit check: <passed | failed: which> (Submit mode).
```
