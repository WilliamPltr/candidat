// Widget drivers: one contract, a choice by widget, and a write that is read back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHtml } from "./helpers.js";
import { DRIVERS, applyEntry, driverFor } from "../src/content/drivers/index.js";

const textEntry = (el, value) => ({ field: { element: el, kind: "text", label: "Field" }, value, status: "filled" });

test("every driver answers the same five questions", () => {
  for (const driver of DRIVERS) {
    for (const name of ["detect", "read", "options", "write", "verify"]) assert.equal(typeof driver[name], "function", `${driver.name}.${name}`);
  }
  assert.equal(new Set(DRIVERS.map((d) => d.name)).size, DRIVERS.length, "names are unique");
});

test("the driver follows the widget, the most specific first", () => {
  const pick = (field, extra = {}) => driverFor({ field, ...extra }).name;
  assert.equal(pick({ kind: "file" }), "file");
  assert.equal(pick({ kind: "text" }), "text");
  assert.equal(pick({ kind: "radio" }), "radio");
  assert.equal(pick({ kind: "checkboxes" }), "checkbox-group");
  assert.equal(pick({ kind: "checkbox" }), "checkbox");
  assert.equal(pick({ kind: "listbox" }, { choice: {} }), "listbox");
  assert.equal(pick({ kind: "select" }), "native-select");
  assert.equal(pick({ kind: "combobox" }, { search: [["x"]] }), "combobox");
  assert.equal(pick({ kind: "combobox" }, { search: [["x"]], multiple: true }), "combobox-multiple");
});

test("a value the page keeps is reported as written and kept", async () => {
  const win = loadHtml('<input id="a">');
  const input = win.document.getElementById("a");
  const entry = textEntry(input, "Alex");
  assert.equal(await applyEntry(entry), true);
  assert.equal(input.value, "Alex");
  assert.equal(entry.driver, "text");
  assert.equal(entry.unverified, false);
});

test("a value the page drops is not reported as filled: written but unverified", async () => {
  const win = loadHtml('<input id="a"><script>document.getElementById("a").addEventListener("input", (e) => { e.target.value = ""; });</script>');
  const entry = textEntry(win.document.getElementById("a"), "Alex");
  assert.equal(await applyEntry(entry), false);
  assert.equal(entry.written, true);
  assert.equal(entry.unverified, true, "the caller marks it for review and keeps watching it");
});

for (const asynchronous of [false, true]) {
  test(`a ${asynchronous ? "rejected" : "throwing"} verification leaves the written value unverified`, async (t) => {
    const win = loadHtml('<input id="a">');
    const entry = textEntry(win.document.getElementById("a"), "Alex");
    const driver = driverFor(entry);
    const fail = () => { throw new Error("verification unavailable"); };
    const check = t.mock.method(driver, "verify", asynchronous ? async () => fail() : fail);
    const retry = t.mock.method(driver, "retry", () => assert.fail("a broken check must not trigger another write"));
    t.mock.method(console, "warn", () => {});

    assert.equal(await applyEntry(entry), false);
    assert.equal(entry.field.element.value, "Alex", "the existing write is preserved");
    assert.equal(entry.written, true);
    assert.equal(entry.unverified, true, "the caller must ask for review");
    assert.equal(check.mock.callCount(), 1);
    assert.equal(retry.mock.callCount(), 0);
  });
}

test("a write the page dropped is retried once another way (pasted)", async () => {
  // A form that ignores typed characters but takes a paste, as a masked field can.
  const win = loadHtml('<input id="a"><script>document.getElementById("a").addEventListener("input", (e) => { if (e.inputType === "insertText") e.target.value = ""; });</script>');
  const input = win.document.getElementById("a");
  assert.equal(await applyEntry(textEntry(input, "Alex")), true);
  assert.equal(input.value, "Alex");
});

test("a field the page keeps flagging invalid is not reported as filled", async () => {
  const win = loadHtml('<input id="a" aria-invalid="true">');
  const entry = textEntry(win.document.getElementById("a"), "Alex");
  assert.equal(await applyEntry(entry), false);
  assert.equal(entry.unverified, true);
});

test("a select the page resets is not reported as filled", async () => {
  const win = loadHtml('<select id="s"><option value="">-</option><option value="fr">France</option></select>'
    + '<script>document.getElementById("s").addEventListener("change", (e) => { e.target.selectedIndex = 0; });</script>');
  const select = win.document.getElementById("s");
  const options = [...select.options].slice(1);
  const entry = { field: { element: select, kind: "select", options: ["France"], optionEls: options }, optionIndex: 0, status: "filled" };
  assert.equal(await applyEntry(entry), false);
  assert.equal(entry.unverified, true);
});

test("a box the page unticks is not reported as filled", async () => {
  const win = loadHtml('<input type="checkbox" id="c"><script>document.getElementById("c").addEventListener("click", (e) => { setTimeout(() => { e.target.checked = false; }, 0); });</script>');
  const box = win.document.getElementById("c");
  const entry = { field: { element: box, kind: "checkbox" }, check: true, status: "filled" };
  assert.equal(await applyEntry(entry), false);
  assert.equal(entry.unverified, true);
});

test("nothing is written for an entry that is neither filled nor to review", async () => {
  const win = loadHtml('<input id="a">');
  const input = win.document.getElementById("a");
  const entry = { ...textEntry(input, "Alex"), status: "unknown" };
  assert.equal(await applyEntry(entry), false);
  assert.equal(input.value, "");
  assert.equal(entry.written, false);
});

test("a month shown as 1 is the 01 that was written, in the check and in the replacement test", async () => {
  const { sameText } = await import("../src/content/drivers/text.js");
  const { planFill } = await import("../src/content/match.js");
  assert.equal(sameText("1", "01"), true);
  assert.equal(sameText("2026", "2026"), true);
  assert.equal(sameText("9", "10"), false, "a different number is a different answer");
  const field = { fieldId: "m", label: "From (Month)", name: "startDate-dateSectionMonth-input", kind: "text", options: null, optionEls: [], required: true, section: "Work Experience", currentValue: "1" };
  const [entry] = planFill([field], { experience: [{ startDate: "2026-01" }] });
  assert.equal(entry.status, "skip", "already right: not rewritten");
});
