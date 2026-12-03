// Turns the DOM into FieldDescriptor[] (see docs/how-it-works.md). Walks open shadow roots.
import { uploadedFileName } from "./upload-state.js";

const SKIPPED_INPUT_TYPES = new Set(["hidden", "submit", "button", "image", "reset"]);
const FIELD_SELECTOR = "input, textarea, select";
const LIST_OPENER = 'button[aria-haspopup="listbox"], [role="combobox"][aria-haspopup="listbox"]:not(input, select, textarea, button)';

// Inputs that belong to another vendor's widget on the career page, never to the application:
// consent managers, support chats, captchas, share buttons, the country search of phone-prefix
// pickers. Matched by the vendor's own id or class prefix; a generic "gdpr" or "privacy" class is
// not enough, since the application's own consent box often carries one.
const VENDOR_MARKERS = {
  consent: ["onetrust", "ot-sdk", "didomi", "cookiebot", "CybotCookiebot", "axeptio", "tarteaucitron", "usercentrics",
    "truste", "qc-cmp", "sp_message", "klaro", "cmplz", "cky-consent", "iubenda", "cookie-banner", "cookie-consent", "cookie-notice", "cookie-law"],
  chat: ["intercom", "drift-widget", "hubspot-messages", "zendesk", "crisp-client", "crisp-chat", "livechat", "freshchat",
    "tawk", "tidio", "olark", "chat-widget", "chatbot"],
  captcha: ["recaptcha", "hcaptcha", "cf-turnstile", "captcha"],
  share: ["sharethis", "addthis", "social-share"],
  phonePrefix: ["iti__country-list", "iti__dropdown"],
};
const PARASITE_CONTAINER = Object.values(VENDOR_MARKERS).flat()
  .flatMap((m) => [`[id*="${m}" i]`, `[class*="${m}" i]`]).join(", ");
// Payment fields: an application never asks for them, whatever the rules would read in the label.
const CARD_LABEL = /\b(credit ?card|card ?number|cvc|cvv|cardholder|card ?holder|numero de carte|carte bancaire|cryptogramme)\b/i;

function isParasite(el) {
  if (!el || el.nodeType !== 1) return false;
  if (/^cc-/i.test(el.getAttribute("autocomplete") ?? "")) return true;
  if (el.classList.contains("iti__search-input")) return true;
  return Boolean(el.closest(PARASITE_CONTAINER));
}
// Rich-text editors (cover letters, open questions): filled like a textarea.
const EDITABLE_SELECTOR = '[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
export const isEditable = (el) => el.matches?.(EDITABLE_SELECTOR) ?? false;
// Another visible control: ends the search for a label. Hidden inputs carry no text, they do not count.
const OTHER_FIELD = 'input:not([type="hidden"]), textarea, select';
const holdsField = (node) => node.matches(OTHER_FIELD) || Boolean(node.querySelector(OTHER_FIELD));
// Section titles. Legends only count for the fields inside their fieldset (see sectionFor).
const HEADING_SELECTOR = 'h1, h2, h3, h4, h5, h6, [role="heading"], [data-test="section-title"]';

const squash = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const REQUIRED_MARK = /\s*[*\u2731]+\s*$/;
// Select2 and similar widgets print their placeholder inside the label ("Langue 1 Sélectionner une option").
const PLACEHOLDER_TAIL = /\s*(s[ée]lectionner une option|select an option|choose an option|please select|choose one\.*)\s*$/i;
// The text of a list button before anything is chosen.
// A prompt sentence in place of a value (kept in sync with drivers/listbox.js).
const LIST_PROMPT = /^(s[ée]lectionne[rz]|choisisse[z]|veuillez (s[ée]lectionner|choisir)|please (select|choose))\b/i;
const PLACEHOLDER_ONLY = /^(select( one)?|choose( one)?|s[ée]lectionner( une option)?|choisir|--+|please select)\W*$/i;
export const isPlaceholderOption = (option) => option.value === "" || option.disabled || !squash(option.textContent)
  || PLACEHOLDER_ONLY.test(squash(option.textContent)) || /^(not specified|non renseign[ée])$/i.test(squash(option.textContent));
const mandatoryLabel = (el) => Boolean(el && (REQUIRED_CLASS.test(el.className ?? "")
  || /\b(the field .+ is|this field is) mandatory\b/i.test(el.title ?? "")
  || el.querySelector('img[class*="mandatory" i], img[class*="required" i], img[alt="Required" i], [aria-label="Required" i], [data-asterisk="true"]')));
const clean = (text) => squash(text).replace(REQUIRED_MARK, "").replace(PLACEHOLDER_TAIL, "").replace(REQUIRED_MARK, "").trim();

// Part of a date split into several controls ("Start Date": Month / Year).
const DATE_PART = /^(month|year|day|mois|annee|année|jour|mm|yyyy|aaaa|dd|jj)$/i;
const DATE_PART_NAME = /--?(month|year|day)$/i;

// Placeholders that say nothing about the field ("Type your response", "Select...").
const GENERIC_PLACEHOLDER = /^(type (your|a) (response|answer)|type here|enter text|select\W*|choose\W*|search\W*|please select\W*)$/i;

// Closest text block before the node (or before one of its ancestors): typically the question
// printed above a control that has no <label>. Long text is allowed because questions can be long.
// A block holding another field ends the search: its text belongs to that field (idea from
// Bitwarden's autofill, which stops at "new section" elements).
// Help text printed between a question and its control ("The exact day doesn't need to be accurate"
// under Ashby's "What is your graduation date?"): the question above it names the field.
const DESCRIPTION_BLOCK = /(^|[\s_-])[\w-]*(description|help-?text|helper|hint|instructions?)([\s_-]|$)/i;

function neighbourText(start, maxDepth = 4) {
  let node = start;
  let help = "";
  for (let depth = 0; depth < maxDepth && node; depth++, node = node.parentElement) {
    let prev = node.previousElementSibling;
    while (prev) {
      // The report copy Candidat puts at the top of a form (src/bridge/bridge.js) is never a label.
      if (prev.hasAttribute?.("data-candidat")) {
        prev = prev.previousElementSibling;
        continue;
      }
      if (holdsField(prev)) return help;
      const t = textWithoutControls(prev);
      if (t && t.length <= 300 && DESCRIPTION_BLOCK.test(prev.className ?? "") && !help && prev.previousElementSibling) {
        help = t;
      } else if (t && t.length <= 300) return t;
      prev = prev.previousElementSibling;
    }
  }
  return help;
}

// Bare text right next to the control, in the same parent: "First name: <input>" (before) or
// "<input type=checkbox> I accept the terms" (after, for boxes and radios). Stops at another field.
function adjacentText(el, direction) {
  const parts = [];
  for (let n = direction === "before" ? el.previousSibling : el.nextSibling; n; n = direction === "before" ? n.previousSibling : n.nextSibling) {
    if (n.nodeType === 1 && (holdsField(n) || /^(BR|BUTTON)$/.test(n.tagName))) break;
    const t = squash(n.textContent);
    if (t) parts.push(t);
  }
  return squash((direction === "before" ? parts.reverse() : parts).join(" "));
}

// <dt>Question</dt><dd><input></dd>, and tables whose header row names each column.
function structuralLabel(el) {
  const dd = el.closest("dd");
  if (dd && dd.previousElementSibling?.tagName === "DT") return squash(dd.previousElementSibling.textContent);
  const cell = el.closest("td");
  const row = cell?.closest("tr");
  if (!cell || !row) return "";
  // Label in the cell on the left ("Name | <input>"), else the header of the column.
  const left = cell.previousElementSibling;
  if (left && !left.querySelector(FIELD_SELECTOR)) {
    const t = squash(left.textContent);
    if (t) return t;
  }
  const header = row.previousElementSibling?.cells?.[cell.cellIndex] ?? row.closest("table")?.querySelector("thead tr")?.cells?.[cell.cellIndex];
  return header && !header.querySelector(FIELD_SELECTOR) ? squash(header.textContent) : "";
}

// Every element matching `selector` under `root`, including inside open shadow roots, in DOM order.
export function deepQuery(root, selector) {
  const found = [];
  const visit = (node) => {
    for (const el of node.querySelectorAll("*")) {
      if (el.matches(selector)) found.push(el);
      if (el.shadowRoot) visit(el.shadowRoot);
    }
  };
  visit(root);
  return found;
}

// An input a widget keeps for itself (react-select's required-flag input): invisible, no size.
// Real layout only: a test DOM has no rectangles and nothing is skipped there. Files, boxes and
// radios are often hidden behind a styled label on purpose and are never taken for technical.
function isTechnicalInput(el) {
  const type = (el.getAttribute?.("type") || "text").toLowerCase();
  if (el.tagName !== "INPUT" || ["file", "checkbox", "radio"].includes(type)) return false;
  // Segmented date editors keep a tiny input under the visible year/month/day display.
  // It is the accessible spinbutton, not a measuring/required-flag implementation input.
  if (["spinbutton", "combobox"].includes(el.getAttribute("role"))) return false;
  const rects = el.getClientRects?.() ?? [];
  if (rects.length && (rects[0].width < 2 || rects[0].height < 2)) return true;
  return el.ownerDocument.defaultView?.getComputedStyle?.(el).opacity === "0";
}

export function isVisible(el) {
  if (typeof el.checkVisibility === "function") return el.checkVisibility({ visibilityProperty: true });
  return true;
}

// A selected react-select clears/hides its search input and draws the value beside it.
// Read that display, or Workday's selected pills, before falling back to the input value.
export function comboboxSelections(el) {
  const multi = el.closest('[data-automation-id="multiSelectContainer"]');
  if (multi) return [...multi.querySelectorAll('[data-automation-id="selectedItem"]')].map(p => clean(p.textContent)).filter(Boolean);
  for (let node = el.parentElement, depth = 0; node && depth < 4; node = node.parentElement, depth++) {
    if (node === el.ownerDocument.body || node.tagName === "FORM") break;
    if (node.querySelectorAll('[role="combobox"]').length > 1) break;
    const tags = [...node.querySelectorAll('[class*="multi-value__label"], [class*="multiValueLabel"]')];
    if (tags.length) return tags.map(p => clean(p.textContent)).filter(Boolean);
    const selected = node.querySelector('[class*="single-value"], [class*="singleValue"]');
    if (selected) return [clean(selected.textContent)].filter(Boolean);
    if (node.classList.contains("select__value-container")) return [];
  }
  return null;
}
export function comboboxValue(el) {
  const selected = comboboxSelections(el);
  return selected === null ? el.value || null : selected.join(", ") || null;
}

// Text of an element without the form controls it contains (a wrapping <label> includes its own input).
function textWithoutControls(node) {
  const copy = node.cloneNode(true);
  // Widgets drawn over a <select> (Select2) print the current choice or a placeholder: not label text.
  // Icons carry a fallback text ("SVGs not supported by this browser"): not label text either.
  copy.querySelectorAll(`${FIELD_SELECTOR}, script, style, svg, .select2-container, .select2, [data-candidat]`).forEach((n) => n.remove());
  copy.querySelectorAll('.sr-only, .visually-hidden').forEach(n => { if (/^required\.?$/i.test(squash(n.textContent))) n.remove(); });
  const text = squash(copy.textContent);
  // A rich legend can contain a whole privacy notice followed by the actual question.
  // Its last paragraph is a usable label only when it explicitly ends with a question mark.
  if (text.length > 600) {
    const paragraphs = [...copy.querySelectorAll("p")].map((p) => squash(p.textContent)).filter(Boolean);
    const last = paragraphs.at(-1);
    if (last && last.length <= 500 && /\?\s*$/.test(last)) return last;
  }
  return text;
}

const GENERIC_FILE_LABEL = /^(file[- _]?input|no file selected|choose files?\*?|browse|attach|upload|aucun fichier( s[ée]lectionn[ée])?|parcourir)$/i;

const FILE_WIDGET_TEXT = /\b(choose files?|no file selected|browse|drag and drop|aucun fichier|parcourir)\b/i;

// A file input whose own text is generic: the question sits in front of its widget ("Resume*" in a
// paragraph before the upload block). Walk up, reading the previous siblings, skipping widget text.
function fileQuestion(el) {
  let node = el;
  for (let depth = 0; depth < 5 && node; depth++, node = node.parentElement) {
    if (node.tagName === "FORM") break;
    // A heading shared by several uploads names none of them in particular.
    const parent = node.parentElement;
    if (parent && [...parent.querySelectorAll('input[type="file"]')].some((f) => f !== el)) return "";
    for (let prev = node.previousElementSibling; prev; prev = prev.previousElementSibling) {
      if (holdsField(prev)) return "";
      const t = textWithoutControls(prev);
      if (t && t.length <= 120 && !GENERIC_FILE_LABEL.test(clean(t)) && !FILE_WIDGET_TEXT.test(t)) return t;
    }
  }
  return "";
}

function labelFor(el) {
  const root = el.getRootNode();
  // aria-labelledby names the control before any <label> (accessible name order): Oracle's
  // country code box sits in a "Phone Number" <label> but is labelled "Country code".
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const t = squash(labelledBy.split(/\s+/).map((id) => root.getElementById?.(id)?.textContent ?? "").join(" "));
    if (t) return t;
  }
  // <label for> usually points at the id, sometimes at the name.
  const name = el.getAttribute("name");
  if (el.id || name) {
    const labels = [...root.querySelectorAll("label[for]")];
    const byFor = labels.find((l) => el.id && l.htmlFor === el.id) ?? labels.find((l) => name && l.htmlFor === name);
    if (byFor) return textWithoutControls(byFor);
  }
  // <label for> pointing at a wrapper rather than a control (Ashby's "Start Date" over a month and
  // a year list): the label of every control inside it.
  for (let node = el.parentElement, depth = 0; node && depth < 3; node = node.parentElement, depth++) {
    if (!node.id || node.matches(FIELD_SELECTOR)) continue;
    const byFor = [...root.querySelectorAll("label[for]")].find((l) => l.htmlFor === node.id);
    if (byFor) return textWithoutControls(byFor);
  }
  const wrapping = el.closest("label");
  if (wrapping) {
    const title = wrapping.querySelector(".application-label");
    if (title && !title.contains(el) && wrapping.querySelectorAll(FIELD_SELECTOR).length === 1) {
      const t = textWithoutControls(title);
      if (t) return t;
    }
    const t = textWithoutControls(wrapping);
    if (t) return t;
  }
  const aria = squash(el.getAttribute("aria-label"));
  // "file-input" is a developer's name for the control (BambooHR), not what the page asks for.
  if (aria && !(el.type === "file" && GENERIC_FILE_LABEL.test(aria))) return aria;
  const structural = structuralLabel(el);
  if (structural) return structural;
  const type = (el.getAttribute("type") || "").toLowerCase();
  const inline = type === "checkbox" || type === "radio" ? adjacentText(el, "after") || adjacentText(el, "before") : adjacentText(el, "before");
  if (inline && inline.length <= 300) return inline;
  const neighbour = neighbourText(el);
  if (neighbour) return neighbour;
  const placeholder = clean(el.getAttribute("placeholder"));
  if (placeholder && !GENERIC_PLACEHOLDER.test(placeholder)) return placeholder;
  return clean(el.getAttribute("title"));
}

// Title of the section: enclosing fieldset legend, else nearest heading before the field in DOM order.
// Pages with no heading for a block often name it in the class of its container
// ("education--date-container", "work-experience-item"): worth more than a distant heading.
const SECTION_CLASS = [
  [/(^|[\s_-])(education|educations|formation|formations|academic)([\s_-]|$)/i, "Education"],
  [/(^|[\s_-])(employment|work[\s_-]?(history|experience)|experiences?|professional)([\s_-]|$)/i, "Work experience"],
];
function structuralSection(el) {
  let depth = 0;
  for (let node = el.parentElement; node && depth < 12; node = node.parentElement, depth++) {
    const hints = `${node.getAttribute("class") ?? ""} ${node.id ?? ""} ${node.getAttribute("data-testid") ?? ""}`;
    for (const [re, name] of SECTION_CLASS) if (re.test(hints)) return name;
  }
  return null;
}

function sectionFor(el, { skipLegend = false } = {}) {
  const ownLegend = box => [...box.querySelectorAll("legend")].find(l => l.closest("fieldset") === box);
  let first = true;
  for (let box = el.closest("fieldset"); box; box = box.parentElement?.closest("fieldset")) {
    const legend = ownLegend(box);
    if (!(skipLegend && first) && clean(legend?.textContent)) return clean(legend.textContent);
    first = false;
    // Some forms split one titled section across adjacent fieldsets with empty legends.
    if (legend && !clean(legend.textContent)) {
      for (let prev = box.previousElementSibling; prev?.tagName === "FIELDSET"; prev = prev.previousElementSibling) {
        const title = clean(ownLegend(prev)?.textContent);
        if (title) return title;
      }
    }
  }
  const hinted = structuralSection(el);
  if (hinted) return hinted;
  const root = el.getRootNode();
  let found = null;
  for (const h of root.querySelectorAll(HEADING_SELECTOR)) {
    if (h.compareDocumentPosition(el) & 4 /* DOCUMENT_POSITION_FOLLOWING */) found = h;
    else break;
  }
  return found ? clean(found.textContent) : root.host ? sectionFor(root.host) : null;
}

function cssPath(el) {
  const parts = [];
  for (let node = el; node && node.nodeType === 1 && parts.length < 6; node = node.parentElement) {
    const same = node.parentElement ? [...node.parentElement.children].filter((c) => c.tagName === node.tagName) : [node];
    parts.unshift(`${node.tagName.toLowerCase()}:nth-of-type(${same.indexOf(node) + 1})`);
  }
  return parts.join(">");
}

function fieldIdFor(el) {
  return el.getAttribute("data-automation-id") || el.getAttribute("name") || el.id || cssPath(el);
}

function kindFor(el) {
  if (el.tagName === "TEXTAREA") return "textarea";
  if (el.tagName === "SELECT") return "select";
  const type = (el.getAttribute("type") || "text").toLowerCase();
  if (type === "radio" || type === "checkbox" || type === "file") return type;
  // Workday search prompts ("School or University": type, Enter, pick a result) behave as comboboxes.
  if (el.getAttribute("role") === "combobox" || el.hasAttribute("list") || el.getAttribute("data-uxi-widget-type") === "selectinput") return "combobox";
  if (type === "email" || type === "tel") return type;
  if (type === "date" || type === "month") return "date";
  return "text";
}

// Portals often flag the field's block instead of the control ("form-group mandatory").
const REQUIRED_CLASS = /(^|[\s_-])(mandatory|required|required-field|is-required)($|[\s_-])/i;
function markedRequired(el) {
  let node = el.parentElement;
  for (let depth = 0; depth < 4 && node && node.tagName !== "FORM"; depth++, node = node.parentElement) {
    if (REQUIRED_CLASS.test(node.className ?? "") || node.getAttribute("data-required") === "true") return true;
  }
  return false;
}

// The question a box answers: the legend of its fieldset or of the field block holding it.
function questionOf(el) {
  for (let box = el.closest('fieldset, [data-automation-id^="formField"], [role="group"]'); box; box = box.parentElement?.closest('fieldset, [data-automation-id^="formField"], [role="group"]')) {
    const legend = box.querySelector("legend");
    if (legend) return clean(legend.textContent) || null;
  }
  return null;
}

function describe(el, kind) {
  const base = {
    fieldId: fieldIdFor(el),
    element: el,
    kind,
    inputType: (el.getAttribute("type") || "").toLowerCase() || null,
    label: labelFor(el),
    name: el.getAttribute("name"),
    // Ids and names often say what the field is ("legalNameSection_firstName"): used when the label says nothing.
    htmlId: el.id || null,
    automationId: el.getAttribute("data-automation-id"),
    // Test hooks some portals name their fields with (Lever, Greenhouse: data-qa="name-input").
    testId: el.getAttribute("data-qa") || el.getAttribute("data-testid") || el.getAttribute("data-test") || null,
    maxLength: el.maxLength > 0 ? el.maxLength : null,
    autocomplete: el.getAttribute("autocomplete"),
    lang: el.closest("[lang]")?.getAttribute("lang") ?? null,
    // A box that is one option of a question asked above it ("business groups you are interested in").
    question: (el.getAttribute("type") || "").toLowerCase() === "checkbox" ? questionOf(el) : null,
    // The page says the value it holds is not valid (or not registered): worth writing again.
    invalid: el.getAttribute("aria-invalid") === "true",
    placeholder: el.getAttribute("placeholder"),
    pattern: el.getAttribute("pattern"),
    options: null,
    optionEls: null,
    required: el.required || el.getAttribute("aria-required") === "true",
    section: sectionFor(el),
    currentValue: null,
  };
  // Readonly pickers can use a tiny required input as their form-validation surrogate.
  if (kind === "combobox") {
    for (let node = el.parentElement, depth = 0; node && depth < 5; node = node.parentElement, depth++) {
      if (node.tagName === "FORM" || node === el.ownerDocument.body) break;
      if (node.querySelectorAll('[role="combobox"]').length > 1) break;
      if (node.querySelector('input[required][aria-hidden="true"]')) { base.required = true; break; }
    }
  }
  // Upload widgets often name the group "Resume/CV" and the input merely "Attach".
  // Only inherit a group's accessible name/required flag when it owns exactly one upload.
  if (kind === "file") {
    const group = el.closest('[role="group"][aria-labelledby], fieldset');
    if (group && group.querySelectorAll('input[type="file"]').length === 1) {
      const root = el.getRootNode();
      const ids = group.getAttribute("aria-labelledby")?.split(/\s+/) ?? [];
      const title = ids.map((id) => root.getElementById?.(id)?.textContent ?? "").join(" ").trim()
        || group.querySelector(":scope > legend")?.textContent;
      if (title && /^(attach|upload|choose file|browse|joindre|parcourir|choisir un fichier)?$/i.test(clean(base.label))) base.label = title;
      if (group.getAttribute("aria-required") === "true" || REQUIRED_MARK.test(squash(title))) base.required = true;
    }
  }
  if (kind === "file" && (!clean(base.label) || GENERIC_FILE_LABEL.test(clean(base.label)))) {
    const q = fileQuestion(el);
    if (q) base.label = q;
  }
  if (REQUIRED_MARK.test(squash(base.label)) || markedRequired(el)) base.required = true;
  const root = el.getRootNode();
  const labels = [...root.querySelectorAll("label[for]")].filter((l) => Boolean(el.id && l.htmlFor === el.id) || Boolean(base.name && l.htmlFor === base.name));
  // Older portals mark only the label (mandatory image/title), never input.required.
  if (labels.some(mandatoryLabel)) base.required = true;
  const phoneGroup = el.closest("fieldset");
  if (/^(country|pays)$/i.test(clean(base.label)) && phoneGroup?.querySelectorAll('input[type="tel"]').length === 1
    && /phone|telephone|téléphone/i.test(`${phoneGroup.className} ${phoneGroup.querySelector("legend")?.textContent ?? ""}`)) {
    base.autocomplete = "tel-country-code";
  }
  base.label = clean(base.label);
  // "Month" inside a fieldset titled "Start Date *": the field is "Start Date (Month)", and its
  // section is the heading above the fieldset.
  const legend = el.closest("fieldset")?.querySelector(":scope > legend");
  if (legend && (DATE_PART.test(base.label) || DATE_PART_NAME.test(base.name ?? ""))) {
    const part = DATE_PART.test(base.label) ? base.label : DATE_PART_NAME.exec(base.name)[1];
    if (REQUIRED_MARK.test(squash(legend.textContent))) base.required = true;
    base.label = `${clean(legend.textContent)} (${part})`;
    base.section = sectionFor(el, { skipLegend: true });
    base.datePartGroup = legend;
  }
  return base;
}

const MONTH_NAMES = /^(jan|feb|fev|fév|mar|apr|avr|may|mai|jun|juin|jul|juil|aug|aou|aoû|sep|oct|nov|dec|déc)/i;
function datePartOfList(el, options) {
  const prompt = squash([...el.options].find(isPlaceholderOption)?.textContent ?? "");
  const named = /^(month|mois|year|annee|année|day|jour)\b/i.exec(prompt)?.[1].toLowerCase();
  if (named) return { mois: "month", annee: "year", "année": "year", jour: "day" }[named] ?? named;
  if (options.length >= 5 && options.every((o) => /^(19|20)\d\d$/.test(o))) return "year";
  if (options.length >= 6 && options.length <= 12 && options.every((o) => MONTH_NAMES.test(o))) return "month";
  return null;
}

function describeSelect(el) {
  const field = describe(el, "select");
  const real = [...el.options].filter((o) => !isPlaceholderOption(o));
  field.options = real.map((o) => clean(o.textContent));
  field.optionEls = real;
  // A list holding one part of a date, labelled by the whole date ("Start Date": month, then year).
  const part = datePartOfList(el, field.options);
  if (part && field.label && !/\b(month|year|day|mois|annee|année|jour)\b/i.test(field.label)) field.label = `${field.label} (${part})`;
  const selected = el.selectedOptions[0];
  field.currentValue = selected && !isPlaceholderOption(selected) ? clean(selected.textContent) : null;
  // Select2 widget: its options may only come from a search (AJAX), see drivers/select2.js.
  field.searchable = Boolean(el.nextElementSibling?.classList?.contains("select2"));
  if (el.multiple) {
    field.multiple = true;
    field.selected = [...el.selectedOptions].filter((o) => !isPlaceholderOption(o)).map((o) => clean(o.textContent));
  }
  return field;
}

// ARIA radio group made of buttons (Oracle "pills": <ul role=radiogroup><button role=radio>).
// Groups of real radio inputs are handled with the inputs.
const ARIA_GROUP = '[role="radiogroup"]';
function describeAriaGroup(group) {
  const radios = [...group.querySelectorAll('[role="radio"]')].filter((r) => r.tagName !== "INPUT");
  const root = group.getRootNode();
  const labelledBy = (group.getAttribute("aria-labelledby") ?? "").split(/\s+/).filter(Boolean).map((id) => root.getElementById?.(id)?.textContent ?? "").join(" ");
  const raw = squash(group.getAttribute("aria-label")) || squash(labelledBy) || neighbourText(group);
  const row = group.closest('.input-row, .form-group, fieldset') ?? group.parentElement;
  const field = {
    fieldId: row?.getAttribute("data-qa") || group.id || cssPath(group),
    element: radios[0],
    kind: "radio",
    inputType: null,
    label: clean(raw),
    name: null,
    htmlId: group.id || null,
    automationId: null,
    autocomplete: null,
    lang: group.closest("[lang]")?.getAttribute("lang") ?? null,
    placeholder: null,
    pattern: null,
    options: radios.map((r) => clean(r.textContent)),
    optionEls: radios,
    elements: radios,
    required: group.getAttribute("aria-required") === "true" || REQUIRED_MARK.test(squash(raw))
      || Boolean(row?.querySelector('[class*="required"]')) || markedRequired(group),
    section: sectionFor(group),
    currentValue: null,
  };
  const checked = radios.filter((r) => r.getAttribute("aria-checked") === "true").map((r) => clean(r.textContent));
  field.currentValue = checked.length ? checked.join(", ") : null;
  return field;
}

// Radios sharing a name, or checkboxes sharing a name ("Check all that apply"): one question, several options.
function describeGroup(inputs, kind) {
  const radios = inputs;
  const first = radios[0];
  const field = describe(first, kind);
  const group = first.closest('fieldset, [role="radiogroup"], [role="group"]');
  const labelledBy = group?.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => first.getRootNode().getElementById?.(id)?.textContent ?? "").join(" ");
  const question = group?.querySelector(":scope > legend, :scope > label[for]");
  const legend = group?.querySelector(":scope > legend")?.textContent || group?.getAttribute("aria-label") || labelledBy || question?.textContent
    || group?.closest("fieldset")?.querySelector(":scope > legend")?.textContent;
  // Without a legend, the question sits above the list of options.
  const container = first.closest("ul, ol") ?? first.parentElement;
  field.label = clean(legend) || clean(neighbourText(container)) || field.label;
  field.fieldId = first.getAttribute("name") || field.fieldId;
  field.options = radios.map((r) => clean(labelFor(r)) || r.value);
  field.optionEls = radios;
  field.elements = radios;
  const checked = field.options.filter((_, i) => radios[i].checked);
  field.currentValue = checked.length ? checked.join(", ") : null;
  const requiredOwner = first.closest('[aria-required="true"]');
  field.required = field.required || radios.some((r) => r.required || r.getAttribute("aria-required") === "true")
    || REQUIRED_MARK.test(squash(legend)) || mandatoryLabel(question)
    || Boolean(question && [...question.querySelectorAll("label")].some(mandatoryLabel))
    || Boolean(group && requiredOwner && group.contains(requiredOwner));
  return field;
}

// Checkboxes can have distinct names but share one explicit question (a fieldset/ARIA group).
// Do not merge groups that also contain text fields, nested questions or repeated identical labels.
function checkboxQuestion(el) {
  // Unnamed business-group boxes retain the existing job-title keyword matching path.
  if (!el.name) return null;
  const group = el.closest('fieldset, [role="group"]');
  if (!group || !group.querySelector(':scope > legend, :scope > label[for]') && !group.hasAttribute("aria-labelledby")) return null;
  const controls = [...group.querySelectorAll(FIELD_SELECTOR)].filter((e) => e.type !== "hidden");
  if (controls.length < 2 || controls.some((e) => e.type !== "checkbox" || e.closest('fieldset, [role="group"]') !== group)) return null;
  if (new Set(controls.map((e) => clean(labelFor(e)))).size < 2) return null;
  return group;
}

// A binary choice may be two toggle buttons plus a hidden implementation checkbox.
// Only Yes/No sibling pairs qualify; buttons capable of submitting a form are excluded.
function binaryButtons(root) {
  const groups = new Set(deepQuery(root, 'button[aria-pressed]').map((b) => b.parentElement));
  return [...groups].map((group) => {
    const buttons = [...group.querySelectorAll('button')];
    if (buttons.length !== 2 || buttons.some((b) => !b.hasAttribute("aria-pressed") || b.disabled || !isVisible(b)
      || (b.type === "submit" && b.form))) return null;
    const words = buttons.map((b) => clean(b.textContent).toLowerCase());
    if (!words.includes("yes") || !words.includes("no")) {
      if (!words.includes("oui") || !words.includes("non")) return null;
    }
    const input = group.querySelector('input[type="checkbox"]');
    const field = describe(input ?? group, "radio");
    if (!field.label) return null;
    const question = input ? [...input.getRootNode().querySelectorAll("label[for]")].find((l) => l.htmlFor === input.name) : null;
    field.required ||= REQUIRED_CLASS.test(question?.className ?? "");
    field.element = buttons[0];
    field.elements = buttons;
    field.optionEls = buttons;
    field.options = buttons.map((b) => clean(b.textContent));
    field.currentValue = buttons.find((b) => b.getAttribute("aria-pressed") === "true")?.textContent.trim() ?? null;
    return { field, input };
  }).filter(Boolean);
}

export function extractFields(root = document) {
  const fields = [];
  const groups = new Map(); // "radio:name" / "checkbox:name" -> inputs, in DOM order
  const binary = binaryButtons(root);
  const binaryInputs = new Set(binary.map((b) => b.input).filter(Boolean));
  for (const el of deepQuery(root, `${FIELD_SELECTOR}, ${EDITABLE_SELECTOR}`)) {
    if (isEditable(el)) {
      // Only the outer editor: its paragraphs are editable too.
      if (el.parentElement?.closest(EDITABLE_SELECTOR) || !isVisible(el)) continue;
      const field = describe(el, "textarea");
      field.currentValue = squash(el.textContent) || null;
      fields.push(field);
      continue;
    }
    const type = (el.getAttribute("type") || "text").toLowerCase();
    // Candidat's own panel (its CV and letter boxes) and report copy are never part of the form.
    if (el.closest("[data-candidat]")) continue;
    if (binaryInputs.has(el)) continue;
    if (el.tagName === "INPUT" && SKIPPED_INPUT_TYPES.has(type)) continue;
    if (el.disabled || el.readOnly && el.getAttribute("role") !== "combobox") continue;
    if (isTechnicalInput(el)) continue;
    // Select2 search inputs implement the select already extracted, not another profile field.
    if (el.classList.contains("select2-search__field")) continue;
    // The text box a list button keeps next to it (Workday): part of the button, not a field.
    if (el.tagName === "INPUT" && el.previousElementSibling?.matches?.('button[aria-haspopup="listbox"]')) continue;
    // The hidden radio inside an option of a custom list (Crédit Agricole): part of that list's opener.
    if (el.getAttribute("aria-hidden") === "true" && el.closest('[role="option"]')) continue;
    // Copies a page keeps for measuring (auto-growing text areas): hidden from assistive tech, never typed in.
    if (el.tagName === "TEXTAREA" && el.closest('[aria-hidden="true"]')) continue;
    // File inputs are often visually hidden but still the real control, so they skip the visibility check.
    if (type !== "file" && !isVisible(el)) continue;

    const checkboxGroup = type === "checkbox" ? checkboxQuestion(el) : null;
    if (type === "radio" || (type === "checkbox" && (el.name || checkboxGroup))) {
      const groupKey = checkboxGroup ?? `${type}:${el.getRootNode() === document ? "" : "shadow:"}${el.name || cssPath(el)}`;
      let group = groups.get(groupKey);
      if (!group) {
        group = Object.assign([], { type });
        groups.set(groupKey, group);
        fields.push(group); // placeholder keeps DOM order, replaced below
      }
      group.push(el);
      continue;
    }
    const kind = kindFor(el);
    if (kind === "select") fields.push(describeSelect(el));
    else {
      const field = describe(el, kind);
      // Legacy suggestion widgets display free text but require a separate catalogue ID.
      // Their full-page selector belongs to the test pilot, not the filling engine.
      const catalogueId = el.classList?.contains("sugInput-input") && el.id ? el.ownerDocument.getElementById(`${el.id}-hidden`) : null;
      if (catalogueId) {
        field.catalogSelection = true;
        field.catalogSelected = Boolean(catalogueId.value && catalogueId.value !== "-1");
      }
      if (kind === "checkbox") field.currentValue = el.checked ? "true" : null;
      else if (kind === "file") field.currentValue = uploadedFileName(el) ?? el.files?.[0]?.name ?? null;
      else if (kind === "combobox") field.currentValue = comboboxValue(el);
      else field.currentValue = field.catalogSelection && !field.catalogSelected ? null : el.value || null;
      fields.push(field);
    }
  }
  // Buttons that open a list (Workday "Select One"): a question with options known once open.
  // Same for a plain element acting as a combobox (Crédit Agricole's "customSelect" div), unless it
  // only wraps a real control (Select2, react-select): that control is already a field.
  for (const button of deepQuery(root, LIST_OPENER)) {
    if (button.disabled || !isVisible(button) || button.closest("header, nav, [role=menubar], [role=toolbar]")) continue;
    if (button.tagName !== "BUTTON" && (button.querySelector(FIELD_SELECTOR) || button.closest(".select2-container"))) continue;
    const field = describe(button, "listbox");
    // "Select One Required" is the button's own text: the question is the field's legend or label.
    if (!field.label || PLACEHOLDER_ONLY.test(field.label.replace(/\s*required$/i, ""))
      || clean(field.label.replace(/\s*required$/i, "")) === clean(button.textContent)) {
      const box = button.closest("fieldset, [data-automation-id^='formField'], .form-group");
      const legend = box?.querySelector("legend, label");
      field.label = clean(legend ? textWithoutControls(legend) : "");
      if (REQUIRED_MARK.test(squash(legend?.textContent ?? "")) || mandatoryLabel(legend)
        || legend && /\brequired$/i.test(button.getAttribute("aria-label") ?? "")) field.required = true;
    }
    if (!field.label) continue;
    const text = clean(button.textContent);
    field.currentValue = !text || PLACEHOLDER_ONLY.test(text) || LIST_PROMPT.test(text) ? null : text;
    fields.push(field);
  }
  for (const group of deepQuery(root, ARIA_GROUP)) {
    if (group.querySelector('input[type="radio"]') || !group.querySelector('[role="radio"]') || !isVisible(group)) continue;
    fields.push(describeAriaGroup(group));
  }
  fields.push(...binary.map((b) => b.field));
  const described = fields.flatMap((f) => {
    if (!Array.isArray(f)) return f;
    // Same name, same label in each block ("I currently work here" once per experience): separate boxes.
    if (f.type === "checkbox" && f.length > 1 && new Set(f.map((el) => clean(labelFor(el)))).size === 1) {
      return f.map((box) => {
        const field = describe(box, "checkbox");
        field.fieldId = box.id || cssPath(box);
        field.currentValue = box.checked ? "true" : null;
        return field;
      });
    }
    if (f.type === "radio") return describeGroup(f, "radio");
    // A lone named checkbox stays a single checkbox (consent, terms): never ticked automatically.
    if (f.length === 1) {
      const field = describe(f[0], "checkbox");
      field.currentValue = f[0].checked ? "true" : null;
      return field;
    }
    return describeGroup(f, "checkboxes");
  });
  // A date split into parts is only set when every part is: a year preselected by the page next to
  // an empty month is a default, not the candidate's answer.
  const dateGroups = new Map();
  for (const f of described) if (f.datePartGroup) dateGroups.set(f.datePartGroup, [...(dateGroups.get(f.datePartGroup) ?? []), f]);
  for (const parts of dateGroups.values()) {
    if (parts.some((p) => p.currentValue === null)) parts.forEach((p) => { p.currentValue = null; });
  }
  // Page order: fields gathered in separate sweeps (list buttons, ARIA groups, boxes split out of
  // a group) go back to where they sit, so the fill runs top to bottom without jumping around.
  const FOLLOWING = 4; // Node.DOCUMENT_POSITION_FOLLOWING
  return described
    .filter((f) => !isParasite(f.element) && !CARD_LABEL.test(f.label ?? ""))
    .map((f, i) => ({ f, i }))
    .sort((a, b) => {
      const x = a.f.element, y = b.f.element;
      if (!x || !y || x === y || x.getRootNode() !== y.getRootNode()) return a.i - b.i;
      return x.compareDocumentPosition(y) & FOLLOWING ? -1 : 1;
    })
    .map(({ f }) => f);
}
