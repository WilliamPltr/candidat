// Background script (event page): routes messages. LLM calls and cache arrive in phase 3.
import { MSG } from "../shared/messages.js";
import { STORAGE_KEYS, normalizeProfile, normalizeSettings, emptyProfile } from "../shared/profile-schema.js";
import { fromExtensionPage } from "../shared/sender.js";
import { MEMORY_KEY, normalizeMemory, mergeRecords } from "../shared/memory.js";
import { answerFields, profileFromCv } from "./llm.js";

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

async function handle(message, sender) {
  // Only a page of the extension may name the tab; from anything else the field is ignored.
  const named = Number.isInteger(message.tabId) && fromExtensionPage(sender?.url, browser.runtime.getURL(""));
  const namedTab = named ? message.tabId : null;
  // Explicit frame targeting is available only to the trusted extension test runner.
  // The popup keeps its current-page behavior; no automatic filling of unrelated iframes.
  const namedFrame = named && Number.isInteger(message.frameId) && message.frameId >= 0 ? message.frameId : null;
  try {
    if (message.type === MSG.FILL_PAGE) {
      const profile = await loadProfile();
      if (!profile) return { ok: false, error: "no-profile" };
      const host = hostOf(named ? (await browser.tabs.get(namedTab)).url : (await activeTab()).url);
      const regions = await getJobRegions();
      const remembered = host ? regions[host] : null;
      const documents = (await browser.storage.local.get(STORAGE_KEYS.documents))[STORAGE_KEYS.documents] ?? null;
      const memory = Object.values((await loadMemory()).records);
      const tabId = named ? namedTab : await activeTabId();
      const frame = namedFrame === null ? await pickFrame(tabId) : { frameId: namedFrame };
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
