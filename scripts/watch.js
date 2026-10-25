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
// tab itself. The options page, left open in a tab, is an extension page: it sends the message the
// popup sends, naming the target tab (an extension page may; see src/shared/sender.js). Firefox
// does not let BiDi navigate to an extension page, but code can run in one already open. Needs
// the access granted in the options ("Pilotage de développement"). Fills only: never a click.
async function devFill(urlFilter, contexts) {
  const tabs = contexts.filter((c) => /^https?:/.test(c.url));
  const tab = urlFilter ? tabs.find((c) => c.url.includes(urlFilter)) : tabs[tabs.length - 1];
  if (!tab) throw new Error("Aucun onglet correspondant.");
  const base = extensionBase();
  const page = contexts.find((c) => base && c.url.startsWith(`${base}src/options/`));
  if (!page) throw new Error("Ouvre la page d'options de l'extension dans un onglet (popup > Ouvrir les options) et laisse-la ouverte.");
  const expression = `(async () => {
    if (!(await browser.permissions.contains({ origins: ["<all_urls>"] }))) return { ok: false, error: "permission" };
    const target = (await browser.tabs.query({})).find((t) => t.url === ${JSON.stringify(tab.url)});
    if (!target) return { ok: false, error: "tab" };
    const response = await browser.runtime.sendMessage({ type: "FILL_PAGE", tabId: target.id });
    return { ...response, url: target.url };
  })()`;
  const r = await send("script.evaluate", { expression, target: { context: page.context }, awaitPromise: true, resultOwnership: "none" });
  if (r.type === "exception") throw new Error(r.exceptionDetails.text);
  return plain(r.result);
}

createServer(async (req, res) => {
  // Only local scripts may use the relay. A web page can send a request to 127.0.0.1 too: those
  // carry an Origin, and a rebinding attack carries another Host. Both are refused.
  if (req.headers.origin || req.headers.host !== `127.0.0.1:${HTTP_PORT}`) {
    res.statusCode = 403;
    return res.end(JSON.stringify({ error: "Refusé." }));
  }
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    const { command, expression, url, sandbox } = JSON.parse(body || "{}");
    const { contexts } = await send("browsingContext.getTree", {});
    if (command === "tabs") return res.end(JSON.stringify(contexts.map((c) => `${c.context}  ${c.url}`)));
    if (command === "fill") return res.end(JSON.stringify({ result: await devFill(url, contexts) }));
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
