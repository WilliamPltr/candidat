import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage, profile } from "./helpers.js";

test("fillPage fills matched fields, keeps existing values, never submits, and clears marks", async () => {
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
  assert.equal($("city").value, "Lyon", "existing value is kept");
  assert.equal($("desk").value, "");
  assert.equal(submitted, false);
  assert.equal(clicks, 0);

  assert.equal(report.skipped, 1); // city (already filled)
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
