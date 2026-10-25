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

createServer(async (req, res) => {
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    const { command, expression, url, sandbox } = JSON.parse(body || "{}");
    const { contexts } = await send("browsingContext.getTree", {});
    if (command === "tabs") return res.end(JSON.stringify(contexts.map((c) => `${c.context}  ${c.url}`)));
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
