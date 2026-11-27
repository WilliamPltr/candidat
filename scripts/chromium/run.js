// One observable test run. Larger portal workflows can reuse launchSession/navigateStep directly.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { launchSession } from "./session.js";
import { login, navigateStep } from "./navigation.js";
import { projectRoot } from "../build-chromium.js";

const args = process.argv.slice(2);
const value = flag => args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined;
if (!value("--url")) {
  console.error("Usage : npm run dev:chromium -- --url <adresse> [--headed] [--fill] [--next|--back|--login --credentials <fichier>] [--profile <fichier>] [--snapshot]");
  process.exit(1);
}
const actions = ["next", "back", "login"].filter(a => args.includes(`--${a}`));
if (actions.length > 1) throw new Error("Une seule action de navigation par passage.");
const url = new URL(value("--url"));
if (!["https:", "http:"].includes(url.protocol)) throw new Error("Une adresse HTTP(S) est requise.");
const profile = JSON.parse(await readFile(resolve(value("--profile") ?? resolve(projectRoot, "context/profile.example.json")), "utf8"));
let session;
try {
  session = await launchSession({ headless: !args.includes("--headed"), profile });
  const page = await session.context.newPage();
  await page.goto(url.href, { waitUntil: "domcontentloaded" });
  // Wait for a rendered form, not networkidle: many portals poll indefinitely.
  await session.waitForForm(page);
  if (actions[0] === "login") {
    if (!value("--credentials")) throw new Error("Un fichier local --credentials est requis pour la connexion.");
    await login(page, JSON.parse(await readFile(resolve(value("--credentials")), "utf8")));
  }
  const report = args.includes("--fill") ? await session.fill(page) : null;
  if (actions[0] && actions[0] !== "login") await navigateStep(page, actions[0]);
  const fields = await session.inspect(page);
  console.log(JSON.stringify({ host: new URL(page.url()).host, report, fields }, null, 2));
  if (args.includes("--snapshot")) {
    const { html } = await session.snapshot(page);
    const dir = resolve(projectRoot, "fixtures");
    await mkdir(dir, { recursive: true });
    const file = resolve(dir, `chromium-${new URL(page.url()).hostname}-${Date.now()}.html`);
    await writeFile(file, html, { mode: 0o600 });
    console.log(`Capture locale : ${file}`);
  }
} finally {
  await session?.close();
}
