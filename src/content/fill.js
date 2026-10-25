import { isEditable, isVisible } from "./extract.js";
import { bestMatch, chooseOption, excluded } from "./match.js";
import { normalizeText } from "../shared/normalize.js";

// Writes values into fields. Never touches submit buttons: only text-like inputs, textareas,
// selects and radios are written.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const KEY_DELAY_MS = 4;
// Long texts (descriptions, drafts) are inserted in one go, like a paste, to stay fast.
const TYPE_MAX_LENGTH = 80;

function win(el) {
  return el.ownerDocument.defaultView;
}

// Firefox content scripts see the page through Xray wrappers: values set and events built from
// here do not always reach the page's own code as a person's would (Workday's React kept its
// fields empty). Both are done in the page's realm when it is reachable (wrappedJSObject).
const pageOf = (el) => win(el).wrappedJSObject ?? null;
const unwrap = (el) => el.wrappedJSObject ?? el;

function makeEvent(el, ctorName, type, init) {
  const page = pageOf(el);
  if (page && typeof page[ctorName] === "function") {
    return new page[ctorName](type, typeof cloneInto === "function" ? cloneInto(init, win(el)) : init);
  }
  const Ctor = win(el)[ctorName] ?? win(el).Event;
  return new Ctor(type, init);
}

const dispatch = (el, event) => unwrap(el).dispatchEvent(event);

// Use the native setter, otherwise React/Angular ignore the new value.
function setNativeValue(el, value) {
  const page = pageOf(el);
  const w = page ?? win(el);
  const proto = el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype
    : el.tagName === "SELECT" ? w.HTMLSelectElement.prototype
    : w.HTMLInputElement.prototype;
  const setter = (page ? page.Object : Object).getOwnPropertyDescriptor(proto, "value").set;
  setter.call(unwrap(el), value);
}

function fire(el, type) {
  dispatch(el, makeEvent(el, "Event", type, { bubbles: true }));
}

function key(el, type, char) {
  const special = char === "Enter" ? { code: "Enter", keyCode: 13, which: 13 }
    : char === "Escape" ? { code: "Escape", keyCode: 27, which: 27 } : {};
  dispatch(el, makeEvent(el, "KeyboardEvent", type, { key: char, bubbles: true, cancelable: true, ...special }));
}

function inputEvent(el, type, data, inputType) {
  dispatch(el, makeEvent(el, "InputEvent", type, { data, inputType, bubbles: true, cancelable: type === "beforeinput" }));
}

// Types the value character by character with key events, like a real keyboard (password managers
// do the same): autocomplete widgets, masks and dependent fields react as they would to a human.
export async function typeText(el, value, { blur = true } = {}) {
  if (isEditable(el)) return typeEditable(el, value);
  enter(el);
  fire(el, "focus");
  if (el.value) {
    setNativeValue(el, "");
    inputEvent(el, "input", null, "deleteContentBackward");
  }
  if (value.length > TYPE_MAX_LENGTH) {
    inputEvent(el, "beforeinput", value, "insertFromPaste");
    setNativeValue(el, value);
    inputEvent(el, "input", value, "insertFromPaste");
  } else {
    let typed = "";
    for (const char of value) {
      key(el, "keydown", char);
      key(el, "keypress", char);
      inputEvent(el, "beforeinput", char, "insertText");
      typed += char;
      setNativeValue(el, typed);
      inputEvent(el, "input", char, "insertText");
      key(el, "keyup", char);
      await sleep(KEY_DELAY_MS);
    }
  }
  fire(el, "change");
  if (!blur) return;
  leave(el);
}

// Enters the field like a person clicking into it. Without focus on the page (the popup has it),
// focus() fires nothing there, and widgets that act on the focused element (Workday's lists of
// boxes) ignore the click that follows: the events are then sent explicitly.
function enter(el) {
  el.focus?.();
  if (el.ownerDocument.hasFocus?.() ?? true) return;
  dispatch(el, makeEvent(el, "FocusEvent", "focusin", { bubbles: true }));
  dispatch(el, makeEvent(el, "FocusEvent", "focus", {}));
}

// Leaves the field like a person moving on: a real blur, so focusout handlers and validation run.
// While the extension's popup has the focus the page gets no focus events at all, and portals
// that save a field on blur (Workday) keep it empty: the events are then sent explicitly.
function leave(el) {
  const hadFocus = el.ownerDocument.hasFocus?.() ?? true;
  if (typeof el.blur === "function") el.blur();
  if (hadFocus) return;
  dispatch(el, makeEvent(el, "FocusEvent", "focusout", { bubbles: true }));
  dispatch(el, makeEvent(el, "FocusEvent", "blur", {}));
}

// --- ARIA comboboxes (text box + suggestion list: Oracle, Workday, React selects) ---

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

// Types each term until a suggestion matches one of them, then clicks it like a person would.
// Clicks the suggestion with this text and checks the box took it. Long lists are redrawn while
// they load (Workday schools): the node clicked may already be gone, so it is found again by text.
function chosen(el, text) {
  const pills = el.closest('[data-automation-id="multiSelectContainer"]')?.querySelectorAll('[data-automation-id="selectedItem"]');
  if (pills) return [...pills].some((p) => p.textContent.trim() === text);
  return normalizeText(el.value) === normalizeText(text) || !comboboxList(el)?.querySelector(OPTION_SELECTOR);
}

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

const selectedCount = (el) => el.closest('[data-automation-id="multiSelectContainer"]')?.querySelectorAll('[data-automation-id="selectedItem"]').length ?? 0;

async function waitUntil(check, timeoutMs, pollMs = 80) {
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    if (check()) return true;
    await sleep(pollMs);
  }
  return check();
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

export async function fillCombobox(el, terms, exclude = [], { short = true } = {}) {
  const initial = el.value ?? "";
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
    const pills = selectedCount(el);
    key(el, "keydown", "Enter");
    key(el, "keyup", "Enter");
    // Boxes that take free text (Workday skills) add what was typed on Enter: done.
    if (await waitUntil(() => selectedCount(el) > pills, 300)) {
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

// Closes the suggestion list (Escape, as a person would) and leaves the box.
function close(el) {
  if (comboboxList(el) || el.getAttribute("aria-expanded") === "true") {
    key(el, "keydown", "Escape");
    key(el, "keyup", "Escape");
  }
  leave(el);
}

// Rich-text editor: insertText goes through the editor's own input handling (Quill, ProseMirror,
// Draft.js). Without execCommand, the text is set directly with an input event.
function typeEditable(el, value) {
  const doc = el.ownerDocument;
  el.focus?.();
  const selection = doc.getSelection?.();
  if (selection) {
    selection.selectAllChildren(el);
  }
  let inserted = false;
  try {
    inserted = typeof doc.execCommand === "function" && doc.execCommand("insertText", false, value);
  } catch {
    inserted = false;
  }
  if (!inserted || el.textContent.trim() !== value.trim()) {
    el.textContent = value;
    inputEvent(el, "input", value, "insertText");
  }
  leave(el);
}

export function fillSelect(field, optionIndex) {
  const option = field.optionEls[optionIndex];
  if (!option) return false;
  const el = field.element;
  el.focus?.();
  setNativeValue(el, option.value);
  fire(el, "input");
  fire(el, "change"); // also updates Select2/jQuery widgets, which listen to the native change event
  leave(el);
  return true;
}

export function fillRadio(field, optionIndex) {
  const radio = field.optionEls[optionIndex];
  if (!radio) return false;
  // ARIA radio (a button acting as an option, never a submit button).
  if (radio.getAttribute("role") === "radio" && radio.tagName !== "INPUT") {
    if (radio.getAttribute("type") === "submit") return false;
    if (radio.getAttribute("aria-checked") !== "true") radio.click();
    leave(radio);
    return true;
  }
  if (radio.type !== "radio") return false;
  enter(radio);
  if (!radio.checked) radio.click();
  leave(radio);
  return true;
}

// Identity of a select's option list: changes when the page loads, replaces or empties it.
export function optionSignature(select) {
  const real = [...select.options].filter((o) => o.value !== "");
  return `${real.length}|${real[0]?.value ?? ""}|${real[real.length - 1]?.value ?? ""}|${select.disabled}`;
}

// The element currently in the page for a select we saw earlier: some portals replace the whole
// <select> when they reload its options, so it is found again by id or name.
function liveSelect(el) {
  if (el.isConnected) return el;
  const doc = el.ownerDocument;
  return (el.id && doc.getElementById(el.id)) || (el.name && doc.querySelector(`select[name="${CSS.escape(el.name)}"]`)) || null;
}

const hasRealOptions = (select) => [...select.options].some((o) => o.value !== "");

// Waits until one of the dependent selects is ready: its option list changed (loaded, swapped for
// the country's regions...) or it got enabled. A replaced element only counts once the new one has
// its options. Then waits for the list to stop moving and for the field to be visible again (some
// portals fade the field out and in). Resolves true when one changed, false after `timeoutMs`.
export async function waitForDependents(selects, { timeoutMs = 6000, quietMs = 400, pollMs = 100 } = {}) {
  const initial = selects.map((el) => ({ el, sig: optionSignature(el) }));
  const current = () => initial.map(({ el, sig }) => {
    const live = liveSelect(el);
    const ready = live && optionSignature(live) !== sig && (hasRealOptions(live) || live.disabled === false && el.disabled === true);
    return { live, ready };
  });
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(pollMs);
    const state = current();
    if (!state.some((s) => s.ready)) continue;
    let last = state.map((s) => (s.live ? optionSignature(s.live) : "")).join();
    for (;;) {
      await sleep(quietMs);
      const now = current().map((s) => (s.live ? optionSignature(s.live) : "")).join();
      if (now === last) break;
      last = now;
    }
    const until = Date.now() + 1500;
    while (Date.now() < until && current().some((s) => s.ready && !isVisible(s.live))) await sleep(pollMs);
    return true;
  }
  return false;
}

// Ticks the given options of a checkbox group. Never unticks anything.
export function fillCheckboxes(field, optionIndexes) {
  let changed = false;
  for (const i of optionIndexes) {
    const box = field.optionEls[i];
    if (!box || box.type !== "checkbox" || box.checked) continue;
    box.click();
    changed = true;
  }
  return changed;
}

// Puts a stored document (base64) into an <input type="file">, as if chosen by hand.
// Returns false when the page refuses it (the user then attaches it by hand).
export function fillFile(el, doc) {
  const w = win(el);
  try {
    const binary = atob(doc.data);
    let bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    // Firefox content scripts: hand the bytes to the page's compartment before building the File.
    if (typeof cloneInto === "function") bytes = cloneInto(bytes, w);
    const file = new w.File([bytes], doc.name, { type: doc.type || "application/pdf" });
    const transfer = new w.DataTransfer();
    transfer.items.add(file);
    el.files = transfer.files;
    fire(el, "input");
    fire(el, "change");
    return el.files?.length === 1 && el.files[0].name === doc.name;
  } catch (err) {
    console.warn("Candidat: file upload refused", err);
    return false;
  }
}

// --- Select2 lists whose options come from a search (AJAX) ---
// Done like a person: open the list, type in its search box, wait for the results, release the
// mouse on the best one (Select2 selects on mouseup). Never anything but the list's own elements.

function select2Container(el) {
  const next = el.nextElementSibling;
  return next?.classList?.contains("select2") ? next : null;
}

// Only lists that fetch their options from the server are searched; the others wait for their
// options to load (dependent lists, see waitForDependents). Unknown setups are searched.
function searchesRemotely(el) {
  try {
    const page = win(el).wrappedJSObject;
    const data = page?.jQuery?.(el.wrappedJSObject ?? el)?.data?.("select2");
    if (!data) return true;
    return Boolean(data.options?.options?.ajax);
  } catch {
    return true;
  }
}

function mouse(el, type) {
  dispatch(el, makeEvent(el, "MouseEvent", type, { bubbles: true, cancelable: true, button: 0, buttons: type === "mousedown" ? 1 : 0 }));
}

// The open list's search box: in the selection itself (multiple) or in the dropdown (single).
function openSearchField(el) {
  const container = select2Container(el);
  if (!container?.classList.contains("select2-container--open")) return null;
  if (el.multiple) return container.querySelector(".select2-search__field");
  return el.ownerDocument.querySelector(".select2-container--open .select2-dropdown .select2-search__field");
}

async function openSelect2(el) {
  const container = select2Container(el);
  const selection = container?.querySelector(".select2-selection");
  if (!selection) return null;
  if (!container.classList.contains("select2-container--open")) {
    // Single choice opens on mousedown, multiple choice on click.
    mouse(selection, "mousedown");
    mouse(selection, "mouseup");
    mouse(selection, "click");
  }
  for (let i = 0; i < 20 && !openSearchField(el); i++) await sleep(50);
  return openSearchField(el);
}

function closeSelect2(el, search) {
  if (!select2Container(el)?.classList.contains("select2-container--open")) return;
  if (search) dispatch(search, makeEvent(search, "KeyboardEvent", "keydown", { key: "Escape", keyCode: 27, which: 27, bubbles: true }));
}

// Results of the current search, once the page has answered (lists wait up to a second before
// asking the server) and they stop changing.
async function searchResults(el, before, { timeoutMs = 5000, pollMs = 100 } = {}) {
  const doc = el.ownerDocument;
  let last = null;
  let stable = 0;
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    const list = doc.querySelector(".select2-container--open .select2-results__options");
    if (!list || list.querySelector(".loading-results")) continue;
    const options = [...list.querySelectorAll(".select2-results__option")]
      .filter((o) => !o.classList.contains("select2-results__message") && o.getAttribute("aria-disabled") !== "true");
    const signature = list.textContent;
    // Still the results of the previous search (unless the new ones read the same, "No results").
    if (signature === before && waited < 2000) continue;
    stable = signature === last ? stable + 1 : 0;
    last = signature;
    if (stable >= 2) return options;
  }
  return [];
}

async function typeInSearch(search, term) {
  setNativeValue(search, "");
  inputEvent(search, "input", null, "deleteContentBackward");
  for (const char of term) {
    key(search, "keydown", char);
    setNativeValue(search, search.value + char);
    inputEvent(search, "input", char, "insertText");
    key(search, "keyup", char);
    await sleep(KEY_DELAY_MS);
  }
}

// The list's own data source (Select2's data adapter), asked directly: no dropdown opened, the
// page's request and cache are used. Firefox only (wrappedJSObject); null elsewhere.
function remoteSource(el) {
  try {
    const page = win(el).wrappedJSObject;
    const data = page?.jQuery?.(el)?.data?.("select2");
    return data?.dataAdapter?.query && data.options?.options?.ajax ? { page, adapter: data.dataAdapter } : null;
  } catch {
    return null;
  }
}

function queryRemote(source, term) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve([]), 8000);
    const done = (data) => {
      clearTimeout(timer);
      try {
        resolve([...(data?.results ?? [])].map((r) => ({ id: String(r.id), text: String(r.text) })));
      } catch {
        resolve([]);
      }
    };
    try {
      const callback = typeof exportFunction === "function" ? exportFunction(done, source.page) : done;
      const params = typeof cloneInto === "function" ? cloneInto({ term, page: 1 }, source.page) : { term, page: 1 };
      source.adapter.query(params, callback);
    } catch {
      clearTimeout(timer);
      resolve([]);
    }
  });
}

// Selects a result returned by the data source: Select2 shows the <option> once the select changes.
function chooseResult(el, { id, text }, multiple) {
  let option = [...el.options].find((o) => o.value === id);
  if (!option) {
    option = new (win(el).Option)(text, id, false, false);
    el.append(option);
  }
  if (!multiple) for (const o of el.options) o.selected = false;
  option.selected = true;
  fire(el, "change");
}

// Through the dropdown, like a person (when the data source cannot be reached).
async function pickThroughDropdown(el, terms) {
  for (const term of terms) {
    const search = await openSelect2(el);
    if (!search) return false;
    const before = el.ownerDocument.querySelector(".select2-container--open .select2-results__options")?.textContent ?? "";
    await typeInSearch(search, term);
    const options = await searchResults(el, before);
    const index = bestMatch(options.map((o) => o.textContent.trim()), terms);
    if (index >= 0 && options[index].getAttribute("aria-selected") !== "true") {
      mouse(options[index], "mouseup");
      await sleep(80);
      closeSelect2(el, openSearchField(el));
      return true;
    }
    closeSelect2(el, openSearchField(el));
  }
  return false;
}

// `groups`: one list of search terms per value, best first (single choice: one group). Returns
// the number of values added; values already held are never added twice.
export async function fillSelect2Search(el, groups, { multiple = false } = {}) {
  const source = remoteSource(el);
  let added = 0;
  let catalogue = null;
  for (const terms of groups) {
    const held = [...el.selectedOptions].map((o) => o.textContent.trim());
    if (bestMatch(held, terms) >= 0) continue;
    if (!source) {
      if (await pickThroughDropdown(el, terms)) added++;
    } else {
      // Short lists (languages) come whole with an empty search; others are searched term by term.
      catalogue ??= multiple ? [] : await queryRemote(source, "");
      let found = catalogue[bestMatch(catalogue.map((r) => r.text), terms)];
      for (const term of terms) {
        if (found) break;
        const results = await queryRemote(source, term);
        found = results[bestMatch(results.map((r) => r.text), terms)];
      }
      if (found) {
        chooseResult(el, found, multiple);
        added++;
      }
    }
    if (!multiple && added) break;
  }
  return added;
}

// --- Lists opened by a button (Workday "Select One") ---

// The open list: the one the button controls, else the visible listbox that appeared.
function openListbox(button) {
  const doc = button.ownerDocument;
  const id = button.getAttribute("aria-controls") || button.getAttribute("aria-owns");
  const own = id ? doc.getElementById(id) : null;
  if (own && own.querySelector('[role="option"]')) return own;
  return [...doc.querySelectorAll('[role="listbox"]')].find((l) => isVisible(l) && l.querySelector('[role="option"]')) ?? null;
}

async function listboxOptions(button, previous = "", { timeoutMs = 3000, pollMs = 100 } = {}) {
  let last = null;
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    const list = openListbox(button);
    const options = list ? [...list.querySelectorAll('[role="option"]')].filter((o) => o.getAttribute("aria-disabled") !== "true") : [];
    const signature = options.map((o) => o.textContent.trim()).join("|");
    if (options.length && signature === last && signature !== previous) return options;
    last = signature;
  }
  return [];
}

// Opens the list, clicks the option `choice` designates; when that option opens a sub-list
// (Workday sources: "Website" > "Company careers site"), chooses again in it, up to two levels.
export async function fillListbox(button, choice) {
  mouse(button, "mousedown");
  mouse(button, "mouseup");
  button.click();
  let previous = "";
  for (let level = 0; level < 3; level++) {
    const options = await listboxOptions(button, previous);
    if (!options.length) break;
    const texts = options.map((o) => o.textContent.trim());
    const index = chooseOption(texts, choice);
    if (index < 0) break;
    previous = texts.join("|");
    const option = options[index];
    mouse(option, "mousedown");
    mouse(option, "mouseup");
    option.click();
    await sleep(250);
    // Closed list: done. Still open with other options: a sub-list to choose in.
    if (!openListbox(button)) return true;
  }
  // Nothing (more) to choose: close the list without picking anything.
  const focused = button.ownerDocument.activeElement;
  if (focused) dispatch(focused, makeEvent(focused, "KeyboardEvent", "keydown", { key: "Escape", keyCode: 27, bubbles: true }));
  return !PLACEHOLDER_TEXT.test(button.textContent.trim());
}

const PLACEHOLDER_TEXT = /^(select( one)?|choose( one)?|s[ée]lectionner( une option)?|choisir|--+)\W*$/i;

// Applies one plan entry. Returns true when the page was changed.
export async function applyEntry(entry, documents = null) {
  const { field } = entry;
  if (field.kind === "file") return Boolean(entry.document && documents?.[entry.document] && fillFile(field.element, documents[entry.document]));
  if (entry.status !== "filled" && entry.status !== "review") return false;
  if (field.kind === "select" && entry.search?.length && select2Container(field.element) && (field.multiple || searchesRemotely(field.element))) {
    return (await fillSelect2Search(field.element, entry.search, { multiple: Boolean(field.multiple) })) > 0;
  }
  if (field.kind === "select") return entry.optionIndex >= 0 && fillSelect(field, entry.optionIndex);
  // Several values in one prompt (Workday "Type to Add Skills"): one search per value.
  if (field.kind === "combobox" && entry.multiple && entry.search?.length) {
    let added = 0;
    for (const terms of entry.search) if (await fillCombobox(field.element, terms, entry.exclude, { short: false })) added++;
    return added > 0;
  }
  if (field.kind === "combobox" && entry.search?.length) return fillCombobox(field.element, entry.search[0], entry.exclude);
  if (field.kind === "listbox" && entry.choice) return fillListbox(field.element, entry.choice);
  if (field.kind === "radio") return entry.optionIndex >= 0 && fillRadio(field, entry.optionIndex);
  if (field.kind === "checkboxes") return fillCheckboxes(field, entry.optionIndexes ?? []);
  if (field.kind === "checkbox") {
    const box = field.element;
    if (!entry.check || box.type !== "checkbox") return false;
    enter(box);
    if (!box.checked) box.click();
    leave(box);
    return true;
  }
  if (entry.value === null) return false;
  await typeText(field.element, entry.value);
  return true;
}
