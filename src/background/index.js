// Background script (event page): routes messages. LLM calls and cache arrive in phase 3.
import { MSG } from "../shared/messages.js";
import { STORAGE_KEYS, normalizeProfile } from "../shared/profile-schema.js";
import { fromExtensionPage } from "../shared/sender.js";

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
async function callContent(command, payload, tabId = null) {
  tabId ??= await activeTabId();
  const [result] = await browser.scripting.executeScript({
    target: { tabId },
    func: runInPage,
    args: [browser.runtime.getURL(CONTENT_ENTRY), command, payload ?? null],
  });
  return result?.result;
}

async function loadProfile() {
  const stored = await browser.storage.local.get(STORAGE_KEYS.profile);
  return stored[STORAGE_KEYS.profile] ? normalizeProfile(stored[STORAGE_KEYS.profile]) : null;
}

function safeName(text) {
  return String(text).toLowerCase().replace(/[^a-z0-9.-]+/g, "-").replace(/^-+|-+$/g, "");
}

// Downloads the sanitized snapshot. `npm run dev` points Firefox's download folder to fixtures/.
async function saveFixture() {
  const snapshot = await callContent("capturePage");
  const stamp = new Date().toISOString().slice(0, 16).replace(/[-:]/g, "").replace("T", "-");
  const filename = `generic-${safeName(snapshot.host)}-${stamp}.html`;
  const url = URL.createObjectURL(new Blob([snapshot.html], { type: "text/html" }));
  try {
    await browser.downloads.download({ url, filename, saveAs: false, conflictAction: "uniquify" });
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
  return { filename, kilobytes: Math.round(snapshot.html.length / 1024) };
}

async function handle(message, sender) {
  // Only a page of the extension may name the tab; from anything else the field is ignored.
  const named = Number.isInteger(message.tabId) && fromExtensionPage(sender?.url, browser.runtime.getURL(""));
  const namedTab = named ? message.tabId : null;
  try {
    if (message.type === MSG.FILL_PAGE) {
      const profile = await loadProfile();
      if (!profile) return { ok: false, error: "no-profile" };
      const host = hostOf(named ? (await browser.tabs.get(namedTab)).url : (await activeTab()).url);
      const regions = await getJobRegions();
      const remembered = host ? regions[host] : null;
      const documents = (await browser.storage.local.get(STORAGE_KEYS.documents))[STORAGE_KEYS.documents] ?? null;
      const report = await callContent("fillPage", { profile, overwrite: false, jobRegion: remembered?.region ?? null, documents }, namedTab);
      // Remember a zone found on the page for the next steps of this site (a choice made by hand wins).
      if (host && report?.jobRegionDetected && !remembered?.manual) {
        regions[host] = { region: report.jobRegionDetected, manual: false };
        await browser.storage.local.set({ jobRegionByHost: regions });
      }
      return { ok: true, report: { ...report, jobRegionManual: Boolean(remembered?.manual) } };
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

console.log("Candidat: background ready");
