import {
  TABS, PROVIDERS, STORAGE_KEYS, emptyItem, emptyProfile, normalizeProfile, normalizeSettings,
} from "../shared/profile-schema.js";
import { MSG } from "../shared/messages.js";
import { BRIDGE_KEY, bridgeOrigins, originPattern } from "../shared/bridge-hosts.js";
import { MEMORY_KEY, normalizeMemory } from "../shared/memory.js";

const $ = (id) => document.getElementById(id);

let profile = emptyProfile();
let activeTab = TABS[0].id;
let dirty = false;
let settings = normalizeSettings(null);

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === "class") node.className = v;
    else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) node.setAttribute(k, v === true ? "" : v);
  }
  node.append(...children);
  return node;
}

function say(id, text) {
  $(id).textContent = text;
}

// --- Value conversion between form controls and profile values ---

const YESNO = [["", "—"], ["true", "Oui"], ["false", "Non"]];

function toControlValue(type, value) {
  if (value === null || value === undefined) return "";
  if (type === "tags") return value.join(", ");
  return String(value);
}

function fromControlValue(type, raw) {
  const text = raw.trim();
  if (type === "tags") return text ? text.split(",").map((s) => s.trim()).filter(Boolean) : [];
  if (text === "") return null;
  if (type === "number") {
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  }
  if (type === "yesno") return text === "true" ? true : text === "false" ? false : text;
  return text;
}

function makeControl(field, id, value, onChange) {
  let control;
  if (field.type === "yesno") {
    control = el("select", { class: "input", id });
    const options = [...YESNO];
    // Keep free-text answers (for example an imported placeholder) selectable instead of losing them.
    if (typeof value === "string" && value !== "") options.push([value, value]);
    for (const [v, label] of options) control.append(el("option", { value: v }, label));
    control.value = toControlValue("yesno", value);
  } else if (field.type === "textarea") {
    control = el("textarea", { class: "input", id, rows: 3 });
    control.value = toControlValue(field.type, value);
  } else {
    control = el("input", {
      class: "input", id,
      type: field.type === "number" ? "number" : "text",
      placeholder: field.placeholder, spellcheck: "false",
    });
    control.value = toControlValue(field.type, value);
  }
  control.addEventListener("input", () => onChange(fromControlValue(field.type, control.value)));
  control.addEventListener("change", () => onChange(fromControlValue(field.type, control.value)));
  return control;
}

function markDirty() {
  dirty = true;
  say("profile-status", "Modifications non enregistrées.");
}

let uid = 0;
function fieldRow(field, value, onChange) {
  const id = `f${uid++}`;
  return el("div", { class: "field" }, el("label", { for: id }, field.label), makeControl(field, id, value, (v) => { onChange(v); markDirty(); }));
}

// --- Rendering ---

function renderGroup(block) {
  const data = profile[block.path];
  return el("fieldset", { class: "group" },
    el("legend", {}, block.title),
    ...block.fields.map((fl) => fieldRow(fl, data[fl.key], (v) => { data[fl.key] = v; })));
}

function renderList(block) {
  const items = profile[block.path];
  const wrap = el("div", {});
  items.forEach((item, i) => {
    const title = item[block.titleKey];
    wrap.append(el("fieldset", { class: "group" },
      el("legend", {}, `${block.itemLabel} ${i + 1}${title ? ` : ${title}` : ""}`),
      ...block.fields.map((fl) => fieldRow(fl, item[fl.key], (v) => { item[fl.key] = v; })),
      el("div", { class: "group-actions" },
        el("button", { type: "button", class: "btn", onclick: () => { items.splice(i, 1); markDirty(); render(); } }, "Retirer"))));
  });
  wrap.append(el("div", { class: "actions" },
    el("button", { type: "button", class: "btn", onclick: () => { items.push(emptyItem(block)); markDirty(); render(); } }, block.addLabel)));
  return wrap;
}

function renderTags(block) {
  const field = { type: "tags", label: block.label, placeholder: block.placeholder };
  return el("fieldset", { class: "group" }, el("legend", {}, block.title),
    fieldRow(field, profile[block.path], (v) => { profile[block.path] = v; }));
}

function renderTabs() {
  const tabs = $("tabs");
  tabs.replaceChildren(...TABS.map((tab) => el("button", {
    type: "button", class: "tab", role: "tab", id: `tab-${tab.id}`,
    "aria-selected": String(tab.id === activeTab), "aria-controls": "panel",
    onclick: () => { activeTab = tab.id; render(); },
  }, tab.label)));
}

function render() {
  renderTabs();
  const tab = TABS.find((t) => t.id === activeTab);
  const panel = $("panel");
  panel.setAttribute("aria-labelledby", `tab-${tab.id}`);
  panel.replaceChildren(...tab.blocks.map((b) => (b.kind === "group" ? renderGroup(b) : b.kind === "list" ? renderList(b) : renderTags(b))));
}

// --- Storage ---

async function loadAll() {
  const stored = await browser.storage.local.get(Object.values(STORAGE_KEYS));
  try {
    profile = stored[STORAGE_KEYS.profile] ? normalizeProfile(stored[STORAGE_KEYS.profile]) : emptyProfile();
  } catch {
    profile = emptyProfile();
    say("profile-status", "Profil enregistré illisible. Importe une sauvegarde JSON.");
  }
  settings = normalizeSettings(stored[STORAGE_KEYS.settings]);
  $("api-provider").replaceChildren(...Object.entries(PROVIDERS).map(([id, p]) => el("option", { value: id }, p.label)));
  $("api-provider").value = settings.provider;
  showProvider();
  showDocNames(stored[STORAGE_KEYS.documents] ?? {});
  render();
}

async function saveProfile() {
  await browser.storage.local.set({ [STORAGE_KEYS.profile]: profile });
  dirty = false;
  say("profile-status", "Profil enregistré.");
}

function exportProfile() {
  const blob = new Blob([JSON.stringify(profile, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: "profile.json" });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  say("profile-status", "Profil exporté. Garde ce fichier hors du dépôt git.");
}

async function importProfile(file) {
  try {
    profile = normalizeProfile(JSON.parse(await file.text()));
  } catch (err) {
    const known = err instanceof SyntaxError ? "Fichier illisible. Choisis un JSON exporté depuis Candidat." : err.message;
    say("profile-status", `${known} Le profil actuel est inchangé.`);
    return;
  }
  render();
  markDirty();
  say("profile-status", "Profil importé. Clique sur Enregistrer pour le garder.");
}

// Keep the key and model fields in settings so switching provider does not lose what was typed.
function captureProvider() {
  const id = settings.provider;
  settings.keys[id] = $("api-key").value.trim();
  settings.models[id] = $("api-model").value.trim() || PROVIDERS[id].defaultModel;
}

function showProvider() {
  const id = settings.provider;
  $("api-key-label").textContent = `Clé API ${PROVIDERS[id].label}`;
  $("api-key").value = settings.keys[id];
  $("api-model").value = settings.models[id];
  $("api-model").placeholder = PROVIDERS[id].defaultModel;
}

async function saveSettings() {
  captureProvider();
  await browser.storage.local.set({ [STORAGE_KEYS.settings]: settings });
  $("api-model").value = settings.models[settings.provider];
  say("api-status", "Réglages enregistrés.");
}

// --- Documents (stored as base64, never in the repo) ---

function readAsBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function showDocNames(docs) {
  $("cv-name").textContent = docs.cv ? `Enregistré : ${docs.cv.name}` : "Aucun fichier.";
  $("letter-name").textContent = docs.coverLetter ? `Enregistré : ${docs.coverLetter.name}` : "Aucun fichier.";
}

async function importDocument(slot, file) {
  if (!file) return;
  if (file.type !== "application/pdf") {
    say("docs-status", "Fichier refusé. Choisis un PDF.");
    return;
  }
  const stored = await browser.storage.local.get(STORAGE_KEYS.documents);
  const docs = { ...(stored[STORAGE_KEYS.documents] ?? {}), [slot]: { name: file.name, type: file.type, data: await readAsBase64(file) } };
  await browser.storage.local.set({ [STORAGE_KEYS.documents]: docs });
  showDocNames(docs);
  say("docs-status", "Document enregistré.");
}

// --- Pilotage par Claude: the Candidat panel on application sites ---

async function showBridge() {
  const settings = (await browser.storage.local.get(BRIDGE_KEY))[BRIDGE_KEY] ?? {};
  if (document.activeElement !== $("bridge-hosts")) $("bridge-hosts").value = (settings.extraHosts ?? []).join("\n");
  const state = await browser.runtime.sendMessage({ type: MSG.BRIDGE_SYNC }).catch(() => null);
  const text = !settings.enabled ? "Désactivé."
    : state?.registered ? `Activé sur ${state.sites} sites${state.missing ? ` (${state.missing} sans autorisation)` : ""}.`
      : state?.reason === "no-permission" ? "Autorisation des sites refusée." : state?.reason === "unsupported" ? "Navigateur trop ancien." : "Non actif.";
  say("bridge-status", text);
  $("bridge-on").textContent = settings.enabled ? "Mettre à jour" : "Activer";
  $("bridge-off").hidden = !settings.enabled;
}

// permissions.request needs a user gesture: it is called straight from the click, before any await.
$("bridge-on").addEventListener("click", async () => {
  const lines = $("bridge-hosts").value.split(/\s+/).filter(Boolean);
  const bad = lines.filter((l) => !originPattern(l));
  if (bad.length) {
    say("bridge-status", `Site non reconnu : ${bad[0]}`);
    return;
  }
  const extraHosts = [...new Set(lines.map((l) => originPattern(l).slice(8, -2)))];
  const granted = await browser.permissions.request({ origins: bridgeOrigins(extraHosts) }).catch(() => false);
  await browser.storage.local.set({ [BRIDGE_KEY]: { enabled: true, extraHosts } });
  if (!granted) say("bridge-status", "Autorisation refusée : le panneau ne s'affichera que sur les sites déjà autorisés.");
  await showBridge();
});
$("bridge-off").addEventListener("click", async () => {
  const settings = (await browser.storage.local.get(BRIDGE_KEY))[BRIDGE_KEY] ?? {};
  await browser.storage.local.set({ [BRIDGE_KEY]: { ...settings, enabled: false } });
  await showBridge();
});
showBridge();

// --- Development trigger: access to every page, only on the user's click ---

const ALL_PAGES = { origins: ["<all_urls>"] };

async function showDevAccess() {
  const granted = await browser.permissions.contains(ALL_PAGES);
  say("dev-status", granted ? "Accès accordé." : "Accès non accordé.");
  $("dev-grant").hidden = granted;
  $("dev-revoke").hidden = !granted;
}

// permissions.request needs a user gesture: it is called straight from the click.
$("dev-grant").addEventListener("click", async () => {
  await browser.permissions.request(ALL_PAGES);
  await showDevAccess();
});
$("dev-revoke").addEventListener("click", async () => {
  await browser.permissions.remove(ALL_PAGES);
  await showDevAccess();
});
showDevAccess();

// While this page stays open and the access is granted, it asks the local debug relay (npm run
// watch) whether `npm run dev:fill` wants a fill, and sends the message the popup sends, naming
// the tab. Nothing else: no page content goes out, only the report's counts.
const RELAY = "http://127.0.0.1:9333";
// The background asks whether this page is alive (a reload of the extension leaves an inert copy).
browser.runtime.onMessage.addListener((message) => (message?.type === MSG.DEV_PING ? Promise.resolve({ alive: true }) : undefined));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function runDevJob({ id, kind, tabUrl, profile: sent }) {
  let result;
  try {
    if (kind === "profile") {
      // The profile as an import would store it (unknown keys and defaults handled the same way).
      const stored = normalizeProfile(sent);
      await browser.storage.local.set({ [STORAGE_KEYS.profile]: stored });
      await fetch(`${RELAY}/result`, { method: "POST", body: JSON.stringify({ id, result: { ok: true, saved: Object.keys(stored).length } }) });
      return;
    }
    const target = (await browser.tabs.query({})).find((t) => t.url === tabUrl);
    if (!target) result = { ok: false, error: "tab" };
    else {
      // A tab that is not shown runs its timers once a second, which makes a fill crawl: the target is
      // shown while it is filled, and the tab the user was on is given back after.
      const [previous] = await browser.tabs.query({ active: true, currentWindow: true });
      if (!target.active) await browser.tabs.update(target.id, { active: true });
      try {
        result = { ...(await browser.runtime.sendMessage({ type: MSG.FILL_PAGE, tabId: target.id })), url: tabUrl };
      } finally {
        if (previous && previous.id !== target.id) await browser.tabs.update(previous.id, { active: true });
      }
    }
  } catch (err) {
    result = { ok: false, error: String(err?.message ?? err) };
  }
  await fetch(`${RELAY}/result`, { method: "POST", body: JSON.stringify({ id, result }) });
}

// The state of the link to the relay, shown under the access status: when the trigger does not
// answer, this says why.
async function devLoop() {
  let shown = "";
  const show = (text) => {
    if (text !== shown) say("dev-status", (shown = text));
  };
  for (;;) {
    let wait = 1000;
    try {
      if (await browser.permissions.contains(ALL_PAGES)) {
        const job = await (await fetch(`${RELAY}/job`)).json();
        show("Accès accordé. Relais joint.");
        if (job.id) await runDevJob(job);
      } else {
        show("Accès non accordé.");
        wait = 3000;
      }
    } catch (err) {
      show(`Accès accordé. Relais injoignable (${err?.message ?? err}).`); // not running, or refused
      wait = 3000;
    }
    await pause(wait);
  }
}
if (browser.runtime.getURL("").startsWith("moz-extension://")) devLoop();

// --- Wiring ---

// --- Profile from the CV (background/llm.js): only the empty values are completed ---

const isEmpty = (v) => v === "" || v === null || v === undefined || Array.isArray(v) && v.length === 0;
function fillEmpty(target, source) {
  let n = 0;
  for (const [k, v] of Object.entries(source ?? {})) {
    if (!(k in target) || isEmpty(v)) continue;
    if (Array.isArray(target[k])) {
      if (target[k].length === 0 && Array.isArray(v)) {
        target[k] = v.filter((x) => x && typeof x === "object" || typeof x === "string");
        n += target[k].length;
      }
    } else if (target[k] && typeof target[k] === "object") {
      if (v && typeof v === "object" && !Array.isArray(v)) n += fillEmpty(target[k], v);
    } else if (isEmpty(target[k]) && typeof v !== "object") {
      target[k] = v;
      n++;
    }
  }
  return n;
}
const CV_ERRORS = { "no-anthropic-key": "Il faut une clé Anthropic (fenêtre Clé API) : elle lit les PDF.", "no-cv": "Enregistre d'abord ton CV.",
  "bad-key": "Clé API refusée.", "rate-limited": "Quota atteint, réessaie plus tard.", timeout: "Pas de réponse à temps.", network: "Réseau injoignable.",
  unreadable: "Réponse illisible, réessaie.", refused: "Requête refusée." };
$("cv-profile").addEventListener("click", async () => {
  $("cv-profile").disabled = true;
  say("docs-status", "Lecture du CV...");
  try {
    const r = await browser.runtime.sendMessage({ type: MSG.PROFILE_FROM_CV });
    if (!r?.ok || r.error) {
      say("docs-status", CV_ERRORS[r?.error] ?? "Échec de la lecture du CV.");
      return;
    }
    const n = fillEmpty(profile, normalizeProfile(r.profile));
    if (n) {
      markDirty();
      render();
    }
    say("docs-status", n ? `${n} valeur${n > 1 ? "s" : ""} reprise${n > 1 ? "s" : ""} du CV. Vérifie le profil puis Enregistrer.` : "Rien de nouveau : le profil contient déjà ce que dit le CV.");
  } finally {
    $("cv-profile").disabled = false;
  }
});

// --- Answer memory (shared/memory.js) ---

const HOW = { choice: "choix", multi: "cases", text: "texte", long: "texte long", date: "date" };
let memory = normalizeMemory(null);
let clearArmed = false;

async function loadMemoryView() {
  memory = normalizeMemory((await browser.storage.local.get(MEMORY_KEY))[MEMORY_KEY]);
  renderMemory();
}

async function saveMemory(message) {
  await browser.storage.local.set({ [MEMORY_KEY]: memory });
  renderMemory();
  if (message) say("memory-status", message);
}

function renderMemory() {
  const term = $("memory-search").value.trim().toLowerCase();
  const records = Object.values(memory.records)
    .filter((r) => !term || `${r.label} ${[].concat(r.value).join(" ")} ${r.host ?? ""}`.toLowerCase().includes(term))
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
  const rows = records.map((r) => el("div", { role: "listitem" },
    el("span", { class: "q" },
      el("b", {}, r.label || r.q),
      el("span", { class: "a" }, [].concat(r.value).join(", ")),
      el("span", { class: "small" }, [HOW[r.family] ?? r.family, r.override ? `correction pour ${r.host}` : null,
        r.company ? `appris chez ${r.company}` : null, `utilisée ${r.uses ?? 0} fois`].filter(Boolean).join(" · "))),
    el("button", { type: "button", class: "btn", "aria-label": `Oublier : ${r.label || r.q}`, onclick: () => {
      delete memory.records[r.id];
      saveMemory("Réponse oubliée.");
    } }, "Oublier")));
  $("memory-list").replaceChildren(...(rows.length ? rows : [el("div", {}, el("span", { class: "small" },
    term ? "Aucune réponse ne correspond." : "Rien encore : les réponses que tu tapes après « Remplir » apparaîtront ici."))]));
  const total = Object.keys(memory.records).length;
  if (!$("memory-status").textContent || /réponses? en mémoire/.test($("memory-status").textContent)) {
    say("memory-status", `${total} réponse${total > 1 ? "s" : ""} en mémoire.`);
  }
}

$("memory-search").addEventListener("input", renderMemory);
$("memory-export").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(memory, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = el("a", { href: url, download: "candidat-memoire.json" });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});
$("memory-import").addEventListener("click", () => $("memory-import-file").click());
$("memory-import-file").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    const incoming = normalizeMemory(JSON.parse(await file.text()));
    const n = Object.keys(incoming.records).length;
    Object.assign(memory.records, incoming.records);
    await saveMemory(`${n} réponse${n > 1 ? "s" : ""} importée${n > 1 ? "s" : ""}.`);
  } catch {
    say("memory-status", "Fichier illisible : un export de la mémoire est attendu.");
  }
});
// Two clicks: the first one arms, the second one (within 4 s) erases.
$("memory-clear").addEventListener("click", async () => {
  if (!clearArmed) {
    clearArmed = true;
    $("memory-clear").textContent = "Confirmer l'effacement";
    setTimeout(() => { clearArmed = false; $("memory-clear").textContent = "Tout effacer"; }, 4000);
    return;
  }
  clearArmed = false;
  $("memory-clear").textContent = "Tout effacer";
  memory = normalizeMemory(null);
  await saveMemory("Mémoire effacée.");
});
browser.storage.onChanged.addListener((changes, area) => {
  if (area === "local" && changes[MEMORY_KEY]) loadMemoryView();
});
loadMemoryView();

$("save-btn").addEventListener("click", saveProfile);
$("export-btn").addEventListener("click", exportProfile);
$("import-btn").addEventListener("click", () => $("import-file").click());
$("import-file").addEventListener("change", (e) => { const f = e.target.files[0]; e.target.value = ""; if (f) importProfile(f); });
$("api-provider").addEventListener("change", (e) => {
  captureProvider();
  settings.provider = e.target.value;
  showProvider();
  say("api-status", "Fournisseur modifié. Clique sur Enregistrer.");
});
$("api-save").addEventListener("click", saveSettings);
$("cv-file").addEventListener("change", (e) => importDocument("cv", e.target.files[0]));
$("letter-file").addEventListener("change", (e) => importDocument("coverLetter", e.target.files[0]));
window.addEventListener("beforeunload", (e) => { if (dirty) e.preventDefault(); });

loadAll();
