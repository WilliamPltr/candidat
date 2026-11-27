// A separate development package; the source manifest remains the Firefox target.
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

export const projectRoot = fileURLToPath(new URL("../", import.meta.url));
export const chromiumDir = resolve(projectRoot, "dist/chromium");

export async function buildChromium({ immutable = false } = {}) {
  await mkdir(resolve(projectRoot, "dist"), { recursive: true });
  const output = await mkdtemp(resolve(projectRoot, "dist/.chromium-build-"));
  for (const dir of ["src", "assets"]) await cp(resolve(projectRoot, dir), resolve(output, dir), { recursive: true });
  await mkdir(resolve(output, "vendor"));
  await cp(resolve(projectRoot, "node_modules/webextension-polyfill/dist/browser-polyfill.js"), resolve(output, "vendor/browser-polyfill.js"));
  await cp(resolve(projectRoot, "node_modules/webextension-polyfill/LICENSE"), resolve(output, "vendor/LICENSE"));
  const manifest = JSON.parse(await readFile(resolve(projectRoot, "manifest.json"), "utf8"));
  delete manifest.browser_specific_settings;
  manifest.name += " — tests Chromium";
  manifest.background = { service_worker: "src/background/chromium.js", type: "module" };
  // Test-only package: allow the runner to target a tab without a popup's activeTab gesture.
  manifest.host_permissions = ["http://*/*", "https://*/*"];
  await writeFile(resolve(output, "manifest.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(resolve(output, "src/background/chromium.js"), 'import "../../vendor/browser-polyfill.js";\nimport "./index.js";\n');
  for (const name of ["popup", "options"]) {
    const html = resolve(output, `src/${name}/${name}.html`);
    await writeFile(html, (await readFile(html, "utf8")).replace('<script type="module"', '<script src="../../vendor/browser-polyfill.js"></script>\n  <script type="module"'));
  }
  let destination = chromiumDir;
  if (immutable) {
    const hash = createHash("sha256");
    const visit = async (dir, prefix = "") => {
      const entries = await readdir(dir, { withFileTypes: true });
      for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
        const path = resolve(dir, entry.name), name = `${prefix}${entry.name}`;
        if (entry.isDirectory()) await visit(path, `${name}/`);
        else { hash.update(name); hash.update(await readFile(path)); }
      }
    };
    await visit(output);
    destination = resolve(projectRoot, "dist/chromium-sessions", hash.digest("hex").slice(0, 16));
    await mkdir(resolve(projectRoot, "dist/chromium-sessions"), { recursive: true });
  } else await rm(destination, { recursive: true, force: true });
  try { await rename(output, destination); }
  catch (err) {
    await rm(output, { recursive: true, force: true });
    if (!immutable || !["EEXIST", "ENOTEMPTY"].includes(err.code)) throw err;
  }
  return destination;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(await buildChromium());
}
