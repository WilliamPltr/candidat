import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage, profile } from "./helpers.js";

test("fillPage fills matched fields, replaces values that differ from the profile, never submits, and clears marks", async () => {
  const win = loadPage("simple-form.html");
  let submitted = false;
  win.document.getElementById("application").addEventListener("submit", () => { submitted = true; });
  let clicks = 0;
  win.document.getElementById("submit-btn").addEventListener("click", () => { clicks++; });

  const { fillPage, clearMarks, guardDone } = await import("../src/content/index.js");
  const report = await fillPage({ profile });
  await guardDone();
  await guardDone();
  const $ = (id) => win.document.getElementById(id);

  assert.equal($("fn").value, "Alex");
  assert.equal($("ln").value, "Martin");
  assert.equal($("li").value, "https://linkedin.com/in/alex");
  assert.equal($("country").value, "fr");
  assert.equal($("nat").value, "fr");
  assert.equal(win.document.querySelector('input[name="euauth"][value="y"]').checked, true);
  assert.equal($("city").value, "Paris", "a page value that differs from the profile is replaced");
  assert.equal($("desk").value, "");
  assert.equal(submitted, false);
  assert.equal(clicks, 0);

  assert.equal(report.replaced, 1); // city: Lyon -> Paris
  assert.ok(report.filled >= 10);
  assert.equal(report.unknown, 1, "only the required badge number is left to complete");
  assert.ok(report.ignored >= 2, "optional unknown fields are ignored");
  assert.equal($("desk").style.outline, "", "optional unknown field is not marked");
  assert.equal($("badge").style.outline.includes("dashed"), true, "required unknown field stands out");
  const tags = win.document.getElementById("candidat-marks-host").shadowRoot.textContent;
  assert.ok(tags.includes("À compléter"));
  const langs = [...win.document.querySelectorAll('input[name="langs"]')].map((b) => b.checked);
  assert.deepEqual(langs, [true, true, false], "profile languages ticked");
  assert.equal($("consent").checked, false, "consent box left alone without acceptConsents");
  assert.equal($("fn").style.outline.includes("2px solid"), true);

  clearMarks();
  assert.equal($("desk").style.outline, "");
  assert.equal($("fn").style.outline, "");
});

test("consents are accepted when the profile says so", async () => {
  const win = loadPage("simple-form.html");
  const { fillPage, guardDone } = await import("../src/content/index.js");
  await fillPage({ profile: { ...profile, answers: { ...profile.answers, acceptConsents: true } } });
  assert.equal(win.document.getElementById("consent").checked, true);
  assert.equal(win.document.querySelector('input[name="langs"][value="de"]').checked, false, "other boxes untouched");
});

test("a verification error is counted and marked for review, never as filled", async (t) => {
  const { loadHtml } = await import("./helpers.js");
  const win = loadHtml('<label for="n">First name</label><input id="n" required>');
  const { textDriver } = await import("../src/content/drivers/text.js");
  const { fillPage, guardDone } = await import("../src/content/index.js");
  t.mock.method(textDriver, "verify", async () => { throw new Error("verification unavailable"); });
  t.mock.method(console, "warn", () => {});

  const report = await fillPage({ profile });
  await guardDone();
  assert.equal(win.document.getElementById("n").value, "Alex");
  assert.equal(report.total, 1);
  assert.equal(report.filled, 0);
  assert.equal(report.review, 1);
  assert.equal(report.unknown, 0);
  assert.ok(win.document.getElementById("candidat-marks-host").shadowRoot.textContent.includes("À vérifier"));
});

test("the stored CV is put into the file input", async () => {
  const win = loadPage("simple-form.html");
  // jsdom has no DataTransfer: a minimal one, and a writable files property.
  win.DataTransfer = class { constructor() { const list = []; this.items = { add: (f) => list.push(f) }; this.files = list; } };
  const input = win.document.getElementById("cv");
  let files = [];
  Object.defineProperty(input, "files", { get: () => files, set: (v) => { files = v; } });
  const { fillFile } = await import("../src/content/fill.js");
  const doc = { name: "CV_Test.pdf", type: "application/pdf", data: Buffer.from("%PDF-1.4 test").toString("base64") };
  assert.equal(fillFile(input, doc), true);
  assert.equal(input.files[0].name, "CV_Test.pdf");
  assert.equal(await input.files[0].text(), "%PDF-1.4 test");
});

test("leaving a field while the page has no focus still sends focusout (Workday saves on blur)", async () => {
  const { loadHtml } = await import("./helpers.js");
  const win = loadHtml('<label for="n">Family Name</label><input id="n">');
  const { typeText } = await import("../src/content/fill.js");
  const input = win.document.getElementById("n");
  let saved = null;
  input.addEventListener("focusout", () => { saved = input.value; });
  win.document.hasFocus = () => false; // the extension's popup has the focus
  await typeText(input, "Martin");
  assert.equal(saved, "Martin");
});

test("a box the page redraws unticked after the fill is ticked again by the watch", async () => {
  const { loadHtml } = await import("./helpers.js");
  const win = loadHtml(`<fieldset><legend>Select the business groups you are most interested in applying to</legend>
    <div id="rows"><input type="checkbox" id="g1"><label for="g1">Credit</label><input type="checkbox" id="g2"><label for="g2">Finance</label></div></fieldset>`);
  const { fillPage, guardDone } = await import("../src/content/index.js");
  win.document.title = "Global Fund Finance Summer Analyst";
  await fillPage({ profile: {} });
  assert.equal(win.document.getElementById("g2").checked, true);
  // The page redraws its list from a state that missed the tick.
  win.document.getElementById("rows").innerHTML = '<input type="checkbox" id="g1"><label for="g1">Credit</label><input type="checkbox" id="g2"><label for="g2">Finance</label>';
  await guardDone();
  assert.equal(win.document.getElementById("g2").checked, true, "ticked again on the redrawn box");
  assert.equal(win.document.getElementById("g1").checked, false);
});
