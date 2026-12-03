// Candidat panel on application pages, for Claude in Chrome (or the user) to drive the extension
// from the page itself: "Remplir avec Candidat", this application's CV and letter, "Champs
// vérifiés", "Étape suivante vérifiée", and the report as plain text.
// Classic content script (no module), registered by the background script when the user turned on
// "Pilotage par Claude" in the options. Top frame only. It never touches the form: every action is
// a message to the background script, which runs the content script in the frame holding the form.
(() => {
  if (window.top !== window || document.getElementById("candidat-bridge")) return;
  const api = globalThis.browser ?? globalThis.chrome;
  if (!api?.runtime?.sendMessage) return;

  const BLUE = "#000091";
  const host = document.createElement("div");
  host.id = "candidat-bridge";
  host.setAttribute("data-candidat", "panel");
  const root = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = `
      :host { all: initial; position: fixed; right: 16px; bottom: 16px; z-index: 2147483646; }
      .box { font: 13px/1.45 "Public Sans", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #161616;
        background: #fff; border: 1px solid #ddd; box-shadow: 0 6px 18px rgba(0,0,18,.16); width: 340px; max-width: calc(100vw - 32px); }
      .bar { display: flex; align-items: center; gap: 8px; padding: 6px 10px; background: ${BLUE}; color: #fff; font-weight: 700; }
      .mark { display: inline-grid; place-items: center; width: 18px; height: 18px; background: #fff; color: ${BLUE}; font-size: 12px; }
      .bar span.t { flex: 1; }
      .body { padding: 8px 10px 10px; display: grid; gap: 8px; }
      .row { display: flex; flex-wrap: wrap; gap: 6px; }
      :host([data-folded]) .body { display: none; }
      ::slotted(pre) { margin: 0 !important; max-height: 260px !important; overflow: auto !important; white-space: pre-wrap !important;
        font: 11.5px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important; background: #f6f6f6 !important;
        color: #161616 !important; padding: 6px !important; border-left: 3px solid ${BLUE} !important; }
      button.fold { all: unset; cursor: pointer; padding: 0 4px; }
  `;
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...children);
    return node;
  };
  const fold = el("button", { class: "fold", type: "button", "aria-label": "Replier" }, "–");
  root.append(style, el("div", { class: "box", role: "region", "aria-label": "Candidat" },
    el("div", { class: "bar" }, el("span", { class: "mark" }, "C"), el("span", { class: "t" }, "Candidat"), fold),
    el("div", { class: "body" },
      el("div", { class: "row" }, el("slot", { name: "actions" })),
      el("slot", { name: "files" }),
      el("slot", { name: "report" }))));

  const btnStyle = (primary) => `all: revert; font: 600 13px/1.2 system-ui, sans-serif; padding: 6px 10px; cursor: pointer; border-radius: 0;`
    + (primary ? `background: ${BLUE}; color: #fff; border: 1px solid ${BLUE};` : `background: #fff; color: ${BLUE}; border: 1px solid ${BLUE};`);
  function button(text, primary, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.slot = "actions";
    b.textContent = text;
    b.style.cssText = btnStyle(primary);
    b.addEventListener("click", (event) => {
      // Only a real click (a person, or Claude's browser tool): never the page's own scripts.
      if (!event.isTrusted) return;
      event.preventDefault();
      event.stopPropagation();
      onClick();
    });
    host.append(b);
    return b;
  }

  function fileBox(kind, text) {
    const label = document.createElement("label");
    label.slot = "files";
    label.style.cssText = "all: revert; display: grid; gap: 2px; font: 12px/1.3 system-ui, sans-serif; color: #161616; margin: 0 0 4px;";
    const title = document.createElement("span");
    title.textContent = text;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,.doc,.docx,.txt,.rtf,.odt";
    input.name = `candidat-${kind}`;
    input.style.cssText = "all: revert; font: 12px system-ui, sans-serif;";
    const state = document.createElement("span");
    state.style.cssText = "color: #666;";
    label.append(title, input, state);
    input.addEventListener("change", async (event) => {
      // Not checked for isTrusted: upload tools (Claude's, Playwright's) set files without a trusted
      // event. A page could at worst change the file attached to its own form, which it controls anyway.
      event.stopPropagation();
      const file = input.files?.[0];
      if (!file) return;
      if (file.size > 10 * 1024 * 1024) {
        state.textContent = "Fichier trop lourd (10 Mo max).";
        return;
      }
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
        reader.onerror = reject;
        reader.readAsDataURL(file);
      });
      const reply = await send({ type: "BRIDGE_DOCUMENT", kind, name: file.name, mime: file.type || "application/pdf", data });
      state.textContent = reply?.ok ? `Pour cette candidature : ${file.name}` : "Fichier non enregistré.";
    });
    host.append(label);
    return state;
  }

  const report = document.createElement("pre");
  report.slot = "report";
  report.id = "candidat-rapport";
  report.setAttribute("aria-live", "polite");
  report.textContent = "CANDIDAT RAPPORT\nPas encore rempli. Cliquer « Remplir avec Candidat ».";

  async function send(message) {
    try {
      return await api.runtime.sendMessage(message);
    } catch {
      return { ok: false, error: "extension-unavailable" };
    }
  }

  let busy = false;
  async function run(type, waiting) {
    if (busy) return;
    busy = true;
    report.textContent = `CANDIDAT RAPPORT\n${waiting}`;
    const reply = await send({ type });
    busy = false;
    if (reply?.text) report.textContent = reply.text;
    else report.textContent = `CANDIDAT RAPPORT\nÉchec : ${{ "no-profile": "aucun profil enregistré dans les options de Candidat", "extension-unavailable": "extension rechargée, recharger la page" }[reply?.error] ?? reply?.error ?? "pas de réponse"}.`;
  }

  button("Remplir avec Candidat", true, () => run("BRIDGE_FILL", "Remplissage en cours…"));
  button("Champs vérifiés", false, () => run("BRIDGE_ACK", "…"));
  button("Étape suivante vérifiée", false, () => run("BRIDGE_NEXT", "Vérification de la page…"));
  const cvState = fileBox("cv", "CV pour cette candidature");
  const letterState = fileBox("coverLetter", "Lettre pour cette candidature");
  host.append(report);
  fold.addEventListener("click", () => host.toggleAttribute("data-folded"));
  document.documentElement.append(host);

  // Files already given for this tab (the form spans several pages).
  send({ type: "BRIDGE_STATE" }).then((state) => {
    if (state?.cv) cvState.textContent = `Pour cette candidature : ${state.cv}`;
    if (state?.coverLetter) letterState.textContent = `Pour cette candidature : ${state.coverLetter}`;
    if (state?.text) report.textContent = state.text;
  });
})();
