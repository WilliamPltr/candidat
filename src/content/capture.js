// Serializes the current page into a sanitized HTML snapshot for fixtures/.
// Goal: keep the form structure (labels, names, options, shadow DOM), drop everything personal or heavy:
// scripts, styles, typed values, hidden tokens, our own highlights.

const DROP = "script, noscript, style, link[rel='stylesheet'], link[rel='preload'], iframe, #candidat-marks-host, #candidat-eligibility-host";

// Copies the open shadow roots of `original` into `clone` as <template shadowrootmode="open">,
// so the snapshot keeps the structure that outerHTML alone would lose.
function inlineShadowRoots(original, clone) {
  const originals = original.querySelectorAll("*");
  const clones = clone.querySelectorAll("*");
  originals.forEach((el, i) => {
    if (!el.shadowRoot) return;
    const template = clone.ownerDocument.createElement("template");
    template.setAttribute("shadowrootmode", "open");
    const content = clone.ownerDocument.createDocumentFragment();
    for (const child of el.shadowRoot.childNodes) content.append(child.cloneNode(true));
    inlineShadowRoots(el.shadowRoot, content);
    template.content.append(content);
    clones[i].append(template);
  });
}

function sanitize(root) {
  root.querySelectorAll(DROP).forEach((n) => n.remove());
  for (const svg of root.querySelectorAll("svg")) svg.replaceChildren();
  for (const el of root.querySelectorAll("input")) {
    const type = (el.getAttribute("type") || "text").toLowerCase();
    // Radio/checkbox values describe the options, everything else may hold personal data or tokens.
    if (type !== "radio" && type !== "checkbox") el.removeAttribute("value");
    el.removeAttribute("checked");
  }
  for (const el of root.querySelectorAll("textarea")) el.textContent = "";
  for (const el of root.querySelectorAll("[style]")) {
    el.style.removeProperty("outline");
    el.style.removeProperty("outline-offset");
    if (!el.getAttribute("style")?.trim()) el.removeAttribute("style");
  }
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_COMMENT);
  const comments = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach((c) => c.remove());
}

// `fillReport` (optional): summary of the last fill, stored as JSON in the snapshot.
export function capturePage(fillReport = null) {
  const clone = document.documentElement.cloneNode(true);
  inlineShadowRoots(document.documentElement, clone);
  sanitize(clone);
  if (fillReport) {
    const script = clone.ownerDocument.createElement("script");
    script.type = "application/json";
    script.id = "candidat-fill-report";
    script.textContent = JSON.stringify(fillReport).replace(/</g, "\\u003c");
    clone.querySelector("body")?.append(script);
  }
  const { origin, pathname } = location; // no query string or hash: they can hold tokens
  const html = `<!-- candidat snapshot of ${origin}${pathname} -->\n<!doctype html>\n${clone.outerHTML}`;
  return { html, url: `${origin}${pathname}`, host: location.hostname, title: document.title };
}
