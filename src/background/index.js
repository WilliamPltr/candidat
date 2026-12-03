// Background script (event page): routes messages. LLM calls and cache arrive in phase 3.
import { MSG } from "../shared/messages.js";
import { STORAGE_KEYS, normalizeProfile, normalizeSettings, emptyProfile } from "../shared/profile-schema.js";
import { fromExtensionPage } from "../shared/sender.js";
import { MEMORY_KEY, normalizeMemory, mergeRecords } from "../shared/memory.js";
import { answerFields, profileFromCv } from "./llm.js";
import { BRIDGE_KEY, BRIDGE_SCRIPT_ID, bridgeOrigins } from "../shared/bridge-hosts.js";

const CONTENT_ENTRY = "src/content/index.js";

// Runs inside the page (content script world). Module imports are dynamic because
// scripting.executeScript cannot load ES modules directly.
async function runInPage(url, command, payload) {
  const mod = await import(url);
  return mod[command](payload);
}

async function activeTab() {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tab) throw new Error("no-tab");
  return tab;
}

async function activeTabId() {
  return (await activeTab()).id;
}

const hostOf = (url) => {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
};

// Job zone per site ("careers.example.com" -> "EU"): chosen in the popup, or detected on an
// earlier page of the same site. Later steps often do not show the job location any more.
async function getJobRegions() {
  return (await browser.storage.local.get("jobRegionByHost")).jobRegionByHost ?? {};
}

// `tabId`: the tab an extension page named (the development trigger, see scripts/fill.js); the
// active tab otherwise.
async function callContent(command, payload, tabId = null, frameId = null) {
  tabId ??= await activeTabId();
  const [result] = await browser.scripting.executeScript({
    target: { tabId, ...(frameId === null ? {} : { frameIds: [frameId] }) },
    func: runInPage,
    args: [browser.runtime.getURL(CONTENT_ENTRY), command, payload ?? null],
  });
  return result?.result;
}

// Every frame of the tab the extension may reach: [{ frameId, result }].
async function callAllFrames(command, tabId) {
  try {
    return await browser.scripting.executeScript({
      target: { tabId, allFrames: true },
      func: runInPage,
      args: [browser.runtime.getURL(CONTENT_ENTRY), command, null],
    });
  } catch {
    return [];
  }
}

// The frame that holds the application: the page itself, or a frame of an ATS embedded in it
// (Greenhouse, Lever, iCIMS on a career site) when it has more fields. A frame the extension may not
// reach yet is reported, so the popup can ask for access to its site.
const MIN_FORM_FIELDS = 3;
// Frame filled last in each tab, so "Retenir cette page" reads the same one.
const lastFrame = new Map();
async function pickFrame(tabId) {
  const hints = await callContent("frameHints", null, tabId, 0).catch(() => []);
  if (!hints?.length) return { frameId: null };
  const counts = (await callAllFrames("countFields", tabId)).filter((r) => typeof r.result === "number");
  const top = counts.find((r) => r.frameId === 0)?.result ?? 0;
  const best = counts.filter((r) => r.frameId !== 0).sort((a, b) => b.result - a.result)[0];
  if (best && best.result >= MIN_FORM_FIELDS && best.result > top) return { frameId: best.frameId };
  if (top >= MIN_FORM_FIELDS) return { frameId: null };
  for (const origin of hints) {
    if (!(await browser.permissions.contains({ origins: [`${origin}/*`] }))) return { frameId: null, needsAccess: origin };
  }
  return { frameId: null };
}

async function loadProfile() {
  const stored = await browser.storage.local.get(STORAGE_KEYS.profile);
  return stored[STORAGE_KEYS.profile] ? normalizeProfile(stored[STORAGE_KEYS.profile]) : null;
}

// Answer memory (shared/memory.js). Writes are queued: answers of one page arrive in bursts.
async function loadMemory() {
  return normalizeMemory((await browser.storage.local.get(MEMORY_KEY))[MEMORY_KEY]);
}
let memoryWrites = Promise.resolve();
function learn(records) {
  const run = memoryWrites.then(async () => {
    const memory = await loadMemory();
    const changed = mergeRecords(memory, Array.isArray(records) ? records.slice(0, 200) : []);
    if (changed) await browser.storage.local.set({ [MEMORY_KEY]: memory });
    return changed;
  });
  memoryWrites = run.catch(() => {});
  return run;
}

function safeName(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "");
}

// Downloads the sanitized snapshot. `npm run dev` points Firefox's download folder to fixtures/.
async function saveFixture() {
  const snapshot = await callContent("capturePage");
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const filename = `generic-${safeName(snapshot.host)}-${stamp}.html`;
  // Chromium service workers do not expose URL.createObjectURL.
  const blobUrl = typeof URL.createObjectURL === "function";
  const url = blobUrl ? URL.createObjectURL(new Blob([snapshot.html], { type: "text/html" }))
    : `data:text/html;charset=utf-8,${encodeURIComponent(snapshot.html)}`;
  try {
    await browser.downloads.download({ url, filename, saveAs: false, conflictAction: "uniquify" });
  } finally {
    if (blobUrl) setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return { filename, kilobytes: Math.round(snapshot.html.length / 1024) };
}

// Fills the form of a tab (the frame holding it, or `frameId`). `documents`: files to attach instead
// of the stored ones (this application's CV and letter, given in the Candidat panel).
async function fillTab(tabId, frameId = null, { override = null } = {}) {
  const profile = await loadProfile();
  if (!profile) return { ok: false, error: "no-profile" };
  const host = hostOf((await browser.tabs.get(tabId)).url);
  const regions = await getJobRegions();
  const remembered = host ? regions[host] : null;
  const stored = (await browser.storage.local.get(STORAGE_KEYS.documents))[STORAGE_KEYS.documents] ?? null;
  const documents = override ? { ...(stored ?? {}), ...override } : stored;
  const memory = Object.values((await loadMemory()).records);
  const frame = frameId === null ? await pickFrame(tabId) : { frameId };
  lastFrame.set(tabId, frame.frameId);
  // An event page is stopped after 30 seconds without an extension call; a long fill must not be.
  const keepAlive = setInterval(() => browser.runtime.getPlatformInfo(), 10_000);
  let report;
  try {
    report = await callContent("fillPage", { profile, overwrite: false,
      jobRegion: remembered?.manual ? remembered.region : null,
      fallbackJobRegion: remembered?.manual ? null : remembered?.region ?? null, documents, memory }, tabId, frame.frameId);
  } finally {
    clearInterval(keepAlive);
  }
  // Remember a zone found on the page for the next steps of this site (a choice made by hand wins).
  if (host && report?.jobRegionDetected && !remembered?.manual) {
    regions[host] = { region: report.jobRegionDetected, manual: false };
    await browser.storage.local.set({ jobRegionByHost: regions });
  }
  return { ok: true, report: { ...report, jobRegionManual: Boolean(remembered?.manual), inFrame: frame.frameId > 0, frameNeedsAccess: frame.needsAccess ?? null } };
}

// --- Candidat panel (src/bridge/bridge.js) ---
// Per tab: this application's files, the step number, the last report. Kept in session storage too,
// since a Chrome service worker is stopped between clicks.
const bridgeTabs = new Map();
const sessionArea = browser.storage.session ?? null;
async function tabState(tabId) {
  if (!bridgeTabs.has(tabId)) {
    const saved = sessionArea ? (await sessionArea.get(`bridge:${tabId}`))[`bridge:${tabId}`] : null;
    bridgeTabs.set(tabId, saved ?? { documents: {}, step: 1, text: null });
  }
  return bridgeTabs.get(tabId);
}
async function saveTabState(tabId) {
  if (sessionArea) await sessionArea.set({ [`bridge:${tabId}`]: bridgeTabs.get(tabId) }).catch(() => {});
}
browser.tabs.onRemoved?.addListener((tabId) => {
  bridgeTabs.delete(tabId);
  sessionArea?.remove(`bridge:${tabId}`).catch(() => {});
});

const DOCUMENT_KINDS = new Set(["cv", "coverLetter"]);
async function bridge(message, sender) {
  // Only the panel this extension put in a page (top frame of a tab) talks here.
  if (sender?.id !== browser.runtime.id || !sender.tab || sender.frameId !== 0) return { ok: false, error: "page-unavailable" };
  const tabId = sender.tab.id;
  const state = await tabState(tabId);
  const cv = state.documents.cv?.name ?? null;
  const frame = lastFrame.get(tabId) ?? null;
  let reply;
  if (message.type === MSG.BRIDGE_STATE) {
    return { ok: true, cv, coverLetter: state.documents.coverLetter?.name ?? null, text: state.text };
  }
  if (message.type === MSG.BRIDGE_DOCUMENT) {
    if (!DOCUMENT_KINDS.has(message.kind) || typeof message.data !== "string" || message.data.length > 14_000_000) return { ok: false, error: "bad-file" };
    state.documents[message.kind] = { name: String(message.name ?? "document.pdf").slice(0, 200), type: String(message.mime ?? "application/pdf"), data: message.data };
    await saveTabState(tabId);
    return { ok: true };
  }
  // Every click of the panel is numbered: Claude sees the report changed even when its text did not.
  const ACTIONS = { [MSG.BRIDGE_FILL]: "Remplir", [MSG.BRIDGE_ACK]: "Champs vérifiés", [MSG.BRIDGE_NEXT]: "Étape suivante vérifiée" };
  if (!ACTIONS[message.type]) return { ok: false, error: "unknown" };
  state.actions = (state.actions ?? 0) + 1;
  const stored = (await browser.storage.local.get(STORAGE_KEYS.documents))[STORAGE_KEYS.documents] ?? {};
  const context = {
    step: state.step, cv: cv ?? stored.cv?.name ?? null,
    action: { n: state.actions, name: ACTIONS[message.type] },
    documents: { cv, coverLetter: state.documents.coverLetter?.name ?? null, storedCv: stored.cv?.name ?? null, storedLetter: stored.coverLetter?.name ?? null },
  };
  if (message.type === MSG.BRIDGE_FILL) {
    const filled = await fillTab(tabId, null, { override: Object.keys(state.documents).length ? state.documents : null });
    if (!filled.ok) return filled;
    const r = filled.report;
    const notes = [];
    if (r.frameNeedsAccess) notes.push(`Formulaire dans un cadre de ${r.frameNeedsAccess} : autoriser ce site dans les options de Candidat.`);
    if (r.jobRegion) notes.push(`Zone du poste : ${r.jobRegion}${r.jobRegionManual ? " (choisie à la main)" : ""}.`);
    reply = { text: await callContent("bridgeReport", { ...context, note: notes.join(" ") || null }, tabId, lastFrame.get(tabId) ?? null) };
  } else if (message.type === MSG.BRIDGE_ACK) {
    reply = { text: await callContent("bridgeAck", context, tabId, frame) };
  } else {
    const result = await callContent("bridgeNext", context, tabId, frame);
    if (result?.moved) state.step++;
    reply = { moved: Boolean(result?.moved), text: result?.text };
  }
  state.text = reply.text ?? null;
  await saveTabState(tabId);
  return { ok: true, ...reply };
}

// Registers the panel on the application sites, or removes it, from the "Pilotage par Claude"
// option. Called at start and when the option changes. Needs the sites' permission (asked by the
// options page); without it, nothing is registered.
async function syncBridge() {
  if (!browser.scripting?.registerContentScripts) return { registered: false, reason: "unsupported" };
  const settings = (await browser.storage.local.get(BRIDGE_KEY))[BRIDGE_KEY] ?? {};
  const existing = await browser.scripting.getRegisteredContentScripts({ ids: [BRIDGE_SCRIPT_ID] }).catch(() => []);
  const drop = () => (existing.length ? browser.scripting.unregisterContentScripts({ ids: [BRIDGE_SCRIPT_ID] }) : null);
  if (!settings.enabled) {
    await drop();
    return { registered: false, reason: "off" };
  }
  const wanted = bridgeOrigins(settings.extraHosts ?? []);
  const granted = [];
  for (const origin of wanted) if (await browser.permissions.contains({ origins: [origin] })) granted.push(origin);
  if (!granted.length) {
    await drop();
    return { registered: false, reason: "no-permission" };
  }
  // Chrome needs the promise-based "browser" namespace in the content script world too.
  const js = BRIDGE_NEEDS_POLYFILL ? ["vendor/browser-polyfill.js", "src/bridge/bridge.js"] : ["src/bridge/bridge.js"];
  // Already registered the same way (a service worker restarts often): leave it.
  const same = existing[0] && JSON.stringify([...(existing[0].matches ?? [])].sort()) === JSON.stringify([...granted].sort())
    && JSON.stringify(existing[0].js) === JSON.stringify(js);
  if (same) return { registered: true, sites: granted.length, missing: wanted.length - granted.length };
  await drop();
  await browser.scripting.registerContentScripts([{ id: BRIDGE_SCRIPT_ID, matches: granted, js, runAt: "document_idle", allFrames: false, persistAcrossSessions: true }]);
  return { registered: true, sites: granted.length, missing: wanted.length - granted.length };
}
const BRIDGE_NEEDS_POLYFILL = !browser.runtime.getURL("").startsWith("moz-extension://");

async function handle(message, sender) {
  // Only a page of the extension may name the tab; from anything else the field is ignored.
  const named = Number.isInteger(message.tabId) && fromExtensionPage(sender?.url, browser.runtime.getURL(""));
  const namedTab = named ? message.tabId : null;
  // Explicit frame targeting is available only to the trusted extension test runner.
  // The popup keeps its current-page behavior; no automatic filling of unrelated iframes.
  const namedFrame = named && Number.isInteger(message.frameId) && message.frameId >= 0 ? message.frameId : null;
  try {
    if (message.type === MSG.FILL_PAGE) {
      const tabId = named ? namedTab : await activeTabId();
      return await fillTab(tabId, namedFrame);
    }
    if (message.type?.startsWith?.("BRIDGE_") && message.type !== MSG.BRIDGE_SYNC) return await bridge(message, sender);
    if (message.type === MSG.BRIDGE_SYNC) {
      if (!fromExtensionPage(sender?.url, browser.runtime.getURL(""))) return { ok: false, error: "page-unavailable" };
      return { ok: true, ...(await syncBridge()) };
    }
    if (message.type === MSG.GET_JOB_REGION) {
      const host = hostOf((await activeTab()).url);
      return { ok: true, host, ...((host && (await getJobRegions())[host]) || {}) };
    }
    if (message.type === MSG.SET_JOB_REGION) {
      const host = hostOf((await activeTab()).url);
      if (!host) return { ok: false, error: "page-unavailable" };
      const regions = await getJobRegions();
      if (message.region) regions[host] = { region: message.region, manual: true };
      else delete regions[host];
      await browser.storage.local.set({ jobRegionByHost: regions });
      return { ok: true };
    }
    if (message.type === MSG.SAVE_FIXTURE) return { ok: true, ...(await saveFixture()) };
    // From a page the extension filled (content/learn.js): any sender of this extension may teach it.
    if (message.type === MSG.MEMORY_LEARN) return { ok: true, saved: await learn(message.records) };
    if (message.type === MSG.LLM_ANSWER) {
      const settings = normalizeSettings((await browser.storage.local.get(STORAGE_KEYS.settings))[STORAGE_KEYS.settings]);
      if (settings.llmEnabled === false) return { ok: true, answers: [], calls: 0, error: "disabled" };
      const profile = await loadProfile();
      if (!profile || !Array.isArray(message.fields)) return { ok: true, answers: [], calls: 0 };
      return { ok: true, ...(await answerFields({ settings, profile, fields: message.fields, job: message.job ?? {}, storage: browser.storage.local })) };
    }
    if (message.type === MSG.PROFILE_FROM_CV) {
      if (!fromExtensionPage(sender?.url, browser.runtime.getURL(""))) return { ok: false, error: "page-unavailable" };
      const settings = normalizeSettings((await browser.storage.local.get(STORAGE_KEYS.settings))[STORAGE_KEYS.settings]);
      const docs = (await browser.storage.local.get(STORAGE_KEYS.documents))[STORAGE_KEYS.documents] ?? {};
      const keepAlive = setInterval(() => browser.runtime.getPlatformInfo(), 10_000);
      try {
        return { ok: true, ...(await profileFromCv({ settings, cv: docs.cv, template: emptyProfile() })) };
      } finally {
        clearInterval(keepAlive);
      }
    }
    if (message.type === MSG.CHECK_ELIGIBILITY) {
      const profile = await loadProfile();
      if (!profile) return { ok: true, verdict: null };
      const tab = await activeTab();
      const remembered = hostOf(tab.url) ? (await getJobRegions())[hostOf(tab.url)] : null;
      const result = await callContent("eligibility", { profile, jobRegion: remembered?.manual ? remembered.region : null }, tab.id, 0);
      return { ok: true, ...(result ?? { verdict: null }) };
    }
    if (message.type === MSG.NEXT_FIELD) {
      const tabId = await activeTabId();
      return { ok: true, ...(await callContent("nextToCheck", null, tabId, lastFrame.get(tabId) ?? null)) };
    }
    if (message.type === MSG.LEARN_PAGE) {
      const tabId = named ? namedTab : await activeTabId();
      return { ok: true, ...(await callContent("learnPage", null, tabId, namedFrame ?? lastFrame.get(tabId) ?? null)) };
    }
    if (message.type === MSG.CLEAR_MARKS) {
      await callContent("clearMarks");
      return { ok: true };
    }
  } catch (err) {
    console.error("Candidat:", err);
    return { ok: false, error: "page-unavailable" };
  }
  return undefined;
}

browser.runtime.onMessage.addListener((message, sender) => handle(message, sender));
syncBridge().catch((err) => console.warn("Candidat: panel registration", err));

// Development trigger (see scripts/fill.js): when the user granted access to every page in the
// options ("Pilotage de développement"), the options page is kept open in a background tab, since
// it is the page that talks to the local relay. At every start of this script (a reload of the
// extension included) the page is called: no answer means the tab is the inert one of the previous
// version, so it is reloaded; no tab at all, so one is opened. Without that access, nothing happens.
// What it does is reported to the local relay when it runs, since a background console is out of reach.
const devNote = (diag) => fetch("http://127.0.0.1:9333/result", { method: "POST", body: JSON.stringify({ id: 0, diag }) }).catch(() => {});

// A page that was never shown does not run in Firefox: it is brought up for a moment, then the
// tab the user was on is given back.
async function showBriefly(tabId) {
  const [previous] = await browser.tabs.query({ active: true, currentWindow: true });
  await browser.tabs.update(tabId, { active: true });
  await new Promise((resolve) => setTimeout(resolve, 2500));
  if (previous && previous.id !== tabId) await browser.tabs.update(previous.id, { active: true });
}

async function keepDevPageOpen() {
  try {
    const granted = await browser.permissions.contains({ origins: ["<all_urls>"] });
    if (!granted) return;
    const url = browser.runtime.getURL("src/options/options.html");
    const all = await browser.tabs.query({});
    const open = all.filter((tab) => tab.url === url);
    devNote(`${all.length} onglets vus, ${open.length} d'options`);
    if (!open.length) {
      const tab = await browser.tabs.create({ url, active: false });
      devNote(`page d'options ouverte (onglet ${tab.id})`);
      await showBriefly(tab.id);
      return;
    }
    const alive = await browser.runtime.sendMessage({ type: MSG.DEV_PING }).then((r) => r?.alive === true, () => false);
    devNote(alive ? "page d'options vivante" : `page d'options inerte, rechargée (${open.length} onglet)`);
    if (alive) return;
    await Promise.all(open.map((tab) => browser.tabs.reload(tab.id)));
    await showBriefly(open[0].id);
  } catch (err) {
    devNote(`échec : ${err?.message ?? err}`);
  }
}
if (browser.runtime.getURL("").startsWith("moz-extension://")) keepDevPageOpen();
console.log("Candidat: background ready");
