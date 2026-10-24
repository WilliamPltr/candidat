// Turns the DOM into FieldDescriptor[] (see ARCHITECTURE.md). Walks open shadow roots.

const SKIPPED_INPUT_TYPES = new Set(["hidden", "submit", "button", "image", "reset"]);
const FIELD_SELECTOR = "input, textarea, select";
// Section titles. Legends only count for the fields inside their fieldset (see sectionFor).
const HEADING_SELECTOR = "h1, h2, h3, h4";

const squash = (text) => String(text ?? "").replace(/\s+/g, " ").trim();
const REQUIRED_MARK = /\s*[*\u2731]+\s*$/;
const clean = (text) => squash(text).replace(REQUIRED_MARK, "").trim();

// Part of a date split into several controls ("Start Date": Month / Year).
const DATE_PART = /^(month|year|day|mois|annee|année|jour|mm|yyyy|aaaa|dd|jj)$/i;
const DATE_PART_NAME = /--?(month|year|day)$/i;

// Placeholders that say nothing about the field ("Type your response", "Select...").
const GENERIC_PLACEHOLDER = /^(type (your|a) (response|answer)|type here|enter text|select\W*|choose\W*|search\W*|please select\W*)$/i;

// Closest text block before the node (or before one of its ancestors): typically the question
// printed above a control that has no <label>. Long text is allowed because questions can be long.
function neighbourText(start, maxDepth = 4) {
  let node = start;
  for (let depth = 0; depth < maxDepth && node; depth++, node = node.parentElement) {
    let prev = node.previousElementSibling;
    while (prev) {
      const t = textWithoutControls(prev);
      if (t && t.length <= 300) return t;
      prev = prev.previousElementSibling;
    }
  }
  return "";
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

export function isVisible(el) {
  if (typeof el.checkVisibility === "function") return el.checkVisibility({ visibilityProperty: true });
  return true;
}

// Text of an element without the form controls it contains (a wrapping <label> includes its own input).
function textWithoutControls(node) {
  const copy = node.cloneNode(true);
  copy.querySelectorAll(`${FIELD_SELECTOR}, script, style`).forEach((n) => n.remove());
  return squash(copy.textContent);
}

function labelFor(el) {
  const root = el.getRootNode();
  if (el.id) {
    const byFor = [...root.querySelectorAll("label")].find((l) => l.htmlFor === el.id);
    if (byFor) return textWithoutControls(byFor);
  }
  const wrapping = el.closest("label");
  if (wrapping) {
    const t = textWithoutControls(wrapping);
    if (t) return t;
  }
  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const t = squash(labelledBy.split(/\s+/).map((id) => root.getElementById?.(id)?.textContent ?? "").join(" "));
    if (t) return t;
  }
  const aria = squash(el.getAttribute("aria-label"));
  if (aria) return aria;
  const neighbour = neighbourText(el);
  if (neighbour) return neighbour;
  const placeholder = clean(el.getAttribute("placeholder"));
  if (placeholder && !GENERIC_PLACEHOLDER.test(placeholder)) return placeholder;
  return clean(el.getAttribute("title"));
}

// Title of the section: enclosing fieldset legend, else nearest heading before the field in DOM order.
function sectionFor(el, { skipLegend = false } = {}) {
  const legend = skipLegend ? null : el.closest("fieldset")?.querySelector(":scope > legend");
  if (legend) return clean(legend.textContent);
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
  if (el.getAttribute("role") === "combobox" || el.hasAttribute("list")) return "combobox";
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

function describe(el, kind) {
  const base = {
    fieldId: fieldIdFor(el),
    element: el,
    kind,
    inputType: (el.getAttribute("type") || "").toLowerCase() || null,
    label: labelFor(el),
    name: el.getAttribute("name"),
    autocomplete: el.getAttribute("autocomplete"),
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
  return field;
}

// Radios sharing a name, or checkboxes sharing a name ("Check all that apply"): one question, several options.
function describeGroup(inputs, kind) {
  const radios = inputs;
  const first = radios[0];
  const field = describe(first, kind);
  const group = first.closest('fieldset, [role="radiogroup"]');
  const legend = group?.querySelector(":scope > legend")?.textContent || group?.getAttribute("aria-label");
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
  for (const el of deepQuery(root, FIELD_SELECTOR)) {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    if (el.tagName === "INPUT" && SKIPPED_INPUT_TYPES.has(type)) continue;
    if (el.disabled || el.readOnly) continue;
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
      else field.currentValue = el.value ? el.value : null;
      fields.push(field);
    }
  }
  const described = fields.map((f) => {
    if (!Array.isArray(f)) return f;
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
  return described;
}
