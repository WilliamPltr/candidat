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

test("a fixed list opened by a click is read and chosen in, and given up on fast when nothing fits", async () => {
  const { loadHtml } = await import("./helpers.js");
  const win = loadHtml(`<label for="g">Expected graduation</label><div><input id="g" role="combobox" aria-controls="menu"><span id="selected-value" class="select__single-value"></span></div>
    <div role="listbox" id="menu" hidden></div>
    <script>
      const input = document.getElementById("g"), menu = document.getElementById("menu");
      input.addEventListener("mousedown", () => {
        menu.hidden = false;
        menu.innerHTML = ["Spring 2026", "Summer 2027", "Winter 2027"].map((t) => '<div role="option">' + t + '</div>').join("");
        for (const o of menu.children) o.addEventListener("click", () => { input.dataset.chosen = o.textContent; document.getElementById("selected-value").textContent = o.textContent; menu.innerHTML = ""; menu.hidden = true; });
      });
      let typed = 0;
      input.addEventListener("input", () => { typed++; window.typed = typed; });
    </script>`);
  const { fillCombobox } = await import("../src/content/drivers/combobox.js");
  const input = win.document.getElementById("g");
  assert.equal(await fillCombobox(input, ["Summer 2027", "2027"]), "Summer 2027");
  assert.equal(input.dataset.chosen, "Summer 2027");
  assert.equal(win.typed ?? 0, 0, "nothing was typed: the list was read");
  const started = Date.now();
  assert.equal(await fillCombobox(input, ["Autumn 2030"]), false, "not in the list");
  assert.ok(Date.now() - started < 3000, "given up on without trying every spelling");
  assert.equal(win.typed ?? 0, 0);
});

test("react-select style fields: degree as the list words it, consent as an acknowledgement, departments by keyword", async () => {
  const { planFill } = await import("../src/content/match.js");
  const combo = (label, options) => ({ fieldId: label, label, kind: "combobox", options: null, optionEls: [], required: true, section: null, currentValue: null, listed: options });
  const profile = { education: [{ degree: "Bachelor of Science", degreePreferences: ["BSc"] }], answers: { acceptConsents: true, interestedDepartments: ["Quant", "Risk"] } };
  const [degree, consent] = planFill([combo("What degree are you pursuing?"), combo("Please review the Privacy Notice and acknowledge/confirm.")], profile);
  const { chooseOption } = await import("../src/content/match.js");
  assert.equal(["Bachelors", "Masters", "PhD", "Other"][chooseOption(["Bachelors", "Masters", "PhD", "Other"], degree.choice)], "Bachelors");
  assert.equal(["Acknowledge/Confirm"][chooseOption(["Acknowledge/Confirm"], consent.choice)], "Acknowledge/Confirm");
  const boxes = { fieldId: "d", label: "In which department(s) are you interested in interning (select all that apply)?", kind: "checkboxes", required: true, section: null, currentValue: null,
    options: ["Quantitative Strategies - Alpha", "Quantitative Strategies - Trading", "Investor Services", "Risk Management", "Legal/Compliance"], optionEls: [] };
  const [departments] = planFill([boxes], profile);
  assert.deepEqual(departments.optionIndexes, [0, 1, 3], "every option with a keyword, the others left");
});

test("a search that finds nothing is given up on as soon as the list says so", async () => {
  const { loadHtml } = await import("./helpers.js");
  const win = loadHtml(`<label for="s">School</label><input id="s" role="combobox" aria-controls="menu"><div id="menu" role="listbox"></div>
    <script>
      const input = document.getElementById("s"), menu = document.getElementById("menu");
      input.addEventListener("input", () => { menu.innerHTML = '<div class="no-options">No options</div>'; });
    </script>`);
  const { fillCombobox } = await import("../src/content/drivers/combobox.js");
  const started = Date.now();
  assert.equal(await fillCombobox(win.document.getElementById("s"), ["Alpha Polytechnique", "Alpha Paris", "Other"]), false);
  assert.ok(Date.now() - started < 12000, `ten spellings tried quickly, took ${Date.now() - started} ms`);
});
