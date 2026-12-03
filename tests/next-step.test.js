// "Étape suivante vérifiée" (content/next-step.js): moves only when the page is complete, never sends.
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadHtml } from "./helpers.js";

async function setup(html) {
  const win = loadHtml(html, { scripts: false });
  win.HTMLElement.prototype.checkVisibility = function () {
    for (let el = this; el; el = el.parentElement) if (el.style?.display === "none" || el.hidden) return false;
    return true;
  };
  const mod = await import("../src/content/next-step.js");
  const { extractFields } = await import("../src/content/extract.js");
  // A fill that ran: the entries of the fields, with a status.
  const run = (statuses = {}) => ({ at: "t1", entries: extractFields(document).map((field) => ({ field, status: statuses[field.label] ?? "filled" })) });
  let clicks = [];
  for (const b of document.querySelectorAll("button")) b.addEventListener("click", () => clicks.push(b.textContent.trim()));
  return { ...mod, run, clicks: () => clicks };
}

test("refuses with an empty required field, then moves once it is answered", async () => {
  const s = await setup(`<label for="a">Why us? *</label><textarea id="a" required></textarea><button type="button">Next</button>`);
  let r = s.guardedNext({ run: s.run(), acknowledged: null });
  assert.equal(r.moved, false);
  assert.match(r.reasons[0], /1 champ obligatoire vide \(Why us\?\)/);
  document.getElementById("a").value = "Because.";
  r = s.guardedNext({ run: s.run(), acknowledged: null });
  assert.equal(r.moved, true);
  assert.deepEqual(s.clicks(), ["Next"]);
});

test("fields to check must be confirmed first", async () => {
  const s = await setup(`<label for="a">School</label><input id="a" value="Other"><button type="button">Continue</button>`);
  const run = s.run({ School: "review" });
  assert.match(s.guardedNext({ run, acknowledged: null }).reasons.join(), /À vérifier/);
  assert.equal(s.guardedNext({ run, acknowledged: run.at }).moved, true);
});

test("never on a send button, a review page, two candidates or a page showing an error", async () => {
  let s = await setup(`<label for="a">Name</label><input id="a" value="x"><button type="button">Submit application</button>`);
  assert.match(s.guardedNext({ run: s.run(), acknowledged: null }).reasons.join(), /seul un bouton d'envoi/);
  s = await setup(`<h1>Review your application</h1><button type="button">Continue</button>`);
  assert.match(s.guardedNext({ run: s.run(), acknowledged: null }).reasons.join(), /relecture finale/);
  s = await setup(`<label for="a">Name</label><input id="a" value="x"><button type="button">Next</button><button type="button">Save and continue</button>`);
  assert.match(s.guardedNext({ run: s.run(), acknowledged: null }).reasons.join(), /plusieurs boutons/);
  s = await setup(`<label for="a">Email</label><input id="a" value="x" aria-invalid="true"><div role="alert">Enter a valid email</div><button type="button">Next</button>`);
  assert.match(s.guardedNext({ run: s.run(), acknowledged: null }).reasons.join(), /erreur/);
  assert.deepEqual(s.clicks(), []);
});

test("the report lists what was filled, what to check and what is left, with the choices", async () => {
  const s = await setup(`<label for="f">First name</label><input id="f" value="Alex">
    <label for="o">Office *</label><select id="o" required><option value="">Select</option><option>London</option><option>Paris</option></select>
    <button type="button">Next</button>`);
  const text = s.reportText({ run: s.run(), acknowledged: null, step: 2, cv: "Alex_Martin_CV_Acme.pdf" });
  assert.match(text, /^CANDIDAT RAPPORT · étape 2 · \d\d:\d\d\nRempli 1 · À vérifier 0 · Reste 1 · CV : Alex_Martin_CV_Acme\.pdf/);
  assert.match(text, /REMPLI\n- First name = Alex/);
  assert.match(text, /RESTE\n- \[obligatoire\] Office \(choix : London \| Paris\)/);
  assert.match(text, /ÉTAPE SUIVANTE\n- refusée : 1 champ obligatoire vide \(Office\)/);
});
