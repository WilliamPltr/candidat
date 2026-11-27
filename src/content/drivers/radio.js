// Driver: radio buttons, native or ARIA (buttons acting as options, as Oracle's "pills").
import { enter, leave, waitUntil, liveElement } from "./events.js";

const isAria = (radio) => radio.tagName !== "INPUT" && (radio.getAttribute("role") === "radio" || radio.hasAttribute("aria-pressed"));
const selectedAttribute = (radio) => radio.hasAttribute("aria-pressed") ? "aria-pressed" : "aria-checked";

export function fillRadio(field, optionIndex, { force = false } = {}) {
  const radio = field.optionEls[optionIndex];
  if (!radio) return false;
  // ARIA radio (a button acting as an option, never a submit button).
  if (isAria(radio)) {
    if (radio.getAttribute("type") === "submit" || (radio.type === "submit" && radio.form)) return false;
    if (radio.getAttribute(selectedAttribute(radio)) !== "true") radio.click();
    leave(radio, { force });
    return true;
  }
  if (radio.type !== "radio") return false;
  enter(radio, { force });
  if (!radio.checked) radio.click();
  leave(radio, { force });
  return true;
}

const isOn = (radio) => (isAria(radio) ? radio.getAttribute(selectedAttribute(radio)) === "true" : radio.checked);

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

  // The chosen option is on. A React pill can take a moment to reflect the click.
  // A removed control needs a readable replacement before it can count as verified.
  async verify(entry) {
    const radio = liveElement(entry.field.optionEls[entry.optionIndex]);
    if (!radio) return false;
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
