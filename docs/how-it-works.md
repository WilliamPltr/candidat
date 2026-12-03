# How Candidat works

Candidat is a Firefox extension (Manifest V3) that fills job application forms from a local profile stored in `browser.storage.local`. I built it around a fixed sequence: extract form controls, match them against rules and past answers, write values through widget-specific drivers, and highlight anything that still needs a human check.

## Overview

```
 Web page (application form)
 +------------------------------+
 | content script               |   browser.runtime.sendMessage
 |  extract fields              | -------------------------------+
 |  match (rules, memory)       |                                v
 |  fill + highlight            |                    +--------------------------+
 |  watch + learn               | <----------------- | background script        |
 +------------------------------+                    |  LLM calls (Mistral /    |
                                                     |   Anthropic)             |
 Popup (icon)   -- "Remplir" --> background          |  storage access          |
                                 injects content     +--------------------------+
 Options        -- profile, API key, settings, memory
```

I only ask for `activeTab` and `scripting`, not permanent access to all sites. Because Firefox does not support ES modules in `executeScript({ files })`, the background script injects a small function that calls `import(browser.runtime.getURL("src/content/index.js"))` and runs `fillPage`, `clearMarks` or `capturePage`. That is why `src/content/*.js` and `src/shared/*.js` are listed in `web_accessible_resources`.

## Folder layout

```
manifest.json
package.json
profile.example.json      # template for the user profile (flat dotted keys)
src/
  background/
    index.js              # message router, content script injection, per-site job region
    llm.js                # batched LLM call (unmatched questions, CV parsing), llmCache
  content/
    index.js              # entry point: extract -> match -> fill -> highlight, second pass, watch
    extract.js            # DOM -> FieldDescriptor[] (Shadow DOM, radio/checkbox groups, split dates)
    match.js              # matching pipeline: autocomplete -> type -> rules -> country lists -> memory
    rules.js              # FR/EN label dictionary -> profile key, plus family VETOES
    availability.js       # explicit availability, internship month/duration/full-time questions
    company.js            # page company detection, {company} template substitution
    learn.js              # learns answers from user edits after a fill
    frames.js             # detects ATS forms embedded in an iframe (Greenhouse, Lever, iCIMS)
    eligibility.js        # visa check of the job posting, badge on the page
    items.js              # repeatable blocks: languages (Oracle), work/education/sites (Workday)
    fill.js               # facade re-exporting applyEntry, typeText, fillFile, waitForDependents
    drivers/              # one driver per widget type, shared contract (see Widget drivers)
    highlight.js          # status outlines and "À vérifier" / "À compléter" tags (Shadow DOM)
    job-context.js        # job region (EU / UK / Switzerland / US) read from the page
    capture.js            # sanitized page snapshot saved to fixtures/
    upload-state.js       # detects already-uploaded files kept by remote widgets
  popup/                  # popup.html, popup.css, popup.js
  options/                # options.html, options.css, options.js
  shared/
    memory.js             # answer memory: keys, intents, similarity, guardrails
    normalize.js          # label normalization (lowercase, no accents or punctuation)
    profile-schema.js     # profile sections, defaults, validation, LLM settings
    profile-path.js       # dotted-key reader ("education[0].school", "languages[*].language")
    phone.js              # phone number normalization and comparison with country code
    messages.js           # message names between popup, options, background and content
    candidat.css          # maps the UI onto the wp.css kit (assets/wp/)
scripts/
  analyze-fixtures.js     # npm run analyze: missing profile data and unmatched fields per fixture
  watch.js, bidi.js       # live WebDriver BiDi diagnostic tools
  debug/                  # probe scripts injected during a debug session
tests/
  pages/                  # synthetic pages mirroring real portal structures, no personal data
  *.test.js               # node --test + jsdom (fixtures.test.js runs only if fixtures/ exists)
fixtures/                 # saved real pages, ignored by git
```

## Field descriptor

`extract.js` turns every form control on the page into a `FieldDescriptor`:

```js
{
  fieldId: "string",          // stable id: data-automation-id, name, id, or CSS path
  element: HTMLElement,        // kept in the content script, never serialized
  kind: "text|email|tel|date|textarea|select|radio|checkbox|checkboxes|combobox|file",
  label: "string",            // <label> text, aria-label, placeholder, or nearby text
  name: "string|null",
  autocomplete: "string|null",
  options: ["string"] | null, // populated for select, radio, combobox
  required: true,
  section: "string|null",     // parent section heading (e.g. "Education")
  currentValue: "string|null"
}
```

The user profile lives in `browser.storage.local` under the `profile` key and follows `profile.example.json` at the repo root. Matching reads it through dotted paths (`identity.firstName`, `education[0].school`, `answers.workAuthorizationEU`).

## Matching pipeline

`match.js` runs each field through these steps in order:

1. Internal fields marked by the site ("hidden", "do not delete") are skipped.
2. `autocomplete` attribute (`given-name`, `family-name`, `email`, `tel`, `postal-code`, `address-level1`, and so on).
3. Input type (`email`, `tel`).
4. Label rules (`rules.js`) on the normalized label, optionally restricted to a section or field kind. Declarations (employee links, public official, US student visa) run first and only apply to choice fields. If a rule's family hits a veto in `VETOES` (third party such as manager or emergency contact, company info, birth, or another topic like "Email marketing experience"), that rule is skipped and later rules are tried.
5. Country lists recognized by their options (at least 100 options including France, Germany, Spain, Italy).
6. Answer memory (`shared/memory.js`), used only when no rule covers the field, or when a per-site user correction overrides a rule.
7. If nothing matches, the field is `unknown` and left empty (tagged "À compléter" only if required).
8. After filling, remaining unanswered questions (excluding data missing from the profile) go to the LLM in a single batched call (`background/llm.js`). Validated answers (existing option, within `maxLength`) are marked `ai`.

A few extra rules shape the final value. Repeated blocks ("Language Instance 2", second "University/School") map to index N in the profile list, with the second education block using `jointSchool` when `studyingAdditionalDegree` is true. Country-dependent questions (work authorization, sponsorship) use a common answer if all regions agree, otherwise the job region from the popup, page or per-site memory, marked `review`. Option matching tries exact equality, then whole words (shortest option), then substring inclusion; application source lists never pick trackable options (events, job fairs, referrals). If an ATS iframe (Greenhouse, Lever, iCIMS) holds more fields than the outer page, `frames.js` targets the iframe instead.

## Answer memory

`shared/memory.js` matches past answers in three ways. An exact question match is marked `filled`. A rephrased question (Dice similarity >= 0.75 on significant words) or a shared intent (27 FR/EN intents, plus one per skill level) is marked `review`. Memory rejects a match if a negation or number differs, if a short question changed topic, or if two close stored answers disagree. Sensitive questions only match word-for-word, and long text only fills long text (always `review`, substituting `{company}` from `company.js`).

After the 5 s watch finishes, `learn.js` listens for user edits using `isTrusted` events only. A non-rule question is saved for all sites; an extension-filled field edited by hand becomes a per-site correction; a memory or LLM answer left untouched when clicking Next or Submit is confirmed (promoting LLM answers into memory). Passwords, codes, signatures, card numbers and ID numbers are never stored.

## LLM call

`src/background/llm.js` is the last resort, and it is optional: without an API key in the options, the step is skipped. It supports Mistral (default) and Anthropic; the provider, keys and models are set in the options page and stored in `browser.storage.local`, never in the code.

- One call per page, with the questions nothing else answered (not the profile fields that are just missing a value: the profile is what the model would answer from anyway).
- The request holds the job (title, company, site), the profile without its stored PDF files, and the fields (question, kind, options, section, maxLength). The prompt asks for options copied exactly, short answers in the language of the question, essays written from profile facts only, and `null` when the profile does not settle a question. Page text is treated as data.
- Mistral: `POST https://api.mistral.ai/v1/chat/completions` in JSON mode. Anthropic: `POST https://api.anthropic.com/v1/messages` (`claude-haiku-5-5`, low effort) with the `anthropic-dangerous-direct-browser-access` header, since the call comes from the extension.
- The reply is parsed even when it is wrapped in prose or cut short, and only answers that fit their field are kept (an existing option, within `maxLength`, confidence of at least 0.5).
- Every question asked is cached in `llmCache`, `null` answers included, so filling the same form twice makes no second call.
- Answers go through the normal planning and drivers and get the `ai` status. If you leave one as it is and move on to the next step, it becomes a remembered answer.

The same file reads the CV for the options page ("Compléter le profil avec le CV"): the stored PDF goes to Anthropic with the empty profile as a template, and only the empty values of the profile are filled in.

## Visa check

When the popup opens, `src/content/eligibility.js` reads the posting (forms, labels and page chrome left out, so a question like "Will you require sponsorship?" is not taken for the employer's policy). Each sentence gets at most one signal: citizens only, security clearance, no sponsorship, right to work required, or sponsorship offered. The job's region comes from the page's location, or from the region the posting names most.

The verdict uses `answers.workAuthorization<Region>`, `answers.requiresSponsorship<Region>` and `identity.nationality` from the profile. If you can work in that region, "no sponsorship" does not rule you out. If you need a visa there, it does, and an offer of sponsorship makes it a yes. Citizenship requirements are checked against your nationality, and a clearance is always left to check. Nothing in the posting and no known region means no badge.

## Widget drivers

Each widget type has its own file in `src/content/drivers/` implementing the same contract: `detect(entry)`, `read(field)`, `options(field)`, `write(entry, ctx)`, `verify(entry, result)`, and an optional `retry(entry, result)`. `drivers/index.js` lists them from most specific to most general and runs `applyEntry`: pick driver, write, read back, and retry once if `verify` fails. If the page drops the value, `applyEntry` returns `false`, sets `entry.unverified`, marks the field for review, and lets the 5 s watch keep trying. Events are dispatched in the page context via `events.js`, with explicit focus events when the popup is open.

| Driver | Widgets | Verification |
|---|---|---|
| `text` | text inputs, textareas, `contenteditable` | reads value back (tolerates case, spaces, phone masks, truncation) and checks `aria-invalid` clears; retry pastes with explicit focus |
| `native-select` | `<select>`, waits for dependent selects (`waitForDependents`) | checks the chosen option on the live element |
| `select2` | Select2, direct catalog lookup or opened list | checks an option is selected |
| `combobox`, `combobox-multiple` | ARIA comboboxes, Workday search prompts, skills | checks box value or added pill |
| `listbox` | button-triggered lists (Workday), sub-lists | checks the button displays a choice |
| `radio` | native radios and ARIA pill buttons | checks the option is active (waits briefly for React pills) |
| `checkbox`, `checkbox-group` | single checkbox, checkbox group (never unchecked) | checks the box stays checked after 150 ms |
| `file` | `<input type="file">` | checks the attached file name |

Adding a widget means adding `drivers/xxx.js`, one line in `DRIVERS`, a synthetic page in `tests/pages/`, and a test.

## Filling rules

- Text: a plain box gets the whole value at once (`beforeinput`, native setter, `input`, `change`, real `blur`), like a paste. A box that reacts to keys (suggestions: `role=combobox`, `aria-autocomplete`, a datalist; masks: tel, number, date, `pattern`, `inputmode`, a placeholder like `MM/YYYY`) and every combobox search are typed character by character (`keydown`, `keypress`, `beforeinput`, native setter, `input`, `keyup`). Key by key in a plain box is avoided on purpose: some widgets rebuild a summary on each key (Workable's address line).
- Selects: native setter plus `input` and `change` (Select2 and jQuery listen to native events). If a select right below is empty or disabled (or a region list follows a country), `waitForDependents` waits for its options even if the page replaces the `<select>`, then re-reads the form.
- Second pass and watch: a second pass fills fade-in fields and previously empty selects. A 5 s background watch re-writes a value once if the page clears it afterward.
- Files: base64 PDF from storage -> `File` -> `DataTransfer` -> `input.files`, choosing CV or cover letter from the label. `upload-state.js` recognizes files already kept by remote upload widgets.
- Checkboxes: a group sharing a `name` is treated as a multi-choice question. A single checkbox is only checked for agreements (consents, privacy notices, certifications that the information is true, "I have read", signature boxes) when `acceptConsents` is on; a box stating a fact about the candidate is never one.
- Comboboxes that search on the server show "Loading...": the driver waits for the answer, never presses Enter in a list that suggests while typing (only Workday prompts search on Enter), and stops after about 5 s of searches for a name no list holds.
- Hard limits: the extension never clicks a submit button (the next-step button only from the panel, below) and never overwrites a field that already has a value.

## The Candidat panel (driven by Claude)

`src/bridge/bridge.js` is a classic content script, registered with `scripting.registerContentScripts` on the
application sites of `src/shared/bridge-hosts.js` (plus the sites added in the options) once the user turns on
"Pilotage par Claude" and grants them. It draws a panel (Shadow DOM frame; buttons, file boxes and report as light-DOM
children slotted into it, so a browser tool reads and clicks them like page content) and never touches the form: each
button sends a `BRIDGE_*` message to the background, which runs the content script in the frame holding the form.

- `BRIDGE_FILL`: the usual fill, with this tab's documents (`BRIDGE_DOCUMENT`, kept per tab in `storage.session`) over the
  stored ones, then `bridgeReport` (`src/content/next-step.js`) writes the plain-text report.
- `BRIDGE_ACK`: the fields to check of the last fill are confirmed.
- `BRIDGE_NEXT`: `guardedNext` clicks the one next button only when no required field is empty, the fields to check
  were confirmed, the page shows no error, its heading is not a final review, and exactly one button label is a next
  step and none of it a send (`src/shared/navigation-rules.js`, shared with the test pilot).
- Clicks count only when `isTrusted`; file boxes accept upload tools (their `change` event is not trusted), which can
  at worst change the file attached to that page's own form.

## Statuses and colours

`highlight.js` draws outlines and tags inside a Shadow DOM overlay. Clicking "Effacer les repères" removes them.

- `filled`: lime green outline.
- `review`: tangerine outline plus a small "À vérifier" tag.
- `unknown`: dashed strawberry outline plus an "À compléter" tag (required fields only).
- `ignored`: unrecognized optional field, no outline and excluded from counters.
- `ai`: grape outline plus an "IA · à vérifier" tag, filled by the LLM call.

## Diagnostic tools

- `npm run analyze [-- fixtures/x.html]`: lists missing profile data, unrecognized required fields, unmatchable options and ignored optional fields per fixture.
- Popup "Enregistrer la page": downloads a sanitized HTML snapshot (no scripts, styles, values or tokens) plus the last fill report into `fixtures/`.
- `npm run dev:debug`, `npm run watch`, `node scripts/bidi.js tabs|eval`: runs a dev Firefox controlled over WebDriver BiDi (port 9222), logs events to `~/.candidat-debug/logs/` without recording typed text, and inspects live pages. The `watch.js` relay on `127.0.0.1:9333` rejects requests carrying an `Origin` header or another `Host`.
- `npm run dev:profile`: pushes `profile.json` straight into the dev Firefox extension.
- `npm run dev:fill [-- --url <part>] [-- --open <public-url>] [-- --close]`: sends `FILL_PAGE` to a target tab via the open options page (`src/shared/sender.js` only allows extension pages to name a `tabId`) and prints the report without clicking inside the page. Requires `dev:debug`, `watch`, the options page open, and the optional dev-control permission granted once.
