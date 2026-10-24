// Page recorder, installed by scripts/watch.js in every document of the dev Firefox (preload script).
// Logs through console.debug("[candidat-trace]", json): the watcher collects these lines into a file.
// Privacy: text typed in fields is never recorded, only its length. Choices (select/radio/checkbox)
// are recorded as option labels, since that is what debugging lost selections needs.
function candidatRecorder() {
  if (window.__candidatRecorder) return;
  window.__candidatRecorder = true;
  const t0 = performance.now();
  const emit = (what, detail = {}) => {
    try {
      console.debug("[candidat-trace]", JSON.stringify({ t: Math.round(performance.now() - t0), what, ...detail }));
    } catch {}
  };
  const squash = (s) => String(s ?? "").replace(/\s+/g, " ").trim();
  const labelOf = (el) => squash(el.labels?.[0]?.textContent || el.getAttribute("aria-label") || el.name || el.id).slice(0, 60);
  const describe = (el) => {
    if (el instanceof HTMLSelectElement) return { kind: "select", choice: squash(el.selectedOptions[0]?.textContent).slice(0, 60), options: el.options.length };
    if (el.type === "radio" || el.type === "checkbox") return { kind: el.type, choice: squash(el.labels?.[0]?.textContent ?? el.value).slice(0, 60), checked: el.checked };
    return { kind: el.tagName.toLowerCase(), length: (el.value ?? "").length };
  };
  const isField = (el) => el instanceof HTMLElement && el.matches("input:not([type=hidden]), select, textarea");

  const start = () => {
    emit("page", { url: location.origin + location.pathname, title: document.title, fields: document.querySelectorAll("input:not([type=hidden]), select, textarea").length });

    // Field changes, user or script (trusted = real user action).
    for (const type of ["change", "focusout"]) {
      document.addEventListener(type, (e) => {
        if (!isField(e.target)) return;
        if (type === "focusout" && !(e.target instanceof HTMLSelectElement) && e.target.type !== "text" && e.target.tagName !== "TEXTAREA") return;
        emit(type, { field: labelOf(e.target), trusted: e.isTrusted, ...describe(e.target) });
      }, true);
    }
    // Clicks on buttons and links: shows the steps (Next, Save, Add...).
    document.addEventListener("click", (e) => {
      const b = e.target.closest?.("button, a, [role=button], input[type=submit], input[type=button]");
      if (b) emit("click", { on: squash(b.textContent || b.value || b.getAttribute("aria-label")).slice(0, 50), trusted: e.isTrusted });
    }, true);
    document.addEventListener("submit", (e) => emit("submit", { form: e.target.id || e.target.action }), true);

    // Selects whose value or option list changes without an event: a page script did it.
    const last = new Map();
    setInterval(() => {
      for (const el of document.querySelectorAll("select")) {
        const sig = `${el.value}|${el.options.length}`;
        const prev = last.get(el);
        if (prev !== undefined && prev !== sig) emit("select updated", { field: labelOf(el), ...describe(el), before: prev.split("|")[1] + " options" });
        last.set(el, sig);
      }
    }, 250);

    // Fields appearing or disappearing (conditional blocks, new steps of a single-page app).
    let count = document.querySelectorAll("input:not([type=hidden]), select, textarea").length;
    new MutationObserver(() => {
      const now = document.querySelectorAll("input:not([type=hidden]), select, textarea").length;
      if (now !== count) emit("fields count", { before: count, now });
      count = now;
    }).observe(document.documentElement, { childList: true, subtree: true });

    window.addEventListener("error", (e) => emit("page error", { message: String(e.message).slice(0, 200) }));
    // Validation messages shown by the browser.
    document.addEventListener("invalid", (e) => emit("invalid", { field: labelOf(e.target), message: e.target.validationMessage }), true);
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once: true });
  else start();
}
