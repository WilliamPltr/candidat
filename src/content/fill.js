import { isVisible } from "./extract.js";

// Writes values into fields. Never touches submit buttons: only text-like inputs, textareas,
// selects and radios are written.

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const KEY_DELAY_MS = 4;
// Long texts (descriptions, drafts) are inserted in one go, like a paste, to stay fast.
const TYPE_MAX_LENGTH = 80;

function win(el) {
  return el.ownerDocument.defaultView;
}

// Use the native setter, otherwise React/Angular ignore the new value.
function setNativeValue(el, value) {
  const w = win(el);
  const proto = el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype
    : el.tagName === "SELECT" ? w.HTMLSelectElement.prototype
    : w.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value").set.call(el, value);
}

function fire(el, type) {
  el.dispatchEvent(new (win(el).Event)(type, { bubbles: true }));
}

function key(el, type, char) {
  el.dispatchEvent(new (win(el).KeyboardEvent)(type, { key: char, bubbles: true, cancelable: true }));
}

function inputEvent(el, type, data, inputType) {
  const Ctor = win(el).InputEvent ?? win(el).Event;
  el.dispatchEvent(new Ctor(type, { data, inputType, bubbles: true, cancelable: type === "beforeinput" }));
}

// Types the value character by character with key events, like a real keyboard (password managers
// do the same): autocomplete widgets, masks and dependent fields react as they would to a human.
export async function typeText(el, value) {
  el.focus?.();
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
  // A real blur (not just an event) so focusout handlers and validation run as after a human edit.
  if (typeof el.blur === "function") el.blur();
  else fire(el, "blur");
}

export function fillSelect(field, optionIndex) {
  const option = field.optionEls[optionIndex];
  if (!option) return false;
  const el = field.element;
  el.focus?.();
  setNativeValue(el, option.value);
  fire(el, "input");
  fire(el, "change"); // also updates Select2/jQuery widgets, which listen to the native change event
  el.blur?.();
  return true;
}

export function fillRadio(field, optionIndex) {
  const radio = field.optionEls[optionIndex];
  if (!radio || radio.type !== "radio") return false;
  if (!radio.checked) radio.click();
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

// Applies one plan entry. Returns true when the page was changed.
export async function applyEntry(entry, documents = null) {
  const { field } = entry;
  if (field.kind === "file") return Boolean(entry.document && documents?.[entry.document] && fillFile(field.element, documents[entry.document]));
  if (entry.status !== "filled" && entry.status !== "review") return false;
  if (field.kind === "select") return entry.optionIndex >= 0 && fillSelect(field, entry.optionIndex);
  if (field.kind === "radio") return entry.optionIndex >= 0 && fillRadio(field, entry.optionIndex);
  if (field.kind === "checkboxes") return fillCheckboxes(field, entry.optionIndexes ?? []);
  if (field.kind === "checkbox") {
    const box = field.element;
    if (!entry.check || box.type !== "checkbox") return false;
    if (!box.checked) box.click();
    return true;
  }
  if (entry.value === null) return false;
  await typeText(field.element, entry.value);
  return true;
}
