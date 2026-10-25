// Turns the DOM into FieldDescriptor[] (see ARCHITECTURE.md). Walks open shadow roots.

const SKIPPED_INPUT_TYPES = new Set(["hidden", "submit", "button", "image", "reset"]);
const FIELD_SELECTOR = "input, textarea, select";
// Rich-text editors (cover letters, open questions): filled like a textarea.
const EDITABLE_SELECTOR = '[contenteditable=""], [contenteditable="true"], [contenteditable="plaintext-only"]';
export const isEditable = (el) => el.matches?.(EDITABLE_SELECTOR) ?? false;
// Another visible control: ends the search for a label. Hidden inputs carry no text, they do not count.
const OTHER_FIELD = 'input:not([type="hidden"]), textarea, select';
const holdsField = (node) => node.matches(OTHER_FIELD) || Boolean(node.querySelector(OTHER_FIELD));
// Section titles. Legends only count for the fields inside their fieldset (see sectionFor).
const HEADING_SELECTOR = "h1, h2, h3, h4";

const squash = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const REQUIRED_MARK = /\s*[*\u2731]+\s*$/;
// Select2 and similar widgets print their placeholder inside the label ("Langue 1 Sélectionner une option").
const PLACEHOLDER_TAIL = /\s*(s[ée]lectionner une option|select an option|choose an option|please select|choose one\.*)\s*$/i;
// The text of a list button before anything is chosen.
const PLACEHOLDER_ONLY = /^(select( one)?|choose( one)?|s[ée]lectionner( une option)?|choisir|--+|please select)\W*$/i;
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
function neighbourText(start, maxDepth = 4) {
  let node = start;
  for (let depth = 0; depth < maxDepth && node; depth++, node = node.parentElement) {
    let prev = node.previousElementSibling;
    while (prev) {
      if (holdsField(prev)) return "";
      const t = textWithoutControls(prev);
      if (t && t.length <= 300) return t;
      prev = prev.previousElementSibling;
    }
  }
  return "";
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
function deepQuery(root, selector) {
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
  const rects = el.getClientRects?.() ?? [];
  if (rects.length && (rects[0].width < 2 || rects[0].height < 2)) return true;
  return el.ownerDocument.defaultView?.getComputedStyle?.(el).opacity === "0";
}

export function isVisible(el) {
  if (typeof el.checkVisibility === "function") return el.checkVisibility({ visibilityProperty: true });
  return true;
}

// Text of an element without the form controls it contains (a wrapping <label> includes its own input).
function textWithoutControls(node) {
  const copy = node.cloneNode(true);
  // Widgets drawn over a <select> (Select2) print the current choice or a placeholder: not label text.
  // Icons carry a fallback text ("SVGs not supported by this browser"): not label text either.
  copy.querySelectorAll(`${FIELD_SELECTOR}, script, style, svg, .select2-container, .select2`).forEach((n) => n.remove());
  return squash(copy.textContent);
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
  const wrapping = el.closest("label");
  if (wrapping) {
    const t = textWithoutControls(wrapping);
    if (t) return t;
  }
  const aria = squash(el.getAttribute("aria-label"));
  if (aria) return aria;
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
  const legend = skipLegend ? null : el.closest("fieldset")?.querySelector(":scope > legend");
  if (legend) return clean(legend.textContent);
  const hinted = structuralSection(el);
  if (hinted) return hinted;
  const root = el.getRootNode();
  let found = null;
  for (const h of root.querySelectorAll(HEADING_SELECTOR)) {
    if (h.compareDocumentPosition(el) & 4 /* DOCUMENT_POSITION_FOLLOWING */) found = h;
    else break;
  }
  return found ? clean(found.textContent) : null;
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
  if (REQUIRED_MARK.test(squash(base.label)) || markedRequired(el)) base.required = true;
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

function describeSelect(el) {
  const field = describe(el, "select");
  const real = [...el.options].filter((o) => o.value !== "" && !o.disabled);
  field.options = real.map((o) => clean(o.textContent));
  field.optionEls = real;
  const selected = el.selectedOptions[0];
  field.currentValue = selected && selected.value !== "" ? clean(selected.textContent) : null;
  // Select2 widget: its options may only come from a search (AJAX), see drivers/select2.js.
  field.searchable = Boolean(el.nextElementSibling?.classList?.contains("select2"));
  if (el.multiple) {
    field.multiple = true;
    field.selected = [...el.selectedOptions].map((o) => clean(o.textContent));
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
  const row = group.closest('[class*="input-row"], .form-group, fieldset') ?? group.parentElement;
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
  const group = first.closest('fieldset, [role="radiogroup"]');
  const labelledBy = group?.getAttribute("aria-labelledby")?.split(/\s+/).map((id) => first.getRootNode().getElementById?.(id)?.textContent ?? "").join(" ");
  const legend = group?.querySelector(":scope > legend")?.textContent || group?.getAttribute("aria-label") || labelledBy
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
  field.required = radios.some((r) => r.required);
  return field;
}

export function extractFields(root = document) {
  const fields = [];
  const groups = new Map(); // "radio:name" / "checkbox:name" -> inputs, in DOM order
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
    if (el.tagName === "INPUT" && SKIPPED_INPUT_TYPES.has(type)) continue;
    if (el.disabled || el.readOnly) continue;
    if (isTechnicalInput(el)) continue;
    // The text box a list button keeps next to it (Workday): part of the button, not a field.
    if (el.tagName === "INPUT" && el.previousElementSibling?.matches?.('button[aria-haspopup="listbox"]')) continue;
    // Copies a page keeps for measuring (auto-growing text areas): hidden from assistive tech, never typed in.
    if (el.tagName === "TEXTAREA" && el.closest('[aria-hidden="true"]')) continue;
    // File inputs are often visually hidden but still the real control, so they skip the visibility check.
    if (type !== "file" && !isVisible(el)) continue;

    if (type === "radio" || (type === "checkbox" && el.name)) {
      const groupKey = `${type}:${el.getRootNode() === document ? "" : "shadow:"}${el.name || cssPath(el)}`;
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
      if (kind === "checkbox") field.currentValue = el.checked ? "true" : null;
      else if (kind === "file") field.currentValue = el.files?.[0]?.name ?? null;
      else if (el.getAttribute("data-uxi-widget-type") === "selectinput") {
        // The prompt's value is the chosen item, not the text left in its search box.
        const chosen = [...(el.closest('[data-automation-id="multiSelectContainer"]')?.querySelectorAll('[data-automation-id="selectedItem"]') ?? [])];
        field.currentValue = chosen.map((c) => clean(c.textContent)).filter(Boolean).join(", ") || null;
      } else field.currentValue = el.value ? el.value : null;
      fields.push(field);
    }
  }
  // Buttons that open a list (Workday "Select One"): a question with options known once open.
  for (const button of deepQuery(root, 'button[aria-haspopup="listbox"]')) {
    if (button.disabled || !isVisible(button) || button.closest("header, nav, [role=menubar], [role=toolbar]")) continue;
    const field = describe(button, "listbox");
    // "Select One Required" is the button's own text: the question is the field's legend or label.
    if (!field.label || PLACEHOLDER_ONLY.test(field.label.replace(/\s*required$/i, ""))) {
      const box = button.closest("fieldset, [data-automation-id^='formField'], .form-group");
      const legend = box?.querySelector("legend, label");
      field.label = clean(legend?.textContent ?? "");
      if (REQUIRED_MARK.test(squash(legend?.textContent ?? ""))) field.required = true;
    }
    if (!field.label) continue;
    const text = clean(button.textContent);
    field.currentValue = !text || PLACEHOLDER_ONLY.test(text) ? null : text;
    fields.push(field);
  }
  for (const group of deepQuery(root, ARIA_GROUP)) {
    if (group.querySelector('input[type="radio"]') || !group.querySelector('[role="radio"]') || !isVisible(group)) continue;
    fields.push(describeAriaGroup(group));
  }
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
    .map((f, i) => ({ f, i }))
    .sort((a, b) => {
      const x = a.f.element, y = b.f.element;
      if (!x || !y || x === y || x.getRootNode() !== y.getRootNode()) return a.i - b.i;
      return x.compareDocumentPosition(y) & FOLLOWING ? -1 : 1;
    })
    .map(({ f }) => f);
}
