// Field highlights by status. Uses outline only, so the site's layout never changes.
// The "À vérifier" tag lives in a Shadow DOM host so page styles cannot touch it.

const COLORS = { filled: "#7DBA00", ai: "#7A3FA8", review: "#F28C00", unknown: "#E8336D" };
const HOST_ID = "candidat-marks-host";

const saved = new Map(); // element -> { outline, outlineOffset }
const tags = new Map();  // element -> tag node

function targets(field) {
  return field.elements ?? [field.element];
}

function getTagLayer() {
  const doc = document;
  let host = doc.getElementById(HOST_ID);
  if (!host) {
    host = doc.createElement("div");
    host.id = HOST_ID;
    host.style.cssText = "all: initial; position: absolute; top: 0; left: 0; width: 0; height: 0; z-index: 2147483647;";
    host.attachShadow({ mode: "open" });
    doc.documentElement.append(host);
  }
  return host.shadowRoot;
}

// Small label at the top right of the field. White text on strawberry, black on tangerine (docs/design.md).
function addTag(el, text, background, color) {
  const rect = el.getBoundingClientRect();
  const tag = document.createElement("span");
  tag.textContent = text;
  tag.style.cssText = [
    "all: initial", "position: absolute", `background: ${background}`, `color: ${color}`, "border: 1px solid #000",
    "font: 11px/14px 'Pixelify Sans', Geneva, Verdana, sans-serif", "padding: 0 4px", "pointer-events: none",
    `left: ${Math.max(0, rect.right + window.scrollX - 8 * text.length)}px`, `top: ${Math.max(0, rect.top + window.scrollY - 9)}px`,
  ].join(";");
  getTagLayer().append(tag);
  tags.set(el, tag);
}

export function markField(field, status) {
  const color = COLORS[status];
  if (!color) return;
  for (const el of targets(field)) {
    if (!saved.has(el)) saved.set(el, { outline: el.style.outline, outlineOffset: el.style.outlineOffset });
    el.style.outline = `2px ${status === "unknown" ? "dashed" : "solid"} ${color}`;
    el.style.outlineOffset = "1px";
  }
  if (status === "review") addTag(field.element, "À vérifier", COLORS.review, "#000");
  if (status === "ai") addTag(field.element, "IA · à vérifier", COLORS.ai, "#fff");
  // Required fields left empty are the ones that block the application: make them stand out.
  if (status === "unknown" && field.required) addTag(field.element, "À compléter", COLORS.unknown, "#fff");
}

// Removes the marks of one field (for example a field the page hid after an answer).
export function unmarkField(field) {
  for (const el of targets(field)) {
    const previous = saved.get(el);
    if (previous) {
      el.style.outline = previous.outline;
      el.style.outlineOffset = previous.outlineOffset;
      saved.delete(el);
    }
    tags.get(el)?.remove();
    tags.delete(el);
  }
}

export function clearMarks() {
  tags.clear();
  for (const [el, previous] of saved) {
    el.style.outline = previous.outline;
    el.style.outlineOffset = previous.outlineOffset;
  }
  saved.clear();
  document.getElementById(HOST_ID)?.remove();
}
