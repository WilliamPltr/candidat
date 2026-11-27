// Driver: Select2 lists (jQuery) whose options come from a search (AJAX).
// Done like a person when the data source cannot be reached: open the list, type in its search
// box, wait for the results, release the mouse on the best one (Select2 selects on mouseup).
// Never anything but the list's own elements.
import { bestMatch, chooseOption } from "../match.js";
import { dispatch, fire, inputEvent, key, makeEvent, mouse, pace, setNativeValue, sleep, win } from "./events.js";

export function select2Container(el) {
  const next = el.nextElementSibling;
  return next?.classList?.contains("select2") ? next : null;
}

// Only lists that fetch their options from the server are searched; the others wait for their
// options to load (dependent lists, see waitForDependents). Unknown setups are searched.
export function searchesRemotely(el) {
  try {
    const page = win(el).wrappedJSObject;
    const data = page?.jQuery?.(el.wrappedJSObject ?? el)?.data?.("select2");
    if (!data) return true;
    return Boolean(data.options?.options?.ajax);
  } catch {
    return true;
  }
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
    await pace(search);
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
async function pickThroughDropdown(el, terms, choice) {
  for (const term of terms) {
    const search = await openSelect2(el);
    if (!search) return false;
    const before = el.ownerDocument.querySelector(".select2-container--open .select2-results__options")?.textContent ?? "";
    await typeInSearch(search, term);
    const options = await searchResults(el, before);
    const texts = options.map(o => o.textContent.trim());
    const index = choice ? chooseOption(texts, { ...choice, candidates: terms }) : bestMatch(texts, terms);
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
export async function fillSelect2Search(el, groups, { multiple = false, choice = null } = {}) {
  const source = remoteSource(el);
  let added = 0;
  let catalogue = null;
  for (const terms of groups) {
    const pick = texts => choice ? chooseOption(texts, { ...choice, candidates: terms }) : bestMatch(texts, terms);
    const held = [...el.selectedOptions].map((o) => o.textContent.trim());
    if (pick(held) >= 0) continue;
    if (!source) {
      if (await pickThroughDropdown(el, terms, choice)) added++;
    } else {
      // Short lists (languages) come whole with an empty search; others are searched term by term.
      catalogue ??= multiple ? [] : await queryRemote(source, "");
      let found = catalogue[pick(catalogue.map((r) => r.text))];
      for (const term of terms) {
        if (found) break;
        const results = await queryRemote(source, term);
        found = results[pick(results.map((r) => r.text))];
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

export const select2Driver = {
  name: "select2",
  detect: (entry) => entry.field.kind === "select" && entry.search?.length > 0 && Boolean(select2Container(entry.field.element))
    && (Boolean(entry.field.multiple) || searchesRemotely(entry.field.element)),
  read: (field) => [...field.element.selectedOptions].map((o) => o.textContent.trim()).filter(Boolean).join(", ") || null,
  options: () => null, // only known through the search

  async write(entry) {
    const choice = entry.choice ? { ...entry.choice, exclude: entry.exclude ?? entry.choice.exclude } : null;
    const added = await fillSelect2Search(entry.field.element, entry.search, { multiple: Boolean(entry.field.multiple), choice });
    if (added > 0) return added;
    // A list of tags (skills): nothing left to add means everything its catalogue knows is
    // there already; what it does not know is not an error.
    return entry.field.multiple && entry.field.element.selectedOptions.length > 0 ? "complete" : false;
  },

  // Something is selected now, and it came from the list (the value written is what the page holds).
  async verify(entry) {
    const selected = [...entry.field.element.selectedOptions].filter(o => o.value !== "");
    return entry.choice ? chooseOption(selected.map(o => o.textContent.trim()), entry.choice) >= 0 : selected.length > 0;
  },
};
