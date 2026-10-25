// Driver: ARIA comboboxes (a text box and a list of suggestions: Oracle, React selects) and
// Workday prompts (type, Enter, choose among the results; "Type to Add Skills" takes several).
import { isVisible } from "../extract.js";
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
const listSignature = (el) => [...(comboboxList(el)?.querySelectorAll(OPTION_SELECTOR) ?? [])].map((o) => o.textContent.trim()).join("|");

// Suggestions once they stop changing. `previous`: the list shown before the search, still on
// screen until the page answers (Workday keeps the last results until Enter is processed).
async function comboboxOptions(el, { timeoutMs = 3000, pollMs = 100, previous = null } = {}) {
  let last = null;
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    const list = comboboxList(el);
    const options = list ? [...list.querySelectorAll(OPTION_SELECTOR)].filter((o) => o.getAttribute("aria-disabled") !== "true") : [];
    const signature = options.map((o) => o.textContent.trim()).join("|");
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

// Did the box take this suggestion? A Workday prompt shows it as a chosen item; a plain combobox
// shows it as its value, or has closed its list.
function chosen(el, text) {
  const pills = el.closest('[data-automation-id="multiSelectContainer"]') ? pillsOf(el) : null;
  if (pills) return pills.some((p) => p.textContent.trim() === text);
  return normalizeText(el.value) === normalizeText(text) || !comboboxList(el)?.querySelector(OPTION_SELECTOR);
}

// Clicks the suggestion with this text and checks the box took it. Long lists are redrawn while
// they load (Workday schools): the node clicked may already be gone, so it is found again by text.
async function clickSuggestion(el, text) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const option = [...(comboboxList(el)?.querySelectorAll(OPTION_SELECTOR) ?? [])].find((o) => o.textContent.trim() === text);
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
  const listed = await comboboxOptions(el, { timeoutMs: 700 });
  if (!listed.length) return null;
  const texts = listed.map((o) => o.textContent.trim());
  listedOut?.push(...texts.slice(0, 20));
  // With the entry's choice rules (yes/no answers, preference order, exclusions); else the terms.
  const index = choice ? chooseOption(texts, choice) : bestMatch(texts.map((t) => (excluded(t, exclude) ? "" : t)), terms);
  const text = index >= 0 ? texts[index] : null;
  if (text && (await clickSuggestion(el, text))) {
    close(el);
    return text;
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
  const initial = el.value ?? "";
  if (short) {
    const listed = await chooseListed(el, terms, exclude, choice, listedOut);
    if (listed !== null) return listed;
  }
  // `short: false` (one skill among many, in a box that may take free text): one clean name only.
  const queries = short ? comboboxQueries(terms) : [[terms[0], 0]];
  for (const [term, rank] of queries) {
    const allowed = terms.slice(0, rank + 1);
    el.focus?.();
    mouse(el, "click");
    const before = listSignature(el);
    await typeText(el, term, { blur: false });
    const pick = (options) => bestMatch(options.map((o) => (excluded(o.textContent, exclude) ? "" : o.textContent.trim())), allowed);
    // Lists that filter while typing answer at once; those that search on Enter never do.
    let options = await comboboxOptions(el, { timeoutMs: 400, previous: before || null });
    let index = pick(options);
    let text = index >= 0 ? options[index].textContent.trim() : null;
    if (text && (await clickSuggestion(el, text))) {
      close(el);
      return text;
    }
    // Prompts that search on Enter (Workday): when nothing shown matches or the click did not
    // take (a list shown while typing, or the previous search's results), validate the typed
    // text and choose in the fresh results.
    const typed = listSignature(el);
    const pills = pillsOf(el).length;
    key(el, "keydown", "Enter");
    key(el, "keyup", "Enter");
    // Boxes that take free text (Workday skills) add what was typed on Enter: done.
    if (await waitUntil(() => pillsOf(el).length > pills, 300)) {
      close(el);
      return term;
    }
    options = await comboboxOptions(el, { timeoutMs: 4000, pollMs: 80, previous: typed || null });
    index = pick(options);
    text = index >= 0 ? options[index].textContent.trim() : null;
    if (text && (await clickSuggestion(el, text))) {
      close(el);
      return text;
    }
  }
  // Nothing matched: put back what was there rather than leave a typed text no list accepts.
  if (el.value !== initial) {
    await typeText(el, initial, { blur: false });
    const options = initial ? await comboboxOptions(el, { timeoutMs: 1500 }) : [];
    const index = bestMatch(options.map((o) => o.textContent.trim()), [initial]);
    if (index >= 0) mouse(options[index], "click");
  }
  close(el);
  return false;
}

const read = (field) => (pillsOf(field.element).map((p) => p.textContent.trim()).join(", ") || field.element.value || null);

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
    return !el.isConnected || waitUntil(() => chosen(el, chosenText), 300);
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
  async verify(entry) {
    return pillsOf(entry.field.element).length > 0 || !entry.field.element.isConnected;
  },
};
