// Driver: radio buttons, native or ARIA (buttons acting as options, as Oracle's "pills").
import { enter, leave, waitUntil } from "./events.js";

const isAria = (radio) => radio.getAttribute("role") === "radio" && radio.tagName !== "INPUT";

export function fillRadio(field, optionIndex, { force = false } = {}) {
  const radio = field.optionEls[optionIndex];
  if (!radio) return false;
  // ARIA radio (a button acting as an option, never a submit button).
  if (isAria(radio)) {
    if (radio.getAttribute("type") === "submit") return false;
    if (radio.getAttribute("aria-checked") !== "true") radio.click();
    leave(radio, { force });
    return true;
  }
  if (radio.type !== "radio") return false;
  enter(radio, { force });
  if (!radio.checked) radio.click();
  leave(radio, { force });
  return true;
}

const isOn = (radio) => (isAria(radio) ? radio.getAttribute("aria-checked") === "true" : radio.checked);

export const radioDriver = {
  name: "radio",
  detect: (entry) => entry.field.kind === "radio",
  read(field) {
    const index = field.optionEls.findIndex(isOn);
    return index >= 0 ? field.options[index] : null;
  },
  options: (field) => field.options,

  async write(entry) {
    return entry.optionIndex >= 0 && fillRadio(entry.field, entry.optionIndex);
  },

  // The chosen option is on. A React pill takes a moment to reflect the click; one the page
  // redrew in the meantime cannot be read any more, which is not a failure.
  async verify(entry) {
    const radio = entry.field.optionEls[entry.optionIndex];
    if (!radio?.isConnected) return true;
    return waitUntil(() => isOn(radio), isAria(radio) ? 500 : 0);
  },

  async retry(entry) {
    const radio = entry.field.optionEls[entry.optionIndex];
    if (!radio?.isConnected) return false;
    if (isAria(radio)) radio.click();
    else {
      enter(radio, { force: true });
      radio.click();
    }
    leave(radio, { force: true });
    return true;
  },
};
