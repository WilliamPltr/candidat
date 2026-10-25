// Lists opened by a button (Workday): options read once open, sub-lists followed.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill } from "../src/content/match.js";
import { applyEntry } from "../src/content/fill.js";

test("listbox button: the career site through the Website sub-list, never a fair or a referral", async () => {
  const win = loadPage("listbox.html");
  const fields = extractFields(win.document);
  assert.deepEqual(fields.map((f) => [f.label, f.kind, f.currentValue]), [
    ["How Did You Hear About Us?", "listbox", null], ["Phone Device Type", "listbox", "Mobile"],
  ]);
  const [source] = planFill(fields, { answers: { howDidYouHear: "Company website" } });
  assert.equal(await applyEntry(source), true);
  assert.equal(win.document.getElementById("source--source").textContent, "Blackstone Careers Website");
});
