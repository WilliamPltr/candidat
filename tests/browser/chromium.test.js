// Real browser + real extension. Only local synthetic portals and fictitious identities.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchSession } from "../../scripts/chromium/session.js";
import { login, navigateStep } from "../../scripts/chromium/navigation.js";
import { profile } from "../helpers.js";
import { campaignProfile, campaignDocuments } from "../campaign-profile.js";

test("Chromium: extension fill, login, steps and stopping before submission", { timeout: 90000 }, async (t) => {
  const simple = await readFile(new URL("../pages/simple-form.html", import.meta.url), "utf8");
  const campaignPage = await readFile(new URL("../pages/campaign-widgets.html", import.meta.url), "utf8");
  let submissions = 0;
  let logins = 0;
  const server = createServer((req, res) => {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    if (req.url === "/simple") return res.end(simple.replace('<form id="application">', '<form id="application" action="/submit" method="post">')
      .replace('<input type="file"', '<label for="cv">Resume / CV</label><input type="file"'));
    if (req.url === "/signin") return res.end('<h1>Sign in</h1><form method="post" action="/login"><label>Email<input name="username" type="email" autocomplete="username" required></label><label>Password<input name="password" type="password" required></label><button>Sign in</button></form>');
    if (req.url === "/campaign") return res.end(campaignPage);
    if (req.url?.startsWith("/regional")) return res.end(`<h1>${req.url.startsWith('/regional-mixed') ? 'Internship - London and New York' : req.url.startsWith('/regional-london') ? 'Internship - London' : 'Additional information'}</h1><label for="auth">Are you legally authorized to work in the country for which you are applying?</label><select id="auth"><option value="">Select</option><option>Yes</option><option>No</option></select>`);
    if (req.url === "/signin-text") return res.end('<h1>Sign in</h1><form method="post" action="/login"><label>Email<input name="username" type="text" required></label><label>Password<input name="password" type="password" required></label><input type="text" name="website" style="display:none"><button>Sign in</button></form>');
    if (req.url === "/framed") return res.end('<label for="parent-name">First name</label><input id="parent-name"><iframe src="/step1"></iframe>');
    if (req.url === "/review-short") return res.end('<h1>Review</h1><form action="/submit" method="post"><button>Continue</button></form>');
    if (req.url === "/login") {
      let body = "";
      req.on("data", chunk => { body += chunk; });
      req.on("end", () => {
        const credentials = new URLSearchParams(body);
        if (credentials.get("username") !== "alex@example.com" || credentials.get("password") !== "test-only-password") {
          res.writeHead(401); return res.end("Invalid test credentials");
        }
        logins++;
        res.writeHead(303, { Location: "/step1", "Set-Cookie": "test-session=active; HttpOnly; SameSite=Lax; Path=/; Max-Age=3600" });
        res.end();
      });
      return;
    }
    if (req.url === "/step1") return res.end('<h1>Personal details</h1><form action="/step2"><label for="first">First name</label><input id="first" required><button>Save and continue</button></form>');
    if (req.url?.startsWith("/step2")) return res.end('<h1>Review your application</h1><form action="/submit" method="post"><button>Continue</button></form>');
    if (req.url === "/final") return res.end('<h1>Application</h1><form action="/submit" method="post"><button>Submit application</button></form>');
    if (req.url === "/submit") { submissions++; return res.end("Unexpected submission"); }
    res.writeHead(404); res.end("Not found");
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const userDataDir = await mkdtemp(join(tmpdir(), "candidat-chromium-test-"));
  let session;
  try {
    session = await launchSession({ userDataDir, profile });
    const page = await session.context.newPage();

    await t.test("the actual extension fills the form and uploads a file without submitting", async () => {
      await session.options.evaluate(() => browser.storage.local.set({ documents: { cv: {
        name: "CV_Test.pdf", type: "application/pdf", data: btoa("%PDF-1.4 test"),
      } } }));
      await page.goto(`${origin}/simple`);
      const report = await session.fill(page);
      assert.ok(report.filled >= 10);
      assert.equal(await page.locator("#fn").inputValue(), "Alex");
      assert.equal(await page.locator("#city").inputValue(), "Paris");
      assert.equal(await page.locator("#shadow-host").locator("#gh").inputValue(), profile.links.github);
      assert.equal(await page.locator("#cv").evaluate(el => el.files[0]?.name), "CV_Test.pdf");
      assert.equal(submissions, 0);
      const inspected = await session.inspect(page);
      assert.ok(inspected.some(f => f.label.includes("Badge number") && f.status === "unknown"));
      assert.ok(!JSON.stringify(inspected).includes(profile.identity.email));
      const snapshot = await session.snapshot(page);
      assert.ok(snapshot.html.includes("candidat-fill-report"));
      assert.ok(!snapshot.html.includes('value="Alex"'));
    });

    await t.test("login and next work; ambiguous final Continue and explicit submission are refused", async () => {
      await page.goto(`${origin}/signin`);
      await login(page, { [origin]: { username: "alex@example.com", password: "test-only-password" } });
      await page.waitForURL(`${origin}/step1`);
      assert.equal(logins, 1);
      await session.fill(page);
      await navigateStep(page, "next");
      await page.waitForURL(/\/step2/);
      await assert.rejects(navigateStep(page, "next"), /relecture finale/);
      assert.equal(submissions, 0);
      await page.goto(`${origin}/final`);
      await assert.rejects(navigateStep(page, "next"), /0 boutons/);
      await page.goto(`${origin}/review-short`);
      await assert.rejects(navigateStep(page, "next"), /relecture finale/);
      await page.goto(`${origin}/signin`);
      await assert.rejects(login(page, { "https://another.example": { username: "x", password: "y" } }), /Identifiants absents/);
      assert.equal(logins, 1, "credentials are scoped to the exact origin");
      assert.equal(submissions, 0);
    });

    await t.test("an older plain-text login and an explicitly selected iframe work without filling the parent", async () => {
      await page.goto(`${origin}/signin-text`);
      await login(page, { [origin]: { username: "alex@example.com", password: "test-only-password" } });
      await page.waitForURL(`${origin}/step1`);
      assert.equal(logins, 2);
      await page.goto(`${origin}/framed`);
      await page.frameLocator('iframe').locator('#first').waitFor();
      const frames = await session.frames(page);
      const child = frames.find(f => f.url === `${origin}/step1`);
      assert.ok(child && child.frameId > 0);
      const report = await session.fill(page, { frameId: child.frameId });
      assert.equal(report.filled, 1);
      assert.equal(await page.frameLocator('iframe').locator('#first').inputValue(), 'Alex');
      assert.equal(await page.locator('#parent-name').inputValue(), '');
      const fields = await session.inspect(page, { frameId: child.frameId });
      assert.equal(fields.length, 1);
      assert.equal(fields[0].hasValue, true);
      assert.ok((await session.snapshot(page, { frameId: child.frameId })).html.includes('candidat-fill-report'));
      assert.equal(submissions, 0);
    });

    await t.test("a new job location overrides remembered automatic location; explicit manual choice still wins", async () => {
      await session.options.evaluate(() => browser.storage.local.set({ profile: { answers: { workAuthorizationUK: false, workAuthorizationUS: true } }, jobRegionByHost: { '127.0.0.1': { region: 'US', manual: false } } }));
      await page.goto(`${origin}/regional-london`);
      let report = await session.fill(page);
      assert.equal(report.jobRegion, 'UK');
      assert.equal(await page.locator('#auth').inputValue(), 'No');
      await session.options.evaluate(() => browser.storage.local.set({ jobRegionByHost: { '127.0.0.1': { region: 'US', manual: true } } }));
      await page.goto(`${origin}/regional-london?manual=1`);
      report = await session.fill(page);
      assert.equal(report.jobRegion, 'US');
      assert.equal(await page.locator('#auth').inputValue(), 'Yes');
      await session.options.evaluate(() => browser.storage.local.set({ jobRegionByHost: { '127.0.0.1': { region: 'US', manual: false } } }));
      await page.goto(`${origin}/regional-empty`);
      report = await session.fill(page);
      assert.equal(report.jobRegion, 'US');
      assert.equal(await page.locator('#auth').inputValue(), 'Yes');
      await page.goto(`${origin}/regional-mixed`);
      report = await session.fill(page);
      assert.equal(report.jobRegion, null);
      assert.equal(report.jobRegionAmbiguous, true);
      assert.equal(await page.locator('#auth').inputValue(), '');
    });

    await t.test("campaign widgets use the same engine and synthetic profile as the real Firefox smoke run", async () => {
      await session.options.evaluate(({ profile, documents }) => browser.storage.local.set({ profile, documents }), { profile: campaignProfile, documents: campaignDocuments });
      await page.goto(`${origin}/campaign`);
      const report = await session.fill(page);
      assert.equal(report.filled, 22);
      assert.equal(await page.locator("#study-country-required").inputValue(), "France");
      assert.equal(report.unknown, 0);
      assert.equal(report.review, 2);
      assert.equal(report.blocksAdded, 2);
      assert.equal(await page.locator("#named-english").inputValue(), "C1 - Operational");
      assert.equal(await page.locator('input[name=intern-commitment]:checked').inputValue(), 'Yes');
      assert.equal(await page.locator('input[name=full-time]:checked').inputValue(), 'Yes');
      assert.equal(await page.locator('#availability-range').inputValue(), '2027-01-04 to 2027-06-30');
      assert.equal(await page.locator('#visa-status').inputValue(), 'Require relevant work visa');
      assert.equal(await page.locator("#subject").inputValue(), "");
      assert.equal(await page.locator("test-resume input").evaluate(e=>e.files[0]?.name), "CV_TEST.pdf");
      assert.equal(await page.locator("test-parser input").evaluate(e=>e.files.length), 0);
      assert.deepEqual(await page.locator('#language-blocks select[id^=language]').evaluateAll(es=>es.map(e=>e.value)), ['French','English','Spanish']);
      assert.deepEqual(await page.locator('#language-blocks select[id^=level]').evaluateAll(es=>es.map(e=>e.value)), ['Native','Fluent','Intermediate']);
      assert.equal(await page.locator('#year-display').textContent(), '2023');
      assert.equal(await page.locator('#degree-status').inputValue(), 'Expected');
      assert.equal(await page.locator('#degree-month').inputValue(), 'June');
      assert.equal(await page.locator('#degree-year').inputValue(), '2027');
      assert.equal(await page.locator('#binary button').first().getAttribute('aria-pressed'), 'true');
      assert.equal(await page.locator('#cv').evaluate(e=>e.files[0]?.name), 'CV_TEST.pdf');
      assert.equal(await page.locator('#receipt-cv').evaluate(e=>e.files.length), 0);
      assert.equal(await page.evaluate(()=>window.receiptUploads), 1);
      assert.equal(await page.locator('#masked-phone').inputValue(), '+33 639980037');
      assert.equal(await page.evaluate(()=>window.phoneChanges), 1);
      await session.fill(page);
      assert.equal(await page.evaluate(()=>window.receiptUploads), 1, 'a processed upload is not sent again');
      assert.equal(await page.evaluate(()=>window.phoneChanges), 1, 'an international phone mask does not cause repeated writes');
      assert.equal(await page.evaluate(()=>window.testSubmissions), 0);
      assert.equal(submissions, 0);
    });

    await session.close();
    session = await launchSession({ userDataDir });
    assert.ok((await session.context.cookies(origin)).some(c => c.name === "test-session"), "login persists in the dedicated browser profile");
  } finally {
    await session?.close();
    await new Promise(resolve => server.close(resolve));
    await rm(userDataDir, { recursive: true, force: true });
  }
});
