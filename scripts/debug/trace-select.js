// Installs a tracer in the page on the select whose label matches LABEL (default: County/State).
// Records, with timestamps: value / option count changes, replaced elements, events on every
// form field, and writes made by PAGE scripts to select.value / selectedIndex (with a stack trace).
// Writes from the extension do not go through the page prototypes, so a logged write = the page did it.
// Read the result with: window.__candidatTrace
(() => {
  // Set window.__candidatTraceLabel (a RegExp) before running to target another select.
  const LABEL = window.__candidatTraceLabel ?? /county|state/i;
  const t0 = (window.__candidatT0 ??= performance.now());
  const trace = (window.__candidatTrace = []);
  const log = (what, detail = {}) => trace.push({ t: Math.round(performance.now() - t0), what, ...detail });
  const labelOf = (el) => (el.labels?.[0]?.textContent ?? el.name ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
  const isTarget = (el) => el instanceof HTMLSelectElement && LABEL.test(labelOf(el)) && /instance 1|^((?!instance).)*$/i.test(labelOf(el));
  const stack = () => (new Error().stack ?? "").split("\n").slice(2, 7).map((l) => l.trim()).join(" <- ");

  for (const [proto, prop] of [[HTMLSelectElement.prototype, "value"], [HTMLSelectElement.prototype, "selectedIndex"], [HTMLOptionElement.prototype, "selected"]]) {
    const desc = Object.getOwnPropertyDescriptor(proto, prop);
    Object.defineProperty(proto, prop, {
      ...desc,
      set(v) {
        const select = this instanceof HTMLOptionElement ? this.parentElement : this;
        if (select && isTarget(select)) log(`page sets ${prop}`, { value: String(v), stack: stack() });
        return desc.set.call(this, v);
      },
    });
  }
  if (window.jQuery) {
    const val = jQuery.fn.val;
    jQuery.fn.val = function (...args) {
      if (args.length && this[0] && isTarget(this[0])) log("jQuery.val()", { value: String(args[0]), stack: stack() });
      return val.apply(this, args);
    };
  }
  for (const type of ["input", "change", "focusout", "blur", "keyup"]) {
    document.addEventListener(type, (e) => {
      const el = e.target;
      if (!(el instanceof HTMLElement) || !el.matches("input, select, textarea")) return;
      log(`event ${type}`, { field: labelOf(el), trusted: e.isTrusted });
    }, true);
  }
  let last = "";
  let lastEl = null;
  setInterval(() => {
    const el = [...document.querySelectorAll("select")].find(isTarget);
    if (!el) return;
    if (lastEl && el !== lastEl) log("select REPLACED by a new element");
    lastEl = el;
    const state = `${el.value}|${el.options.length}`;
    if (state !== last) log("state", { value: el.value, options: el.options.length, label: labelOf(el) });
    last = state;
  }, 50);
  log("tracer installed", { found: Boolean([...document.querySelectorAll("select")].find(isTarget)) });
  return "ok";
})();
