// Candidat panel on application pages, for Claude in Chrome (or the user) to drive the extension
// from the page itself: a small "Remplir" tab on the right edge, halfway down (never over the cookie
// banners sites keep at the bottom), with this application's CV and letter, "Champs vérifiés" and
// "Étape suivante vérifiée" just below it. The report opens beside the tab after an action.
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
      :host { all: initial; position: fixed; right: 0; top: 38%; z-index: 2147483646; }
      .rail { font: 12px/1.35 "Public Sans", system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #161616;
        background: #fff; border: 1px solid #ddd; border-right: 0; box-shadow: -2px 3px 12px rgba(0,0,18,.18); width: 148px;
        display: grid; gap: 5px; padding: 0 0 6px; }
      .bar { display: flex; align-items: center; gap: 6px; padding: 3px 6px; background: ${BLUE}; color: #fff; font-weight: 700; }
      .mark { display: inline-grid; place-items: center; width: 16px; height: 16px; background: #fff; color: ${BLUE}; font-size: 11px; }
      .bar span.t { flex: 1; }
      .tools, .main { display: grid; gap: 5px; padding: 0 6px; }
      :host([data-folded]) .tools { display: none; }
      :host([data-folded]) .rail { width: 96px; }
      .drawer { display: none; position: absolute; top: 0; right: 100%; width: min(400px, calc(100vw - 170px)); background: #fff;
        border: 1px solid #ddd; border-right: 3px solid ${BLUE}; box-shadow: -4px 4px 16px rgba(0,0,18,.2); }
      :host([data-report]) .drawer { display: block; }
      .drawer .head { display: flex; align-items: center; justify-content: space-between; padding: 3px 4px 3px 8px; background: #f0f0f0;
        font: 700 12px/1.3 system-ui, sans-serif; color: ${BLUE}; }
      pre { margin: 0; max-height: 62vh; overflow: auto; white-space: pre-wrap; padding: 6px 8px;
        font: 11.5px/1.4 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: #161616; }
      button.icon { all: unset; cursor: pointer; padding: 0 5px; font: 700 14px/1 system-ui, sans-serif; }
      button.icon:focus-visible { outline: 2px solid #fff; }
      .drawer button.icon:focus-visible { outline: 2px solid ${BLUE}; }
  `;
  const el = (tag, attrs = {}, ...children) => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.append(...children);
    return node;
  };
  const fold = el("button", { class: "icon", type: "button", "aria-label": "Replier les outils", title: "Replier les outils" }, "–");
  const closeReport = el("button", { class: "icon", type: "button", "aria-label": "Replier le rapport", title: "Replier le rapport" }, "×");
  // What shows on screen. Claude reads the copy placed in the page (see placeCopy), not this one.
  const shownReport = el("pre", { "aria-hidden": "true" });
  root.append(style,
    el("div", { class: "drawer", role: "region", "aria-label": "Rapport Candidat" },
      el("div", { class: "head" }, el("span", {}, "Rapport Candidat"), closeReport), shownReport),
    el("div", { class: "rail", role: "region", "aria-label": "Candidat" },
      el("div", { class: "bar" }, el("span", { class: "mark" }, "C"), el("span", { class: "t" }, "Candidat"), fold),
      el("div", { class: "main" }, el("slot", { name: "main" })),
      el("div", { class: "tools" }, el("slot", { name: "actions" }), el("slot", { name: "files" }))));

  const btnStyle = (primary) => "all: revert; box-sizing: border-box; width: 100%; text-align: left; border-radius: 0; cursor: pointer; margin: 0;"
    + (primary ? `font: 700 13px/1.2 system-ui, sans-serif; padding: 7px 8px; background: ${BLUE}; color: #fff; border: 1px solid ${BLUE};`
      : `font: 600 11.5px/1.2 system-ui, sans-serif; padding: 4px 6px; background: #fff; color: ${BLUE}; border: 1px solid ${BLUE};`);
  function button(text, primary, slot, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.slot = slot;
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
    label.style.cssText = "all: revert; display: grid; gap: 1px; font: 600 11px/1.25 system-ui, sans-serif; color: #161616; margin: 0;";
    const title = document.createElement("span");
    title.textContent = text;
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".pdf,.doc,.docx,.txt,.rtf,.odt";
    input.name = `candidat-${kind}`;
    input.style.cssText = "all: revert; box-sizing: border-box; width: 100%; max-width: 136px; font: 10.5px system-ui, sans-serif;";
    const state = document.createElement("span");
    state.style.cssText = "font-weight: 400; color: #555; overflow-wrap: anywhere;";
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

  // The report Claude reads: plain text in the page itself, at the top of the form. Claude's page-text
  // tool keeps only the page's main content (<main>, the form...), where a panel fixed on the side is
  // not. Hidden like "skip to content" links: no space taken, still part of the page text.
  const copy = document.createElement("div");
  copy.id = "candidat-rapport";
  copy.setAttribute("data-candidat", "copy");
  copy.setAttribute("role", "status");
  copy.style.cssText = "all: initial; position: absolute !important; width: 1px !important; height: 1px !important; overflow: hidden !important;"
    + " clip: rect(0 0 0 0) !important; clip-path: inset(50%) !important; white-space: pre-wrap !important; margin: -1px !important;";
  let reportText = "";
  const inPanel = (node) => Boolean(node.closest?.("[data-candidat]"));
  const visible = (node) => node.getClientRects().length > 0;
  // The form of the page: the <form> holding the most visible fields, else the closest block holding
  // them all; <main> or <body> when the form is in a frame of another site.
  function anchor() {
    const fields = [...document.querySelectorAll('input:not([type="hidden"]), select, textarea')]
      .filter((f) => !inPanel(f) && visible(f) && !f.closest('header, nav, footer, [role="banner"], [role="navigation"], [role="search"]'));
    const forms = new Map();
    for (const f of fields) if (f.form) forms.set(f.form, (forms.get(f.form) ?? 0) + 1);
    const best = [...forms.entries()].sort((a, b) => b[1] - a[1])[0];
    if (best && best[1] >= 2) return best[0];
    if (fields.length >= 2) {
      let block = fields[0].parentElement;
      while (block && !fields.every((f) => block.contains(f))) block = block.parentElement;
      if (block && block !== document.documentElement) return block;
    }
    return document.querySelector("main, [role='main']") ?? document.body;
  }
  function placeCopy() {
    copy.remove();
    if (!reportText) return;
    copy.textContent = reportText;
    const where = anchor();
    where?.prepend(copy);
  }

  function showReport(text, open = true) {
    reportText = text;
    shownReport.textContent = text;
    placeCopy();
    if (open) host.setAttribute("data-report", "");
    reportToggle.hidden = false;
    reportToggle.style.display = "";
  }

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
    // The copy is out of the page while the extension reads the form.
    copy.remove();
    shownReport.textContent = `CANDIDAT RAPPORT\n${waiting}`;
    host.setAttribute("data-report", "");
    const reply = await send({ type });
    busy = false;
    if (reply?.text) showReport(reply.text);
    else showReport(`ÉTAT : échec · ${{ "no-profile": "aucun profil enregistré dans les options de Candidat", "extension-unavailable": "extension rechargée, recharger la page" }[reply?.error] ?? reply?.error ?? "pas de réponse"}\nCANDIDAT RAPPORT · ${new Date().toTimeString().slice(0, 5)}`);
  }

  button("Remplir", true, "main", () => run("BRIDGE_FILL", "Remplissage en cours…"));
  button("Champs vérifiés", false, "actions", () => run("BRIDGE_ACK", "…"));
  button("Étape suivante vérifiée", false, "actions", () => run("BRIDGE_NEXT", "Vérification de la page…"));
  const reportToggle = button("Rapport", false, "actions", () => host.toggleAttribute("data-report"));
  reportToggle.hidden = true;
  reportToggle.style.display = "none";
  const cvState = fileBox("cv", "CV de cette offre");
  const letterState = fileBox("coverLetter", "Lettre de cette offre");
  fold.addEventListener("click", () => {
    const folded = host.toggleAttribute("data-folded");
    fold.textContent = folded ? "+" : "–";
    fold.setAttribute("aria-label", folded ? "Déplier les outils" : "Replier les outils");
  });
  closeReport.addEventListener("click", () => host.removeAttribute("data-report"));
  const attach = () => (document.body ?? document.documentElement).append(host);
  attach();

  // Some pages rebuild their whole body once their scripts load, or between steps: put the panel and
  // the report copy back.
  let pending = false;
  new MutationObserver(() => {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => {
      pending = false;
      if (!host.isConnected) attach();
      if (reportText && !busy && !copy.isConnected) placeCopy();
    });
  }).observe(document.documentElement, { childList: true, subtree: true });

  // Files already given for this tab (the form spans several pages), and the last report, folded.
  send({ type: "BRIDGE_STATE" }).then((state) => {
    if (state?.cv) cvState.textContent = `Pour cette candidature : ${state.cv}`;
    if (state?.coverLetter) letterState.textContent = `Pour cette candidature : ${state.coverLetter}`;
    if (state?.text) showReport(state.text, false);
  });
})();
