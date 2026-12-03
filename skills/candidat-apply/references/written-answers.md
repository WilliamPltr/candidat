# Written answers

The open questions of a form ("Why us?", "Detail any trading experience", "What would you bring?") are written by the
default model (SKILL.md, "Who writes"), saved in the job folder as `written-answers.md`, checked with `answers.py`, and
pasted word for word by whoever fills the form.

## The file

One section per question: its exact wording as the title, an optional limit line, the answer as it will be pasted.

```
# Written answers: Analyst Intern at Acme Capital

## In 300 words or less, please state why you are interested in this programme at Acme Capital:
Limit: 300 words
The Relative Value desk ...

## Please detail any specific trading experience, including managing a personal or family portfolio:
I have not traded on a personal account. The closest work is ...
```

Questions come from job-posting.md (Greenhouse and Lever publish them; posting.py lists them) and from the form itself
once it is open. A question met in the form without a prepared answer goes back to the writer: the filling subagent never
writes one.

## Facts: only from the sources

1. Every fact about the user comes from the master CV or profile.json: experiences, numbers, skills, languages, dates,
   and `answers.personalTrading`, `answers.personalFacts`, `answers.officePreferences`.
2. **A question asking for a fact no source holds** (a personal or family portfolio, a brokerage account, an office
   preference order, a sport, a hobby the CV doesn't list): ask the user once, in one short message with the other open
   points, then save the answer in profile.json (`answers.personalTrading` for trading and investing, `answers.personalFacts`
   for the rest, one fact per line; `answers.officePreferences` as an ordered list). The next applications reuse it
   without asking. In auto mode, write the answer from what the sources hold and list the question in the report.
3. **Never state what the user lacks** ("I do not have a personal portfolio", "I have never used Bloomberg") unless
   profile.json says it. A gap is either left out or answered by the closest real experience ("The closest work is ...").
4. **Never reuse an example or a placeholder as a fact**: text between brackets in a prompt, a template or a posting
   ("[e.g. your brokerage account]", "<your school>") is a slot, not information about the user.
5. Numbers as the master writes them; titles, companies and dates unchanged.

## Make it specific

- **Use the posting's own elements**: the desk, team or strategy named, the products, markets or clients, the programme's
  structure, the office. One answer, one or two of them, said in the posting's words. "Why us" answered with praise any
  firm could receive ("a leading firm", "a dynamic environment") is rewritten.
- **Pick the most relevant experiences for the question**, not the most recent: for "trading experience", the market-facing
  roles first (a desk, a markets internship, even one that starts later: "In January I join the Debt Capital Markets
  desk of Acme Bank, on the trading floor"), then markets projects (a backtester, a trading competition); for "leadership", the roles
  where the user led people.
- **One experience at a time**: never merge two positions into one ("my internship in M&A and markets at X" when M&A was
  at X and markets at Y). Each fact keeps its own company, title and dates.
- **Future roles** (signed but not started) are said in the future tense with their start date, never as done.
- The question's limit, else 150 words at most; the posting's language; the user's writing rules (folder.md, "Writing").
- Answer the question asked first, in the first sentence; then the evidence.

## Check

```
python scripts/answers.py "<job folder>/written-answers.md" --master "<folder>/cv/<main>.tex" --profile "<folder>/profile.json" --posting "<job folder>/job-posting.md" --company "<Company>"
```

- `fix`: invented numbers, placeholders and bracketed text, claims about what the user lacks, personal facts no source
  holds, limits exceeded. Change every one (or ask the user and save the fact in profile.json, then check again).
- `review`: generic phrases, terms from nowhere, a "why" answer that names neither the company nor anything of the
  posting, over 150 words without a limit. Change each, or keep it for a reason you can give.
- The script does not see qualifiers or merged experiences: reread each answer against the master lines it uses.
