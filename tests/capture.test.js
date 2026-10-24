import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";

test("snapshot keeps the form structure and drops personal or heavy content", async () => {
  const win = loadPage("simple-form.html");
  const $ = (id) => win.document.getElementById(id);
  $("fn").setAttribute("value", "Alex");          // pre-populated value
  $("why").textContent = "private motivation";
  $("fn").style.outline = "2px solid red";
  const { capturePage } = await import("../src/content/capture.js");
  const { html, url } = capturePage();

  assert.equal(url, "https://jobs.example.com/apply", "no query string or hash");
  assert.ok(html.includes('id="country"') && html.includes("France"), "structure and options kept");
  assert.ok(html.includes('type="radio"') && html.includes('value="y"'), "radio values kept");
  assert.ok(html.includes('shadowrootmode="open"') && html.includes('id="gh"'), "shadow DOM inlined");
  assert.ok(!html.includes("<script"), "scripts removed");
  assert.ok(!html.includes("Alex"), "typed values removed");
  assert.ok(!html.includes("private motivation"), "textarea content removed");
  assert.ok(!html.includes("outline"), "our highlights removed");
  assert.ok(!html.includes('value="x"'), "hidden token removed");
});

test("snapshot embeds the last fill report without values", async () => {
  loadPage("simple-form.html");
  const { capturePage } = await import("../src/content/capture.js");
  const { html } = capturePage({ at: "now", report: { filled: 1 }, fields: [{ fieldId: "x", label: "</script><b>", status: "unknown" }] });
  assert.ok(html.includes('id="candidat-fill-report"'));
  assert.ok(!html.includes("</script><b>"), "label cannot break out of the JSON block");
});
