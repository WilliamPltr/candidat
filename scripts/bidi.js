// Minimal WebDriver BiDi client to inspect the dev Firefox started with `npm run dev:debug`.
// Usage:
//   node scripts/bidi.js tabs
//   node scripts/bidi.js eval <expression | file.js> [--url <substring of the tab url>]
// Evaluates in the page itself (page scripts, jQuery...), awaits promises, prints the JSON result.
// Read-only by intent: used to observe a page, never to submit anything.
import { existsSync, readFileSync } from "node:fs";

const PORT = process.env.BIDI_PORT ?? 9222;
const [command, arg, ...rest] = process.argv.slice(2);
const urlFilter = rest[rest.indexOf("--url") + 1] && rest.includes("--url") ? rest[rest.indexOf("--url") + 1] : null;
const sandbox = rest.includes("--sandbox") ? rest[rest.indexOf("--sandbox") + 1] : null;

// While scripts/watch.js runs it owns the only BiDi session: go through its relay instead.
try {
  const expression = command === "eval" ? (existsSync(arg) ? readFileSync(arg, "utf8") : arg) : undefined;
  const res = await fetch("http://127.0.0.1:9333", { method: "POST", body: JSON.stringify({ command, expression, url: urlFilter, sandbox }) });
  const data = await res.json();
  if (data.error) console.error(data.error);
  else if (data.exception) console.log("EXCEPTION:", data.exception);
  else console.log(JSON.stringify(data.result ?? data, null, 2));
  process.exit(data.error ? 1 : 0);
} catch {
  // No watcher running: talk to Firefox directly.
}

const ws = new WebSocket(`ws://127.0.0.1:${PORT}/session`);
let nextId = 1;
const pending = new Map();
ws.onmessage = (msg) => {
  const data = JSON.parse(msg.data);
  if (data.id && pending.has(data.id)) {
    const { resolve, reject } = pending.get(data.id);
    pending.delete(data.id);
    data.type === "error" ? reject(new Error(`${data.error}: ${data.message}`)) : resolve(data.result);
  }
};
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = nextId++;
  pending.set(id, { resolve, reject });
  ws.send(JSON.stringify({ id, method, params }));
});

// BiDi remote values -> plain JS (enough for strings, numbers, arrays, objects).
function plain(v) {
  if (!v) return v;
  if (["string", "number", "boolean"].includes(v.type)) return v.value;
  if (v.type === "null" || v.type === "undefined") return null;
  if (v.type === "array") return v.value.map(plain);
  if (v.type === "object") return Object.fromEntries(v.value.map(([k, val]) => [typeof k === "string" ? k : plain(k), plain(val)]));
  return `<${v.type}>`;
}

ws.onopen = async () => {
  try {
    await send("session.new", { capabilities: {} });
    const { contexts } = await send("browsingContext.getTree", {});
    const tabs = contexts.filter((c) => !c.url.startsWith("about:") && !c.url.startsWith("moz-extension:"));
    if (command === "tabs") {
      for (const c of contexts) console.log(`${c.context}  ${c.url}`);
    } else if (command === "eval") {
      const tab = urlFilter ? tabs.find((c) => c.url.includes(urlFilter)) : tabs[tabs.length - 1];
      if (!tab) throw new Error("Aucun onglet correspondant.");
      const expression = existsSync(arg) ? readFileSync(arg, "utf8") : arg;
      const result = await send("script.evaluate", {
        expression, target: { context: tab.context, ...(sandbox ? { sandbox } : {}) }, awaitPromise: true, resultOwnership: "none",
      });
      if (result.type === "exception") console.log("EXCEPTION:", result.exceptionDetails.text);
      else console.log(JSON.stringify(plain(result.result), null, 2));
    } else {
      console.log("Commandes : tabs | eval <expression|fichier> [--url <texte>]");
    }
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await send("session.end").catch(() => {});
    ws.close();
  }
};
ws.onerror = () => {
  console.error(`Impossible de joindre Firefox sur le port ${PORT}. Lance-le avec npm run dev:debug.`);
  process.exit(1);
};
