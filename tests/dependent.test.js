import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage, profile } from "./helpers.js";

test("waits for a dependent select to load after the country, and types text key by key", async () => {
  const win = loadPage("dependent-select.html");
  const { fillPage, guardDone } = await import("../src/content/index.js");
  const report = await fillPage({ profile });
  await guardDone();
  await guardDone();
  const $ = (id) => win.document.getElementById(id);
  assert.equal($("loc").value, "France", "country list recognised from its options");
  assert.equal($("city").value, "Paris");
  assert.equal($("state").value, "Aquitaine", "slow list waited for, old region name matched");
  assert.equal($("zip").value, "75001");
  assert.equal(win.keys, 5, "one keydown per character");
  assert.equal(report.filled, 4);
});

test("blocks that appear late after an answer are filled too", async () => {
  const win = loadPage("late-blocks.html");
  // jsdom has no layout: emulate checkVisibility from inline display styles.
  win.HTMLElement.prototype.checkVisibility = function () {
    for (let el = this; el; el = el.parentElement) if (el.style?.display === "none") return false;
    return true;
  };
  const { fillPage, guardDone } = await import("../src/content/index.js");
  await fillPage({ profile });
  await guardDone();
  const $ = (id) => win.document.getElementById(id);
  assert.equal($("n").value, "2");
  assert.equal($("l1").value, "French");
  assert.equal($("p1").value, "Native");
  assert.equal($("l2").value, "English");
  assert.equal($("p2").value, "Fluent");
  assert.equal($("src").value, "MS Career Site");
  assert.equal($("src2").value, "2620", "secondary source loaded after the primary one");
});
