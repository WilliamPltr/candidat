// Driver: native <select>, and the wait for lists that depend on one (country -> region).
import { isVisible } from "../extract.js";
import { fire, leave, setNativeValue, sleep } from "./events.js";

export function fillSelect(field, optionIndex, { force = false } = {}) {
  const option = field.optionEls[optionIndex];
  if (!option) return false;
  const el = field.element;
  el.focus?.();
  setNativeValue(el, option.value);
  fire(el, "input");
  fire(el, "change"); // also updates Select2/jQuery widgets, which listen to the native change event
  leave(el, { force });
  return true;
}

// Identity of a select's option list: changes when the page loads, replaces or empties it.
export function optionSignature(select) {
  const real = [...select.options].filter((o) => o.value !== "");
  return `${real.length}|${real[0]?.value ?? ""}|${real[real.length - 1]?.value ?? ""}|${select.disabled}`;
}

// The element currently in the page for a select we saw earlier: some portals replace the whole
// <select> when they reload its options, so it is found again by id or name.
export function liveSelect(el) {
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

export const nativeSelectDriver = {
  name: "native-select",
  detect: (entry) => entry.field.kind === "select",
  read(field) {
    const live = liveSelect(field.element);
    const selected = live?.selectedOptions?.[0];
    return selected && selected.value !== "" ? selected.textContent.trim() : null;
  },
  options: (field) => field.options,

  async write(entry) {
    return entry.optionIndex >= 0 && fillSelect(entry.field, entry.optionIndex);
  },

  // The option is the one selected. A list the page replaced is looked up again; one that went
  // away with its block is not a failure.
  async verify(entry) {
    const live = liveSelect(entry.field.element);
    if (!live) return true;
    return live.value === entry.field.optionEls[entry.optionIndex]?.value;
  },

  // Second attempt: the focus events sent explicitly, on the select as the page now has it.
  async retry(entry) {
    const live = liveSelect(entry.field.element);
    const option = live && [...live.options].find((o) => o.value === entry.field.optionEls[entry.optionIndex]?.value);
    if (!option) return false;
    return fillSelect({ element: live, optionEls: [option] }, 0, { force: true });
  },
};
