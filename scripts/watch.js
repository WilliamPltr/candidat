// Continuous recorder for the dev Firefox started with `npm run dev:debug`.
// Keeps one WebDriver BiDi session open, installs scripts/debug/recorder.js in every page
// (current tabs and future ones), and appends what happens to ~/.candidat-debug/logs/session-<date>.jsonl.
// Logs live outside the repo (~/.candidat-debug/logs): web-ext reloads the extension on any change
// inside the project, and the logs may describe personal applications.
// Also serves evaluations for scripts/bidi.js on http://127.0.0.1:9333 (only one BiDi session
// can exist at a time, so bidi.js goes through this process while it runs).
// Observes only: never navigates, never clicks, never submits.
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PORT = process.env.BIDI_PORT ?? 9222;
const HTTP_PORT = 9333;
const logDir = pathToFileURL(`${homedir()}/.candidat-debug/logs/`);
mkdirSync(logDir, { recursive: true });
const logFile = new URL(`session-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, "-")}.jsonl`, logDir);
const write = (entry) => appendFileSync(logFile, `${JSON.stringify({ at: new Date().toISOString(), ...entry })}\n`);

const recorder = readFileSync(new URL("./debug/recorder.js", import.meta.url), "utf8");
// A function expression, as BiDi expects for preload scripts and callFunction.
const recorderFn = `function () {\n${recorder}\ncandidatRecorder();\n}`;

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
let nextId = 1;
const pending = new Map();
const urls = new Map(); // context -> url
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

ws.onmessage = (msg) => {
  const data = JSON.parse(msg.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    data.type === "error" ? reject(new Error(`${data.error}: ${data.message}`)) : resolve(data.result);
    return;
  }
  if (data.type !== "event") return;
  const p = data.params;
  if (data.method === "log.entryAdded") {
    const url = urls.get(p.source?.context) ?? "";
    if (p.text?.startsWith("[candidat-trace] ")) {
      try {
        write({ url, ...JSON.parse(p.text.slice("[candidat-trace] ".length)) });
      } catch {}
    } else if (p.level === "error") {
      write({ url, what: "console error", message: String(p.text).slice(0, 300) });
    } else if (/^Candidat/.test(p.text ?? "")) {
      write({ url, what: "extension log", message: String(p.text).slice(0, 300) });
    }
  } else if (data.method === "browsingContext.load") {
    urls.set(p.context, p.url);
  } else if (data.method === "browsingContext.navigationStarted") {
    urls.set(p.context, p.url);
    write({ url: p.url, what: "navigation" });
  }
};

async function installInOpenTabs() {
  const { contexts } = await send("browsingContext.getTree", {});
  const walk = (list) => list.flatMap((c) => [c, ...walk(c.children ?? [])]);
  for (const c of walk(contexts)) {
    urls.set(c.context, c.url);
    if (!/^https?:/.test(c.url)) continue;
    await send("script.callFunction", { functionDeclaration: recorderFn, target: { context: c.context }, awaitPromise: false })
      .catch((err) => write({ url: c.url, what: "recorder install failed", message: err.message }));
  }
}

// --- eval relay for scripts/bidi.js ---
function plain(v) {
  if (!v) return v;
  if (["string", "number", "boolean"].includes(v.type)) return v.value;
  if (v.type === "null" || v.type === "undefined") return null;
  if (v.type === "array") return v.value.map(plain);
  if (v.type === "object") return Object.fromEntries(v.value.map(([k, val]) => [typeof k === "string" ? k : plain(k), plain(val)]));
  return `<${v.type}>`;
}

// The extension's address inside Firefox (a random id per profile), read from the dev profile.
function extensionBase() {
  const prefs = `${homedir()}/.candidat-firefox-profile/prefs.js`;
  if (!existsSync(prefs)) return null;
  const line = readFileSync(prefs, "utf8").split("\n").find((l) => l.includes("extensions.webextensions.uuids"));
  const raw = /"extensions\.webextensions\.uuids",\s*"(.*)"\);/.exec(line ?? "")?.[1];
  if (!raw) return null;
  const uuid = JSON.parse(JSON.parse(`"${raw}"`))["candidat@local.dev"];
  return uuid ? `moz-extension://${uuid}/` : null;
}

// The development trigger: runs "Remplir" on a tab, like the popup button, without touching the
// tab itself. The relay holds a job; the options page, left open in a tab, asks for jobs and sends
// the message the popup sends, naming the target tab (an extension page may; see
// src/shared/sender.js). Needs the access granted in the options ("Pilotage de développement").
// Fills only: never a click. No BiDi access to the extension is needed (Firefox refuses it).
let job = null; // { id, tabUrl, done, result }
let lastPoll = 0;
let nextJob = 1;

// A page to test, opened in a tab (http or https only) and left alone: nothing is clicked in it. `settleMs`: time for a single-page app to draw its form.
const opened = new Set();
async function openTestPage(url, settleMs = 5000) {
  if (!/^https?:\/\//.test(url)) throw new Error("Adresse http(s) attendue.");
  // In the foreground: a hidden tab runs its timers once a second, which makes a fill crawl.
  const { context } = await send("browsingContext.create", { type: "tab", background: false });
  opened.add(context);
  await send("browsingContext.navigate", { context, url, wait: "interactive" }).catch(() => {});
  await new Promise((resolve) => setTimeout(resolve, settleMs));
  // The address the page ended up on (redirects, a hash): the exact one, to target this tab.
  const { contexts } = await send("browsingContext.getTree", { root: context });
  return { context, url: contexts[0]?.url ?? url };
}

async function closeTestPage(context) {
  opened.delete(context);
  await send("browsingContext.close", { context }).catch(() => {});
}

// Hands the project's profile.json to the extension (npm run dev:profile): the options page stores it
// like an import would. The profile goes from the disk to the extension on the loopback only.
async function devProfile() {
  if (Date.now() - lastPoll > 4000) throw new Error("La page d'options ne répond pas (elle s'ouvre toute seule après un rechargement ; patiente quelques secondes).");
  if (job && !job.finished) throw new Error("Une demande est déjà en cours.");
  const profile = JSON.parse(readFileSync(new URL("../profile.json", import.meta.url), "utf8"));
  const mine = { id: nextJob++, kind: "profile", profile, finished: false, taken: false, waiter: null };
  job = mine;
  const outcome = await new Promise((resolve) => {
    mine.waiter = resolve;
    setTimeout(() => resolve({ ok: false, error: "délai dépassé" }), 30_000);
  });
  mine.finished = true;
  return outcome;
}

async function devFill(urlFilter, contexts) {
  const tabs = contexts.filter((c) => /^https?:/.test(c.url));
  // An exact address wins over a part of one ("greenhouse" also matches the vendor's own site).
  const tab = tabs.find((c) => c.url === urlFilter) ?? (urlFilter ? tabs.find((c) => c.url.includes(urlFilter)) : tabs[tabs.length - 1]);
  if (!tab) throw new Error("Aucun onglet correspondant.");
  if (Date.now() - lastPoll > 4000) {
    throw new Error("La page d'options ne répond pas : ouvre-la dans un onglet (popup > Ouvrir les options), clique Autoriser dans « Pilotage de développement », et laisse-la ouverte.");
  }
  if (job && !job.finished) throw new Error("Un remplissage est déjà en cours.");
  const mine = { id: nextJob++, tabUrl: tab.url, finished: false, result: null, waiter: null };
  job = mine;
  const outcome = await new Promise((resolve) => {
    mine.waiter = resolve;
    setTimeout(() => resolve({ ok: false, error: "délai dépassé" }), 240_000);
  });
  mine.finished = true;
  return outcome;
}

createServer(async (req, res) => {
  if (process.env.RELAY_DEBUG) console.log(req.method, req.url, JSON.stringify({ origin: req.headers.origin, host: req.headers.host, site: req.headers["sec-fetch-site"], mode: req.headers["sec-fetch-mode"] }));
  // Only local scripts may use the relay. A web page can send a request to 127.0.0.1 too: its
  // requests carry an Origin (fetch) or Sec-Fetch-Site "cross-site" (images, forms), and a
  // rebinding attack carries another Host. All refused. The one exception is the extension's own
  // options page asking for jobs and returning their result: on these two paths only, Firefox
  // marks its requests "same-origin" (with no Origin on a GET); a local script sends neither.
  const base = extensionBase();
  const site = req.headers["sec-fetch-site"];
  const originOk = !req.headers.origin || (Boolean(base) && req.headers.origin === base.slice(0, -1));
  const fromOptionsPage = ["/job", "/result"].includes(req.url) && originOk && (site === undefined || site === "same-origin");
  if ((req.headers.origin && !fromOptionsPage) || (site && site !== "same-origin" && !fromOptionsPage) || req.headers.host !== `127.0.0.1:${HTTP_PORT}`) {
    res.statusCode = 403;
    return res.end(JSON.stringify({ error: "Refusé." }));
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  if (fromOptionsPage) {
    lastPoll = Date.now();
    if (req.url === "/job") return res.end(JSON.stringify(job && !job.finished && !job.taken ? ((job.taken = true), { id: job.id, kind: job.kind, tabUrl: job.tabUrl, profile: job.profile }) : {}));
    const { id, result, diag } = JSON.parse(body || "{}");
    // A line of diagnostic from the extension (what the background did at its start).
    if (diag) console.log(`[extension] ${diag}`);
    if (job && job.id === id) job.waiter?.(result ?? { ok: false, error: "pas de résultat" });
    return res.end("{}");
  }
  try {
    const { command, expression, url, sandbox } = JSON.parse(body || "{}");
    const { contexts } = await send("browsingContext.getTree", {});
    if (command === "tabs") return res.end(JSON.stringify(contexts.map((c) => `${c.context}  ${c.url}`)));
    if (command === "open") {
      const page = await openTestPage(url);
      return res.end(JSON.stringify({ result: page }));
    }
    if (command === "close") {
      for (const context of [...opened]) await closeTestPage(context);
      return res.end(JSON.stringify({ result: { closed: true } }));
    }
    if (command === "fill") return res.end(JSON.stringify({ result: await devFill(url, contexts) }));
    if (command === "profile") return res.end(JSON.stringify({ result: await devProfile() }));
    const tabs = contexts.filter((c) => /^https?:/.test(c.url));
    const tab = url ? tabs.find((c) => c.url.includes(url)) : tabs[tabs.length - 1];
    if (!tab) throw new Error("Aucun onglet correspondant.");
    // `sandbox`: an isolated realm seeing the page through Xray wrappers, like a content script.
    const target = { context: tab.context, ...(sandbox ? { sandbox } : {}) };
    const r = await send("script.evaluate", { expression, target, awaitPromise: true, resultOwnership: "none" });
    res.end(JSON.stringify(r.type === "exception" ? { exception: r.exceptionDetails.text } : { result: plain(r.result) }));
  } catch (err) {
    res.statusCode = 500;
    res.end(JSON.stringify({ error: err.message }));
  }
}).listen(HTTP_PORT, "127.0.0.1");

ws.onopen = async () => {
  try {
    await send("session.new", { capabilities: {} });
    await send("session.subscribe", { events: ["log.entryAdded", "browsingContext.load", "browsingContext.navigationStarted"] });
    await send("script.addPreloadScript", { functionDeclaration: recorderFn });
    await installInOpenTabs();
    write({ what: "watch started" });
    console.log(`Enregistrement en cours dans ${logFile.pathname}`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
};
ws.onclose = () => {
  write({ what: "watch stopped (Firefox closed?)" });
  console.log("Connexion à Firefox fermée.");
  process.exit(0);
};
ws.onerror = () => {
  console.error(`Impossible de joindre Firefox sur le port ${PORT}. Lance-le avec npm run dev:debug.`);
  process.exit(1);
};
const stop = async () => {
  await send("session.end").catch(() => {});
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
