// Repeatable lists the page builds one item at a time ("Langues": Ajouter une langue -> small form
// -> its own save button). The only buttons the extension ever presses, and only here:
//  - the block's "add a language" button,
//  - the save button of the item form it opened (never "Annuler", never a step or submit button
//    outside the block).
// It stops at the first thing that does not go as expected.
import { extractFields, isVisible } from "./extract.js";
import { planFill } from "./match.js";
import { applyEntry } from "./fill.js";
import { normalizeText } from "../shared/normalize.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const ADD_LANGUAGE = /^(ajouter|add)( une| a| another| new)? (langue|language)s?$/;
const SAVE_ITEM = /^(enregistrer|sauvegarder|save|valider|ok|done|terminer|ajouter|add)( une| a| the)?( (langue|language)s?)?$/;
const NEVER = /\b(annuler|cancel|supprimer|delete|remove|suivant|next|continuer|continue|envoyer|submit|postuler|apply|soumettre)\b/;

const LANGUAGE_NAMES = {
  french: ["french", "francais"], english: ["english", "anglais"], spanish: ["spanish", "espagnol"], german: ["german", "allemand"],
  italian: ["italian", "italien"], portuguese: ["portuguese", "portugais"], dutch: ["dutch", "neerlandais"],
  chinese: ["chinese", "chinois", "mandarin"], arabic: ["arabic", "arabe"], japanese: ["japanese", "japonais"], russian: ["russian", "russe"],
};
const namesOf = (language) => LANGUAGE_NAMES[normalizeText(language)] ?? [normalizeText(language)];

const label = (button) => normalizeText(button.textContent || button.getAttribute("aria-label") || "");

// The block holding the add button: the smallest ancestor that also holds a "Langues" title.
function blockOf(button) {
  for (let node = button.parentElement; node && node !== document.body; node = node.parentElement) {
    const title = node.querySelector("h1, h2, h3, h4, legend, [class*='title']");
    if (title && /\b(langues?|languages?)\b/.test(normalizeText(title.textContent))) return node;
  }
  return null;
}

// Text of the saved items: the block without its form controls, labels and suggestion lists.
function listedText(block) {
  const copy = block.cloneNode(true);
  copy.querySelectorAll('input, select, textarea, label, button, [role="listbox"], [role="grid"], [role="radiogroup"], [class*="input-row"]').forEach((n) => n.remove());
  // Text nodes joined with spaces: saved items sit side by side ("Français C2" + "Anglais C1").
  const parts = [];
  const walker = block.ownerDocument.createTreeWalker(copy, 4 /* NodeFilter.SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.nodeValue);
  return normalizeText(parts.join(" "));
}

// How many times the saved items name the language ("Anglais" = English).
function mentions(block, language) {
  const text = listedText(block);
  return Math.max(0, ...namesOf(language).map((n) => (text.match(new RegExp(`(^| )${n}(?= |$)`, "g")) ?? []).length));
}

// The item form currently open in the block: its fields, outside the list of saved items.
const formFields = (block) => extractFields(block).filter((f) => f.element?.isConnected);

// Save button of the open form: inside the block, matching SAVE_ITEM, never a NEVER word, and not
// the add button itself.
function saveButton(block, add) {
  const buttons = [...block.querySelectorAll("button, input[type=submit], input[type=button]")]
    .filter((b) => b !== add && isVisible(b) && !b.disabled);
  const named = buttons.filter((b) => SAVE_ITEM.test(label(b) || normalizeText(b.value ?? "")) && !NEVER.test(label(b)));
  // Prefer the one the page marks as the item's save button.
  return named.find((b) => /save/i.test(b.getAttribute("data-qa") ?? "")) ?? named[named.length - 1] ?? null;
}

async function waitFor(check, timeoutMs = 4000, pollMs = 100) {
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    const value = check();
    if (value) return value;
    await sleep(pollMs);
  }
  return null;
}

// Fills the open item form with one language and saves it. Returns true once the form is gone.
async function addOne(block, add, language, profile) {
  const single = { ...profile, languages: [language] };
  const fields = await waitFor(() => {
    const f = formFields(block);
    return f.some((x) => x.kind === "combobox" || x.kind === "select") ? f : null;
  });
  if (!fields) return false;
  let chosen = false;
  for (const entry of planFill(fields, single)) {
    if (entry.status !== "filled" && entry.status !== "review") continue;
    const done = await applyEntry(entry);
    if (entry.profileKey === "languages[0].language") chosen = done;
  }
  // The language must have been picked from the list: saving without it creates a nameless item.
  if (!chosen) return false;
  const save = saveButton(block, add);
  if (!save) return false;
  const countBefore = mentions(block, language.language);
  save.click();
  // Saved when the form is gone and the block names the language once more than before.
  return Boolean(await waitFor(() => !saveButton(block, add) && mentions(block, language.language) > countBefore));
}

// Adds the profile's languages the block does not list yet. Returns the number added.
export async function addMissingLanguages(profile, doc = document) {
  const languages = (profile.languages ?? []).filter((l) => l?.language);
  if (!languages.length) return 0;
  const add = [...doc.querySelectorAll("button")].find((b) => b.getAttribute("type") !== "submit" && ADD_LANGUAGE.test(label(b)));
  const block = add && blockOf(add);
  if (!block) return 0;
  let added = 0;
  for (const language of languages) {
    // Already listed (saved items show the language name), the open form and its lists aside.
    const listed = listedText(block);
    if (namesOf(language.language).some((n) => new RegExp(`(^| )${n}( |$)`).test(listed))) continue;
    // A form may already be open (opened by hand): use it, else open one.
    if (!saveButton(block, add)) {
      if (add.disabled || !add.isConnected) break;
      add.click();
    }
    if (!(await addOne(block, add, language, profile))) break;
    added++;
    await sleep(300);
  }
  return added;
}

// --- Repeated blocks opened by an "Add" button, filled in place (Workday "Work Experience") ---

const ADD_BLOCK = /^(add|add another|ajouter|ajouter une? autre?)$/;
const linkCount = (p) => ["linkedin", "github", "website"].filter((k) => p.links?.[k]).length;
// Current studies, plus the partner school of a joint degree (never the past ones).
const studyCount = (p) => (p.education?.length ? 1 : 0) + (p.education?.[0]?.jointSchool && p.answers?.studyingAdditionalDegree === true ? 1 : 0);
const SECTIONS = [
  // Section title, how many blocks the profile needs, the field that tells one block from another.
  { title: /\b(work experience|employment history|professional experience|experiences? professionnelles?)\b/, count: (p) => (p.experience ?? []).length, key: /^experience\[\d+\]\.company$/ },
  { title: /^(education|formation|formations)$/, count: studyCount, key: /^education\[\d+\]\.(school|jointSchool)$/ },
  { title: /^(languages?|langues?)$/, count: (p) => (p.languages ?? []).filter((l) => l?.language).length, key: /^languages\[\d+\]\.language$/ },
  { title: /^(websites?|links|liens|sites web)$/, count: linkCount, key: /^links\.(nth|linkedin|github|website)$/ },
];

// The section an add button belongs to: its smallest ancestor with a heading naming the section.
function sectionOf(button, title) {
  for (let node = button.parentElement; node && node !== button.ownerDocument.body; node = node.parentElement) {
    const heading = node.querySelector("h1, h2, h3, h4, h5, legend");
    if (heading) return title.test(normalizeText(heading.textContent)) ? node : null;
  }
  return null;
}

// A button that cannot send anything: type=button, or outside any form.
const harmless = (button) => button.getAttribute("type") === "button" || !button.form;

// Adds blocks until each profile entry has one. Returns the number of blocks added.
export async function addMissingBlocks(profile, doc = document) {
  let added = 0;
  for (const { title, count, key } of SECTIONS) {
    const wanted = count(profile);
    const button = [...doc.querySelectorAll("button")].find((b) => ADD_BLOCK.test(label(b)) && harmless(b) && sectionOf(b, title));
    if (!button || !wanted) continue;
    const section = sectionOf(button, title);
    const blocks = () => planFill(extractFields(section), profile).filter((e) => key.test(e.profileKey ?? "")).length;
    for (let have = blocks(); have < wanted; have++) {
      // The button may be re-rendered ("Add" becomes "Add Another"): look it up again each time.
      const add = [...section.querySelectorAll("button")].find((b) => ADD_BLOCK.test(label(b)) && harmless(b));
      if (!add || add.disabled || NEVER.test(label(add))) break;
      add.click();
      if (!(await waitFor(() => blocks() > have))) break;
      added++;
    }
  }
  return added;
}
