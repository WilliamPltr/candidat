// Driver: text inputs, text areas and rich-text editors (contenteditable).
import { isEditable } from "../extract.js";
import { enter, fire, inputEvent, key, leave, loose, pace, setNativeValue, waitUntil, liveElement } from "./events.js";
import { samePhone } from "../../shared/phone.js";

// Long texts (descriptions, drafts) are inserted in one go, like a paste, to stay fast.
const TYPE_MAX_LENGTH = 80;

// Fields that react to each key: suggestions (role=combobox, aria-autocomplete, a datalist), input
// masks (phone, dates, numbers, a pattern, a placeholder like "MM/YYYY" or "__/__"). Everything else
// takes the whole value at once, like a paste: much faster on pages that re-render on every key.
function reactsToKeys(el) {
  if (el.tagName === "TEXTAREA") return false;
  const type = (el.getAttribute("type") || "text").toLowerCase();
  if (["tel", "number", "date", "month", "search"].includes(type)) return true;
  if (el.getAttribute("role") === "combobox" || el.hasAttribute("aria-autocomplete") || el.hasAttribute("list")) return true;
  if (el.hasAttribute("pattern") || /^(numeric|tel|decimal)$/.test(el.getAttribute("inputmode") ?? "")) return true;
  if ([...el.attributes].some((a) => /mask/i.test(a.name) || (a.name === "class" && /mask|date|picker|autocomplete|typeahead|phone/i.test(a.value)))) return true;
  return /\b(mm|dd|yyyy|aaaa|jj)\b|[_#]{2}|\d{2}[/.-]\d{2}/i.test(el.getAttribute("placeholder") ?? "");
}

// Types the value character by character with key events, like a real keyboard (password managers
// do the same): autocomplete widgets, masks and dependent fields react as they would to a human.
// `paste`: in one go, whatever the length. `force`: focus events sent even if the page has the focus.
// `keys`: always key by key (search boxes of suggestion lists).
export async function typeText(el, value, { blur = true, paste = false, force = false, keys = false } = {}) {
  if (isEditable(el)) return typeEditable(el, value, { force });
  enter(el, { force });
  fire(el, "focus");
  if (el.value) {
    setNativeValue(el, "");
    inputEvent(el, "input", null, "deleteContentBackward");
  }
  if (paste || value.length > TYPE_MAX_LENGTH || (!keys && !reactsToKeys(el))) {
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
      await pace(el);
    }
  }
  fire(el, "change");
  if (!blur) return;
  leave(el, { force });
}

// Rich-text editor: insertText goes through the editor's own input handling (Quill, ProseMirror,
// Draft.js). Without execCommand, the text is set directly with an input event.
function typeEditable(el, value, { force = false } = {}) {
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
  leave(el, { force });
}

const valueOf = (el) => (isEditable(el) ? el.textContent : el.value);
const digits = (text) => String(text ?? "").replace(/\D/g, "");

// What the page holds is the answer, give or take what it reformats: spaces and case, a phone
// mask, a date shown another way, a text cut at its maximum length.
export function sameText(held, wanted) {
  const a = loose(held);
  const b = loose(wanted);
  if (!b) return true;
  if (!a) return false;
  // "1" and "01": the same month, number or year.
  if (/^\d+$/.test(a) && /^\d+$/.test(b)) return Number(a) === Number(b);
  if (a === b) return true;
  if (digits(a).length >= 6 && digits(a) === digits(b)) return true;
  const compact = (text) => text.replace(/[^a-z0-9]/g, "");
  return compact(a) === compact(b);
}

// Portals that validate on blur (Workday) flag a field the page did not register: aria-invalid
// stays "true" after the write, while it clears within a moment when the value was kept.
const flaggedInvalid = (el) => el.getAttribute?.("aria-invalid") === "true";

export const textDriver = {
  name: "text",
  detect: () => true, // the default: everything not claimed by a more specific driver
  read: (field) => { const el = liveElement(field.element); return el ? valueOf(el) || null : null; },
  options: () => null,

  async write(entry) {
    if (entry.value === null) return false;
    // Whole value at once unless the box reacts to keys (reactsToKeys). Key by key in a plain city or
    // postcode box is harmful: Workable rebuilds its address line on each key ("P, Pa, Par, ...").
    await typeText(entry.field.element, entry.value);
    return true;
  },

  async verify(entry) {
    const el = liveElement(entry.field.element);
    if (!el) return false;
    const expected = el.maxLength > 0 ? entry.value.slice(0, el.maxLength) : entry.value;
    const matches = entry.profileKey === "identity.phone" ? samePhone(valueOf(el), expected, entry.phoneCountryCode) : sameText(valueOf(el), expected);
    if (!matches) return false;
    if (flaggedInvalid(el)) return waitUntil(() => !flaggedInvalid(el), 600);
    return true;
  },

  // Second attempt: pasted in one go, with the focus events sent explicitly.
  async retry(entry) {
    const el = liveElement(entry.field.element);
    if (!el) return false;
    await typeText(el, entry.value, { paste: true, force: true });
    return true;
  },
};
