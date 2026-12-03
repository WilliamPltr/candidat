// Driver: ARIA comboboxes (a text box and a list of suggestions: Oracle, React selects) and
// Workday prompts (type, Enter, choose among the results; "Type to Add Skills" takes several).
import { isVisible, comboboxValue, comboboxSelections } from "../extract.js";
import { bestMatch, chooseOption, excluded } from "../match.js";
import { normalizeText } from "../../shared/normalize.js";
import { key, leave, mouse, sleep, waitUntil } from "./events.js";
import { typeText } from "./text.js";

// Suggestions, not the values already chosen (Workday shows those as options too).
const OPTION_SELECTOR = '[role="option"]:not([data-automation-id="selectedItem"]), [role="gridcell"]';

// The suggestion list the box controls (aria-controls / aria-owns), else an open listbox nearby.
function comboboxList(el) {
  const root = el.getRootNode();
  for (const attr of ["aria-controls", "aria-owns"]) {
    for (const id of (el.getAttribute(attr) ?? "").split(/\s+/).filter(Boolean)) {
      const list = root.getElementById?.(id) ?? el.ownerDocument.getElementById(id);
      if (list) return list;
    }
  }
  // Else the list holding options nearest to the box (its field first), then any open one.
  const lists = [...el.ownerDocument.querySelectorAll('[role="listbox"]:not([hidden]), [role="grid"]:not([hidden])')]
    .filter((l) => l.querySelector(OPTION_SELECTOR) && isVisible(l));
  for (let node = el.parentElement; node; node = node.parentElement) {
    const near = lists.find((l) => node.contains(l));
    if (near) return near;
  }
  return lists[0] ?? null;
}

// "No Items.", "Aucun résultat": a message shown as an option.
const NO_RESULT = /^(no (items?|results?|matches|options)|nothing found|aucun|aucune)\b/i;
// A list still asking the server ("Loading...", "Searching..."): its answer is on the way.
const LOADING = /^(loading|searching|chargement|recherche en cours)\b/i;
const loadingList = (el) => { const list = comboboxList(el); return Boolean(list) && !list.querySelector(OPTION_SELECTOR) && LOADING.test(list.textContent.trim()); };
// What an option says: its own text, or, when it is laid out in separate blocks (Ashby's schools:
// name, country, web domain), its first block, the name a person reads and the box then holds.
export function optionLabel(option) {
  const blocks = [...option.querySelectorAll("*")].filter((n) => !n.children.length && n.textContent.trim());
  const squash = (s) => s.replace(/\s+/g, "");
  // Every letter of the option sits in those blocks (not a highlighted part of one name: "<mark>ESS</mark>EC").
  if (blocks.length >= 2 && squash(blocks.map((n) => n.textContent).join("")) === squash(option.textContent)) return blocks[0].textContent.trim();
  return option.textContent.trim();
}
const listSignature = (el) => [...(comboboxList(el)?.querySelectorAll(OPTION_SELECTOR) ?? [])].map((o) => o.textContent.trim()).join("|");

// Suggestions once they stop changing. `previous`: the list shown before the search, still on
// screen until the page answers (Workday keeps the last results until Enter is processed).
async function comboboxOptions(el, { timeoutMs = 3000, pollMs = 100, previous = null } = {}) {
  let last = null;
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    const list = comboboxList(el);
    const options = list ? [...list.querySelectorAll(OPTION_SELECTOR)].filter((o) => o.getAttribute("aria-disabled") !== "true") : [];
    const signature = options.map((o) => optionLabel(o)).join("|");
    // The list says it found nothing ("No options", shown as text and not as an option): no need to
    // wait for more, once it had a moment to answer.
    if (!options.length && waited >= 300 && list && NO_RESULT.test(list.textContent.trim())) return [];
    // Still the previous list, unless it stays: two searches can give the same answer ("No Items.").
    if (previous !== null && signature === previous && waited < 1000) {
      last = null;
      continue;
    }
    if (options.length && signature === last) return options.filter((o) => !NO_RESULT.test(o.textContent.trim()));
    last = signature;
  }
  return [];
}

const pillsOf = (el) => [...(el.closest('[data-automation-id="multiSelectContainer"]')?.querySelectorAll('[data-automation-id="selectedItem"]') ?? [])];
const liveInput = (el) => el.isConnected ? el : (el.id ? el.ownerDocument.getElementById(el.id) : null);

// Did the box take this suggestion? A Workday prompt shows it as a chosen item; a plain combobox
// shows it as its value, or has closed its list.
function chosen(el, text) {
  el = liveInput(el);
  if (!el || el.getAttribute("aria-invalid") === "true") return false;
  const selected = comboboxSelections(el);
  if (selected?.some(value => normalizeText(value) === normalizeText(text))) return true;
  const held = comboboxValue(el) ?? "";
  // A country-code widget may keep "+33" while its selected option says "+33 (France)".
  const code = /^\+\d{1,4}$/.test(held) && /(?:^|[\s(])(\+\d{1,4})(?=\s|\)|$)/.exec(text)?.[1];
  return normalizeText(held) === normalizeText(text) || Boolean(code && code === held);
}

// Clicks the suggestion with this text and checks the box took it. Long lists are redrawn while
// they load (Workday schools): the node clicked may already be gone, so it is found again by text.
async function clickSuggestion(el, text) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const option = [...(comboboxList(el)?.querySelectorAll(OPTION_SELECTOR) ?? [])].find((o) => optionLabel(o) === text);
    if (!option) return chosen(el, text);
    // The element that reacts is sometimes inside the option (Workday's list item node).
    const target = option.querySelector('[data-automation-id="promptLeafNode"], [data-uxi-widget-type="multiselectlistitem"]') ?? option;
    mouse(target, "mousedown");
    mouse(target, "mouseup");
    mouse(target, "click");
    await sleep(300);
    if (chosen(el, text)) return true;
  }
  return false;
}

// What to type to get suggestions: each term, then its first word and its first letters (lists
// that search "contains" find nothing for a long official name).
// Each query comes with the rank of the term it stands for: its results may only answer that term
// or a better one ("Data Science & Finance" listing "Finance" must not beat "Data Science").
function comboboxQueries(terms) {
  // Full names first ("Alpha Paris" finds it where "Alpha" lists hundreds), then the shorter forms.
  const queries = [...terms.map((t, k) => [t, k]), ...terms.map((t, k) => [t.split(/\s+/)[0], k]), ...terms.map((t, k) => [t.slice(0, 8), k])];
  const seen = new Set();
  return queries.map(([q, k]) => [q.trim(), k]).filter(([q]) => q.length >= 2 && !seen.has(q) && seen.add(q)).slice(0, 10);
}

// Closes the suggestion list (Escape, as a person would) and leaves the box.
function close(el) {
  if (comboboxList(el) || el.getAttribute("aria-expanded") === "true") {
    key(el, "keydown", "Escape");
    key(el, "keyup", "Escape");
  }
  leave(el);
}

// A list that opens on a click and holds its choices (react-select, Oracle's code list): read it
// before typing anything. Returns the text chosen; `false` when the list is short, so complete, and
// holds nothing that fits (typing would find nothing more); `null` when typing may still help.
async function chooseListed(el, terms, exclude, choice, listedOut) {
  el.focus?.();
  mouse(el, "mousedown");
  mouse(el, "mouseup");
  mouse(el, "click");
  let listed = await comboboxOptions(el, { timeoutMs: 700 });
  if (!listed.length) return null;
  for (let depth = 0; depth < 3; depth++) {
    const texts = listed.map((o) => optionLabel(o));
    listedOut?.push(...texts.slice(0, 20));
    // Some prompts open a category, then a leaf ("Career Websites" > company website).
    const index = choice ? chooseOption(texts, choice) : bestMatch(texts.map((t) => (excluded(t, exclude) ? "" : t)), terms);
    const text = index >= 0 ? texts[index] : null;
    if (!text) break;
    if (await clickSuggestion(el, text)) {
      close(el);
      return text;
    }
    const next = await comboboxOptions(el, { timeoutMs: 700 });
    if (!next.length || next.map((o) => optionLabel(o)).join("|") === texts.join("|")) break;
    listed = next;
  }
  if (listed.length <= 60) {
    close(el);
    return false;
  }
  return null;
}

// Types each term until a suggestion matches one of them, then clicks it like a person would.
// Returns the text chosen, or false.
export async function fillCombobox(el, terms, exclude = [], { short = true, choice = null, listedOut = null } = {}) {
  if (choice) choice = { ...choice, exclude: [...(choice.exclude ?? []), ...exclude] };
  const initial = el.value ?? "";
  if (short) {
    const listed = await chooseListed(el, terms, exclude, choice, listedOut);
    if (listed !== null) return listed;
  }
  if (el.readOnly) { close(el); return false; }
  // `short: false` (one skill among many, in a box that may take free text): one clean name only.
  const queries = short ? comboboxQueries(terms) : [[terms[0], 0]];
  // A name no list holds (a small school) must not cost ten searches: a few seconds at most.
  const deadline = Date.now() + 5000;
  for (const [i, [term, rank]] of queries.entries()) {
    if (i >= 2 && Date.now() > deadline) break;
    const allowed = terms.slice(0, rank + 1);
    el.focus?.();
    mouse(el, "click");
    const before = listSignature(el);
    await typeText(el, term, { blur: false, keys: true });
    const pick = (options) => {
      const texts = options.map(o => optionLabel(o));
      return choice ? chooseOption(texts, { ...choice, candidates: allowed })
        : bestMatch(texts.map(t => excluded(t, exclude) ? "" : t), allowed);
    };
    // Lists that filter while typing answer at once; those that search on Enter never do.
    let options = await comboboxOptions(el, { timeoutMs: 400, previous: before || null });
    // Lists that search on the server show "Loading..." first: wait for their answer.
    if (!options.length && loadingList(el)) {
      await waitUntil(() => !loadingList(el), 3000);
      options = await comboboxOptions(el, { timeoutMs: 600, previous: before || null });
    }
    let index = pick(options);
    let text = index >= 0 ? optionLabel(options[index]) : null;
    if (text && (await clickSuggestion(el, text))) {
      close(el);
      return text;
    }
    // React selects filter as we type; Enter accepts their highlighted option rather than
    // launching a search. Never press it merely because none of the results matched.
    if (!el.closest('[data-automation-id="multiSelectContainer"]') && comboboxSelections(el) !== null) continue;
    // A list that already answered the typed text (fresh suggestions, none fitting) filters as we
    // type: Enter would only accept its highlighted line. Only Workday prompts search on Enter.
    const workday = Boolean(el.closest("[data-automation-id]"));
    if (!workday && options.length && listSignature(el) !== before) continue;
    // A box that suggests while typing (aria-autocomplete) and found nothing: Enter would find no more.
    if (!workday && el.getAttribute("aria-autocomplete") === "list" && !options.length && !loadingList(el)) continue;
    // Prompts that search on Enter (Workday): when nothing shown matches or the click did not
    // take (a list shown while typing, or the previous search's results), validate the typed
    // text and choose in the fresh results.
    const typed = listSignature(el);
    const beforePills = new Set(pillsOf(el).map(p => p.textContent.trim()));
    key(el, "keydown", "Enter");
    key(el, "keyup", "Enter");
    // Boxes that take free text (Workday skills) add what was typed on Enter: done.
    if (await waitUntil(() => pillsOf(el).some(p => !beforePills.has(p.textContent.trim())), 300)) {
      const added = pillsOf(el).filter(p => !beforePills.has(p.textContent.trim()));
      const texts = added.map(p => p.textContent.trim());
      const index = choice ? chooseOption(texts, { ...choice, candidates: allowed }) : bestMatch(texts, allowed);
      // Enter can accept a stale highlighted result instead of the typed search. Confirm the
      // actual new pill; remove only an unexpected value this attempt just added, if supported.
      if (index < 0) {
        for (const pill of added) pill.querySelector('[data-automation-id="DELETE_charm"]')?.click();
        close(el);
        return false;
      }
      close(el);
      return texts[index];
    }
    options = await comboboxOptions(el, { timeoutMs: 4000, pollMs: 80, previous: typed || null });
    index = pick(options);
    text = index >= 0 ? optionLabel(options[index]) : null;
    if (text && (await clickSuggestion(el, text))) {
      close(el);
      return text;
    }
  }
  // Nothing matched: put back what was there rather than leave a typed text no list accepts.
  if (el.value !== initial) {
    await typeText(el, initial, { blur: false, keys: true });
    const options = initial ? await comboboxOptions(el, { timeoutMs: 1500 }) : [];
    const index = bestMatch(options.map((o) => optionLabel(o)), [initial]);
    if (index >= 0) mouse(options[index], "click");
  }
  close(el);
  return false;
}

const read = (field) => { const el = liveInput(field.element); return el ? comboboxValue(el) : null; };

export const comboboxDriver = {
  name: "combobox",
  detect: (entry) => entry.field.kind === "combobox" && !entry.multiple && entry.search?.length > 0,
  read,
  options: () => null, // only known through the search

  // The text chosen in the list.
  async write(entry) {
    // What the list offered is kept for the trace: it shows why nothing fitted.
    entry.listed = [];
    return fillCombobox(entry.field.element, entry.search[0], entry.exclude, { choice: entry.choice, listedOut: entry.listed });
  },

  // The box holds what was chosen.
  async verify(entry, chosenText) {
    const el = entry.field.element;
    return waitUntil(() => chosen(el, chosenText), 300);
  },
};

// Several values in one prompt (Workday "Type to Add Skills"): one search per value.
export const comboboxMultiDriver = {
  name: "combobox-multiple",
  detect: (entry) => entry.field.kind === "combobox" && Boolean(entry.multiple) && entry.search?.length > 0,
  read,
  options: () => null,

  async write(entry) {
    let added = 0;
    for (const terms of entry.search) if (await fillCombobox(entry.field.element, terms, entry.exclude, { short: false })) added++;
    return added > 0 ? added : false;
  },

  // Each value is checked as it is chosen (clickSuggestion); here, something was added.
  async verify(entry, added) {
    const el = liveInput(entry.field.element);
    return Boolean(el) && added === entry.search.length && pillsOf(el).length >= entry.search.length;
  },
};
