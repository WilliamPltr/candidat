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

test("the report starts with the state, the numbered action, then what is left, to check, the next step and what was filled", async () => {
  const s = await setup(`<label for="f">First name</label><input id="f" value="Alex">
    <label for="o">Office *</label><select id="o" required><option value="">Select</option><option>London</option><option>Paris</option></select>
    <button type="button">Next</button>`);
  const text = s.reportText({ run: s.run(), acknowledged: null, step: 2, cv: "Alex_Martin_CV_Acme.pdf", action: { n: 3, name: "Étape suivante vérifiée" } });
  const lines = text.split("\n");
  assert.equal(lines[0], "ÉTAT : 1 obligatoire restant · étape suivante refusée");
  assert.match(lines[1], /^CANDIDAT RAPPORT · action 3 · Étape suivante vérifiée · \d\d:\d\d · étape 2 · CV : Alex_Martin_CV_Acme\.pdf$/);
  assert.match(text, /RESTE \(1\)\n- \[obligatoire\] Office \(choix : London \| Paris\)/);
  assert.match(text, /ÉTAPE SUIVANTE\n- refusée : 1 champ obligatoire vide \(Office\)/);
  assert.match(text, /REMPLI \(1\)\n- First name = Alex$/);
  assert.ok(text.indexOf("RESTE") < text.indexOf("À VÉRIFIER") && text.indexOf("À VÉRIFIER") < text.indexOf("ÉTAPE SUIVANTE") && text.indexOf("ÉTAPE SUIVANTE") < text.indexOf("REMPLI"));
});

test("the state line: ready when only the send button is left, possible next step, fields to check", async () => {
  let s = await setup(`<label for="a">Name</label><input id="a" value="x"><button type="button">Submit application</button>`);
  assert.equal(s.reportText({ run: s.run(), acknowledged: null }).split("\n")[0], "ÉTAT : PRÊT, seul le bouton d'envoi reste (« Submit application »)");
  s = await setup(`<label for="a">Name</label><input id="a" value="x"><label for="b">Website</label><input id="b"><button type="button">Next</button>`);
  const run = s.run({ Website: "unknown" });
  assert.equal(s.reportText({ run, acknowledged: null }).split("\n")[0], "ÉTAT : page complète · étape suivante possible (« Next ») · 1 facultatif sans réponse");
  s = await setup(`<label for="a">School</label><input id="a" value="Other"><button type="button">Next</button>`);
  assert.equal(s.reportText({ run: s.run({ School: "review" }), acknowledged: null }).split("\n")[0], "ÉTAT : 1 champ à vérifier · étape suivante refusée");
  assert.equal(s.reportText({ run: null, acknowledged: null }).split("\n")[0], "ÉTAT : page pas encore remplie · cliquer « Remplir »");
});

test("alerts first: the master CV of the options, a CV or letter that does not name the company", async () => {
  const s = await setup(`<label for="a">Name</label><input id="a" value="x"><button type="button">Next</button>`);
  const company = { name: "Capula Investment Management", variants: ["capula investment management", "capula"] };
  const alerts = (documents) => s.documentAlerts({ documents, company });
  assert.match(alerts({ cv: null, storedCv: "William_CV_master.pdf" })[0], /^CV : « William_CV_master\.pdf » est le CV des options/);
  assert.match(alerts({ cv: "CV.pdf", storedCv: "cv.pdf" })[0], /est le CV des options/);
  assert.match(alerts({ cv: "Alex_Martin_CV_Graham.pdf", storedCv: "CV.pdf" })[0], /^CV : « Alex_Martin_CV_Graham\.pdf » ne contient pas le nom de l'entreprise \(« Capula Investment Management »\)/);
  assert.deepEqual(alerts({ cv: "Alex_Martin_CV_Capula.pdf", storedCv: "CV.pdf" }), []);
  assert.deepEqual(alerts({ cv: "AlexMartin-CapulaIM.pdf" }), []);
  assert.match(alerts({ cv: "A_CV_Capula.pdf", coverLetter: "Letter_Graham.pdf" })[0], /^LETTRE : « Letter_Graham\.pdf » ne contient pas/);
  // Company unknown: nothing to compare with.
  assert.deepEqual(s.documentAlerts({ documents: { cv: "A_CV_Graham.pdf" }, company: null }), []);
  // Generic words alone never match ("Capital" in "Graham Capital").
  assert.equal(s.namesCompany("CV_Capital_markets.pdf", { name: "Graham Capital" }), false);
  const text = s.reportText({ run: s.run(), acknowledged: null, documents: { cv: null, storedCv: "Master.pdf" }, company });
  assert.match(text.split("\n").slice(2, 4).join("\n"), /^ALERTES\n- CV : « Master\.pdf » est le CV des options/);
});

test("an open cookie banner is reported, with its buttons", async () => {
  const s = await setup(`<div id="cookie-banner" style="width:600px;height:100px">We use cookies <button>Accept all</button><button>Decline all</button></div>
    <label for="a">Name</label><input id="a" value="x"><button type="button">Next</button>`);
  assert.deepEqual(s.cookieBanner(document), ["Accept all", "Decline all"]);
  assert.match(s.reportText({ run: s.run(), acknowledged: null }), /ALERTES\n- bannière cookies ouverte \(« Accept all », « Decline all »\) : refuser les cookies facultatifs/);
  document.getElementById("cookie-banner").style.display = "none";
  assert.equal(s.cookieBanner(document), null);
});
