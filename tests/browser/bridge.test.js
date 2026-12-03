// Real browser + real extension: the Candidat panel driven like Claude in Chrome would (trusted
// clicks and file uploads on the page). Local synthetic portal, fictitious identity, no submission.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchSession } from "../../scripts/chromium/session.js";
import { profile } from "../helpers.js";

const FORM = `<!doctype html><title>Analyst Intern - Acme</title>
<main id="app">
  <h1>Analyst Intern, Paris</h1>
  <form id="step1" onsubmit="return false">
    <label for="fn">First name *</label><input id="fn" required>
    <label for="ln">Last name *</label><input id="ln" required>
    <label for="em">Email *</label><input id="em" type="email" required>
    <label for="cv">Resume *</label><input id="cv" type="file" required>
    <label for="why">Why Acme? *</label><textarea id="why" required></textarea>
    <button type="button" id="next" onclick="window.step2()">Next</button>
  </form>
</main>
<script>
  window.submitted = 0;
  window.step2 = () => {
    window.cvName = document.getElementById("cv").files[0]?.name ?? null;
    document.getElementById("app").innerHTML = '<h1>Review your application</h1><p>Alex Martin</p>'
      + '<button type="button" id="continue">Continue</button> <button type="button" onclick="window.submitted++">Submit application</button>';
  };
</script>`;

test("Chromium: the Candidat panel fills, reports, refuses and moves one step, never submits", { timeout: 120000 }, async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "candidat-bridge-"));
  const session = await launchSession({ userDataDir: dir, headless: true, profile });
  t.after(async () => {
    await session.close();
    await rm(dir, { recursive: true, force: true });
  });
  // "Pilotage par Claude" on, with the test site added (the test package already holds every site).
  const sync = await session.options.evaluate(async () => {
    await browser.storage.local.set({ bridge: { enabled: true, extraHosts: ["jobs.example.com"] } });
    return browser.runtime.sendMessage({ type: "BRIDGE_SYNC" });
  });
  assert.equal(sync.registered, true);

  await session.context.route("https://jobs.example.com/**", (route) => route.fulfill({ contentType: "text/html; charset=utf-8", body: FORM }));
  const page = await session.context.newPage();
  await page.goto("https://jobs.example.com/apply");
  const panel = page.locator("#candidat-bridge");
  await panel.waitFor({ timeout: 15000 });
  const report = page.locator("#candidat-rapport");

  // This application's CV, given in the panel's box like Claude's upload tool does.
  await page.locator('input[name="candidat-cv"]').setInputFiles({ name: "Alex_Martin_CV_Acme.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") });
  await page.getByText("Pour cette candidature : Alex_Martin_CV_Acme.pdf").waitFor({ timeout: 5000 });

  await page.getByRole("button", { name: "Remplir", exact: true }).click();
  await page.waitForFunction(() => /REMPLI \(\d+\)/.test(document.getElementById("candidat-rapport")?.textContent), null, { timeout: 30000 });
  let text = await report.textContent();
  assert.match(text, /^ÉTAT : 1 obligatoire restant · étape suivante refusée\nCANDIDAT RAPPORT · action 1 · Remplir · \d\d:\d\d · étape 1/);
  assert.match(text, /CV : Alex_Martin_CV_Acme\.pdf/);
  assert.match(text, /- First name = Alex/);
  assert.match(text, /RESTE \(1\)\n- \[obligatoire\] Why Acme\? \(texte\)/);
  assert.match(text, /ÉTAPE SUIVANTE\n- refusée : 1 champ obligatoire vide \(Why Acme\?\)/);
  assert.equal(await page.inputValue("#fn"), "Alex");
  // The report is plain text at the top of the form (Claude's page-text tool keeps the main content).
  assert.equal(await page.evaluate(() => document.getElementById("candidat-rapport").parentElement.id), "step1");
  assert.match(await page.evaluate(() => document.getElementById("step1").innerText), /CANDIDAT RAPPORT/);
  // A small tab on the right edge, halfway down: the bottom of the window (cookie banners) stays free.
  const box = await page.evaluate(() => {
    const r = document.getElementById("candidat-bridge").shadowRoot.querySelector(".rail").getBoundingClientRect();
    return { right: r.right, bottom: r.bottom, width: r.width, vw: innerWidth, vh: innerHeight };
  });
  assert.equal(Math.round(box.right), box.vw);
  assert.ok(box.width <= 150 && box.bottom < box.vh - 100, JSON.stringify(box));

  // Refused: nothing moved.
  await page.getByRole("button", { name: "Étape suivante vérifiée" }).click();
  await page.waitForFunction(() => /action 2 · Étape suivante vérifiée/.test(document.getElementById("candidat-rapport")?.textContent));
  assert.equal(await page.locator("#step1").count(), 1);

  // Claude answers the open question, then the guarded next step goes through.
  await page.fill("#why", "Test answer for a fictitious application.");
  await page.getByRole("button", { name: "Étape suivante vérifiée" }).click();
  await page.waitForFunction(() => /étape 2/.test(document.getElementById("candidat-bridge").shadowRoot.querySelector("pre").textContent), null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => window.cvName), "Alex_Martin_CV_Acme.pdf");
  assert.match(await page.evaluate(() => document.getElementById("candidat-bridge").shadowRoot.querySelector("pre").textContent), /^ÉTAT : étape suivante ouverte \(clic sur « Next »\)/);

  // Final review page: a "Continue" button is there, but the step is refused and nothing is sent.
  await page.getByRole("button", { name: "Remplir", exact: true }).click();
  await page.waitForFunction(() => /action 4 · Remplir/.test(document.getElementById("candidat-rapport")?.textContent), null, { timeout: 30000 });
  await page.getByRole("button", { name: "Étape suivante vérifiée" }).click();
  await page.waitForFunction(() => /page de relecture finale/.test(document.getElementById("candidat-rapport")?.textContent), null, { timeout: 10000 });
  text = await report.textContent();
  assert.match(text, /action 5 · Étape suivante vérifiée · .* · étape 2/);
  assert.match(text, /^ÉTAT : PRÊT/);
  assert.equal(await page.evaluate(() => window.submitted), 0);

  // A click the page's own script makes on the panel does nothing.
  const before = await report.textContent();
  await page.evaluate(() => [...document.querySelectorAll("#candidat-bridge button")].find((b) => b.textContent === "Remplir").click());
  await page.waitForTimeout(500);
  assert.equal(await report.textContent(), before);
});
