// ARIA comboboxes: a page value that differs is replaced through the suggestion list.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadPage } from "./helpers.js";
import { extractFields } from "../src/content/extract.js";
import { planFill } from "../src/content/match.js";
import { applyEntry } from "../src/content/fill.js";

test("combobox: phone country code picked from the suggestions, links in profile order", async () => {
  const win = loadPage("combobox.html");
  const profile = { identity: { phoneCountryCode: "+33" }, address: { country: "France" }, links: { linkedin: "https://linkedin.com/in/x", github: null } };
  const plan = planFill(extractFields(win.document), profile);
  const code = plan.find((e) => e.field.label === "Country code");
  assert.equal(code.profileKey, "identity.phoneCountryCode", "aria-labelledby wins over the wrapping <label>");
  assert.equal(code.note, "replaced", "+41 set by the page, +33 in the profile");
  assert.equal(await applyEntry(code), "+33 (France)");
  assert.equal(win.document.getElementById("cc").dataset.chosen, "+33 (France)", "never +233 (Ghana)");
  const link = plan.find((e) => e.field.label === "Link 1");
  assert.equal(link.value, "https://linkedin.com/in/x");
});

test("joint school names find the list's spelling; C.V. is a CV", async () => {
  const { bestMatch, documentKind } = await import("../src/content/match.js");
  assert.equal(bestMatch(["Alpha Lyon", "Alpha Polytechnique Paris"], ["AlphaPolytechnique & Beta Business School", "AlphaPolytechnique"]), 1);
  assert.equal(documentKind("Charger un C.V."), "cv");
});

test("ARIA radio pills: read as one question, the career site chosen by a click", async () => {
  const win = loadPage("combobox.html");
  const plan = planFill(extractFields(win.document), { answers: { howDidYouHear: "Company website" } });
  const source = plan.find((e) => e.profileKey === "answers.howDidYouHear");
  assert.equal(source.field.kind, "radio");
  assert.equal(source.field.required, true);
  assert.equal(await applyEntry(source), true);
  const chosen = [...win.document.querySelectorAll('[role="radio"]')].find((b) => b.getAttribute("aria-checked") === "true");
  assert.equal(chosen.textContent, "Site recrutement du Groupe", "never a fair or a referral");
});

test("language names in the page's language first", async () => {
  const field = (lang) => ({ fieldId: "l", label: "Langue", kind: "combobox", lang, options: null, optionEls: [], required: true, section: null, currentValue: null });
  const p = { languages: [{ language: "French" }] };
  assert.deepEqual(planFill([field("fr-FR")], p)[0].search[0].slice(0, 2), ["Français", "French"]);
  assert.deepEqual(planFill([field("en")], p)[0].search[0].slice(0, 2), ["French", "Français"]);
});

test("Workday prompt: searched on Enter, excluded campuses skipped, value read from the chosen item", async () => {
  const win = loadPage("combobox.html");
  const profile = { education: [{ school: "AlphaPolytechnique", schoolAliases: ["Alpha Paris", "École Alpha Paris", "Alpha"], schoolExcludes: ["ECE", "Electronique", "Lyon"] }] };
  const entry = planFill(extractFields(win.document), profile).find((e) => e.field.label === "School or University");
  assert.equal(entry.field.kind, "combobox");
  assert.equal(await applyEntry(entry), "École Alpha Paris");
  assert.equal(win.document.querySelector('[data-automation-id="selectedItem"]').textContent, "École Alpha Paris");
  const again = extractFields(win.document).find((f) => f.label === "School or University");
  assert.equal(again.currentValue, "École Alpha Paris");
});

test("joint degree in prompts: the school found first, never the same school twice, lists closed", async () => {
  const { loadHtml } = await import("./helpers.js");
  const win = loadHtml(`<h3>Education</h3>
    <label for="a">School or University</label><input id="a" data-uxi-widget-type="selectinput">
    <label for="b">School or University</label><input id="b" data-uxi-widget-type="selectinput">
    <div role="listbox" id="r"></div>
    <script>
      const catalogue = ["Beta Business School", "Université Paris"];
      for (const box of document.querySelectorAll("input")) {
        box.wrap = document.createElement("div");
        box.addEventListener("keydown", (e) => {
          const r = document.getElementById("r");
          if (e.key === "Escape") { r.innerHTML = ""; box.setAttribute("aria-expanded", "false"); return; }
          if (e.key !== "Enter") return;
          box.setAttribute("aria-expanded", "true");
          const q = box.value.toLowerCase();
          r.innerHTML = catalogue.filter((c) => c.toLowerCase().includes(q)).map((c) => '<div role="option">' + c + '</div>').join("") || '<div role="option">No Items.</div>';
          for (const o of r.children) o.addEventListener("click", () => { box.value = o.textContent; box.dataset.chosen = o.textContent; });
        });
      }
    </script>`);
  const { extractFields } = await import("../src/content/extract.js");
  const { fillPage } = await import("../src/content/index.js");
  const profile = { education: [{ school: "AlphaPolytechnique", schoolAliases: ["Alpha Polytechnique"], jointSchool: "Beta Business School", jointSchoolAliases: ["Beta"] }],
    answers: { studyingAdditionalDegree: true } };
  assert.equal(extractFields(win.document).length, 2);
  await fillPage({ profile });
  const [a, b] = [...win.document.querySelectorAll("input")].map((i) => i.dataset.chosen ?? null);
  assert.equal(a, "Beta Business School", "AlphaPolytechnique is not listed: the partner school");
  assert.equal(b, null, "the partner school is taken: the second block stays empty rather than repeat it");
  assert.equal(win.document.getElementById("r").innerHTML, "", "the list is closed");
});
