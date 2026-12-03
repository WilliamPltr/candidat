import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage, profile } from "./helpers.js";

test("waits for a dependent select to load after the country; a plain postcode box gets its value at once", async () => {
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
  assert.equal(win.keys, 0, "plain box: whole value at once (the state list still reloads on change)");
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

test("an address line rebuilt from its parts on each key (Workable) holds only the final parts", async () => {
  const win = (await import("./helpers.js")).loadHtml(`
    <label for="street">Address</label><input id="street">
    <label for="city">City</label><input id="city">
    <label for="zip">Postcode</label><input id="zip">
    <script>
      // Like Workable: every input event of a part appends the part's current text to a summary.
      window.summary = [];
      for (const id of ["city", "zip"]) document.getElementById(id).addEventListener("input", (e) => window.summary.push(e.target.value));
    </script>`);
  const { fillPage, guardDone } = await import("../src/content/index.js");
  const { profile } = await import("./helpers.js");
  await fillPage({ profile });
  await guardDone();
  assert.deepEqual([...win.summary], ["Paris", "75001"]);
});
