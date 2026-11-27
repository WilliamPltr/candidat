import { chromium } from "playwright";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { mkdir } from "node:fs/promises";
import { buildChromium } from "../build-chromium.js";
import { normalizeProfile } from "../../src/shared/profile-schema.js";

// Use the actual extension, including its background message routing, in an isolated test profile.
export async function launchSession({ userDataDir = resolve(homedir(), ".candidat-chromium-profile"), headless = true, profile } = {}) {
  // Immutable packages avoid stale worker/module caches and never replace files a live
  // browser is reading. Identical source builds reuse the same extension storage identity.
  const extension = await buildChromium({ immutable: true });
  await mkdir(userDataDir, { recursive: true, mode: 0o700 });
  const context = await chromium.launchPersistentContext(userDataDir, {
    channel: "chromium", headless,
    args: [`--disable-extensions-except=${extension}`, `--load-extension=${extension}`],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent("serviceworker", { timeout: 15000 });
    const workerUrl = new URL(worker.url());
    const base = `${workerUrl.protocol}//${workerUrl.host}/`;
    const options = await context.newPage();
    await options.goto(`${base}src/options/options.html`);
    await options.waitForFunction(() => typeof browser !== "undefined");
    if (profile) await options.evaluate(async (profile) => browser.storage.local.set({ profile }), normalizeProfile(profile));

    const tabId = (page) => options.evaluate(async (url) => {
      const tabs = (await browser.tabs.query({})).filter(t => t.url === url);
      if (tabs.length !== 1) throw new Error("La page cible doit être ouverte dans un seul onglet.");
      return tabs[0].id;
    }, page.url());

    return {
      context, options, base,
      async waitForForm(page, timeout = 15000) {
        await page.locator('input:not([type="hidden"]):visible, textarea:visible, select:visible, [role="combobox"]:visible, [role="listbox"]:visible').first().waitFor({ timeout });
      },
      async frames(page) {
        const id = await tabId(page);
        return options.evaluate(async tabId => {
          const results = await browser.scripting.executeScript({ target: { tabId, allFrames: true }, func: () => ({ url: location.href, title: document.title }) });
          return results.map(r => ({ frameId: r.frameId, ...r.result }));
        }, id);
      },
      async fill(page, { frameId = null } = {}) {
        const id = await tabId(page);
        await page.bringToFront();
        const result = await options.evaluate(({ tabId, frameId }) => browser.runtime.sendMessage({ type: "FILL_PAGE", tabId, frameId }), { tabId: id, frameId });
        if (!result?.ok) throw new Error(`Échec du remplissage : ${result?.error ?? "aucun résultat"}`);
        return result.report;
      },
      async inspect(page, { frameId = null } = {}) {
        const id = await tabId(page);
        return options.evaluate(async ({ id, base, frameId }) => {
          const { profile = {}, documents = null } = await browser.storage.local.get(["profile", "documents"]);
          const [result] = await browser.scripting.executeScript({ target: { tabId: id, ...(frameId === null ? {} : { frameIds: [frameId] }) },
            func: async (base, profile, documents) => {
              const { extractFields } = await import(`${base}src/content/extract.js`);
              const { planFill } = await import(`${base}src/content/match.js`);
              const { detectJobRegion } = await import(`${base}src/content/job-context.js`);
              const fields = extractFields(document);
              const title = [document.title, ...[...document.querySelectorAll("h1,h2")].map(h => h.textContent)].join(" ");
              const plan = planFill(fields, profile, { jobRegion: detectJobRegion(document, fields), title, documents });
              return plan.map(e => ({ label: e.field.label, kind: e.field.kind, required: e.field.required,
                hasValue: Boolean(e.field.currentValue), status: e.status, profileKey: e.profileKey, note: e.note }));
            }, args: [base, profile, documents],
          });
          return result.result;
        }, { id, base, frameId });
      },
      async snapshot(page, { frameId = null } = {}) {
        const id = await tabId(page);
        return options.evaluate(async ({ id, base, frameId }) => {
          const [result] = await browser.scripting.executeScript({ target: { tabId: id, ...(frameId === null ? {} : { frameIds: [frameId] }) },
            func: async base => (await import(`${base}src/content/index.js`)).capturePage(), args: [base] });
          return result.result;
        }, { id, base, frameId });
      },
      close: () => context.close(),
    };
  } catch (err) {
    await context.close();
    throw err;
  }
}
