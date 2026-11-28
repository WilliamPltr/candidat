// Driver: lists opened by a button (Workday "Select One"). The options are only known once the
// list is open; an option can open a sub-list ("Website" > "Company careers site").
import { isVisible } from "../extract.js";
import { chooseOption } from "../match.js";
import { dispatch, makeEvent, mouse, sleep, waitUntil, liveElement } from "./events.js";

const PLACEHOLDER_TEXT = /^(select( one)?|choose( one)?|s[ée]lectionner( une option)?|choisir|--+)\W*$/i;
// Same as extract.js: a prompt sentence in place of a value ("Sélectionnez votre civilité", "Please choose a title").
const LIST_PROMPT = /^(s[ée]lectionne[rz]|choisisse[z]|veuillez (s[ée]lectionner|choisir)|please (select|choose))\b/i;
const hasChoice = (button) => { const text = button.textContent.trim(); return !PLACEHOLDER_TEXT.test(text) && !LIST_PROMPT.test(text); };
const OPTION = '[role="option"]:not([data-automation-id="selectedItem"])';
// Text of an option, once: some lists print it twice (a screen-reader copy and a visible label).
function optionText(option) {
  const text = option.textContent.replace(/\s+/g, " ").trim();
  for (const half of [(text.length - 1) / 2, text.length / 2]) {
    const a = text.slice(0, Math.floor(half)), b = text.slice(Math.ceil(half)).trim();
    if (a.trim().length > 1 && a.trim() === b) return b;
  }
  return text;
}

// The open list: the one the button controls, else the visible listbox that appeared.
// A list the page only hides once closed (Crédit Agricole) is not open: without this check the
// driver took it for a sub-list and waited for new options until its timeout (about 3 s per field).
function controlledList(button) {
  const id = button.getAttribute("aria-controls") || button.getAttribute("aria-owns");
  const own = id ? button.ownerDocument.getElementById(id) : null;
  return own && own.querySelector(OPTION) ? own : null;
}
function openListbox(button) {
  const doc = button.ownerDocument;
  const own = controlledList(button);
  if (own) return own.closest("[hidden]") || !isVisible(own) ? null : own;
  return [...doc.querySelectorAll('[role="listbox"]')].find((l) => isVisible(l) && l.querySelector(OPTION)) ?? null;
}

async function listboxOptions(button, previous = "", { timeoutMs = 3000, pollMs = 100 } = {}) {
  let last = null;
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    // A list that stays hidden (clicked before the page bound its handlers) can still be chosen
    // in when its options hold a label: the label sets the hidden radio, open or not.
    const list = openListbox(button)
      ?? (waited >= 500 && !previous && controlledList(button)?.querySelector(`${OPTION} label`) ? controlledList(button) : null);
    const options = list ? [...list.querySelectorAll(OPTION)].filter((o) => o.getAttribute("aria-disabled") !== "true") : [];
    const signature = options.map(optionText).join("|");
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
    const texts = options.map(optionText);
    const index = chooseOption(texts, choice);
    if (index < 0) break;
    previous = texts.join("|");
    // An option holding a label (a hidden radio behind it, Crédit Agricole) reacts to that label:
    // the click still bubbles to the option for lists that listen there.
    const option = options[index].querySelector("label") ?? options[index];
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
  return hasChoice(button);
}

export const listboxDriver = {
  name: "listbox",
  detect: (entry) => entry.field.kind === "listbox" && Boolean(entry.choice),
  read: (field) => { const button = liveElement(field.element); return button && hasChoice(button) ? button.textContent.trim() : null; },
  options: () => null, // only known once the list is open

  async write(entry) {
    return fillListbox(entry.field.element, entry.choice);
  },

  // The button shows a choice now (the page may take a moment to draw it).
  async verify(entry) {
    return waitUntil(() => {
      const button = liveElement(entry.field.element);
      return Boolean(button && hasChoice(button) && chooseOption([button.textContent.trim()], entry.choice) === 0);
    }, 400);
  },
};
