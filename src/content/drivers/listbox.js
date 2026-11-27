// Driver: lists opened by a button (Workday "Select One"). The options are only known once the
// list is open; an option can open a sub-list ("Website" > "Company careers site").
import { isVisible } from "../extract.js";
import { chooseOption } from "../match.js";
import { dispatch, makeEvent, mouse, sleep, waitUntil, liveElement } from "./events.js";

const PLACEHOLDER_TEXT = /^(select( one)?|choose( one)?|s[ée]lectionner( une option)?|choisir|--+)\W*$/i;
const hasChoice = (button) => !PLACEHOLDER_TEXT.test(button.textContent.trim());
const OPTION = '[role="option"]:not([data-automation-id="selectedItem"])';

// The open list: the one the button controls, else the visible listbox that appeared.
function openListbox(button) {
  const doc = button.ownerDocument;
  const id = button.getAttribute("aria-controls") || button.getAttribute("aria-owns");
  const own = id ? doc.getElementById(id) : null;
  if (own && own.querySelector(OPTION)) return own;
  return [...doc.querySelectorAll('[role="listbox"]')].find((l) => isVisible(l) && l.querySelector(OPTION)) ?? null;
}

async function listboxOptions(button, previous = "", { timeoutMs = 3000, pollMs = 100 } = {}) {
  let last = null;
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    await sleep(pollMs);
    const list = openListbox(button);
    const options = list ? [...list.querySelectorAll(OPTION)].filter((o) => o.getAttribute("aria-disabled") !== "true") : [];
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
