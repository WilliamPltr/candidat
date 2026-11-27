// Drivers: a single box (consents, "I currently work here", a business group) and a group of
// boxes sharing a question ("check all that apply"). Nothing is ever unticked.
import { enter, leave, sleep } from "./events.js";

// The box now standing for the one written: itself, or the copy the page drew in its place
// (Workday redraws its lists of boxes), found by id.
export function liveBox(box) {
  if (!box) return null;
  return box.isConnected ? box : (box.id ? box.ownerDocument.getElementById(box.id) : null);
}

export const checkboxDriver = {
  name: "checkbox",
  detect: (entry) => entry.field.kind === "checkbox",
  read: (field) => (liveBox(field.element)?.checked ? "true" : null),
  options: () => null,

  async write(entry) {
    const box = entry.field.element;
    if (!entry.check || box.type !== "checkbox") return false;
    enter(box);
    if (!box.checked) box.click();
    leave(box);
    return true;
  },

  // Read after a short settle: a page that redraws its boxes does it a moment after the click.
  async verify(entry) {
    await sleep(150);
    const box = liveBox(entry.field.element);
    return Boolean(box?.checked);
  },

  // Second attempt: the focus events sent explicitly, on the box as the page now has it.
  async retry(entry) {
    const box = liveBox(entry.field.element);
    if (!box) return false;
    enter(box, { force: true });
    if (!box.checked) box.click();
    leave(box, { force: true });
    return true;
  },
};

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

export const checkboxGroupDriver = {
  name: "checkbox-group",
  detect: (entry) => entry.field.kind === "checkboxes",
  read: (field) => field.optionEls.filter((box) => box.checked).map((box) => box.value).join(", ") || null,
  options: (field) => field.options,

  async write(entry) {
    return fillCheckboxes(entry.field, entry.optionIndexes ?? []);
  },

  // Every box asked for is ticked.
  async verify(entry) {
    return (entry.optionIndexes ?? []).every((i) => {
      const box = liveBox(entry.field.optionEls[i]);
      return Boolean(box?.checked);
    });
  },
};
