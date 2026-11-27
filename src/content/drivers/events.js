// Low-level helpers shared by every widget driver: events built and sent the way a page's own code
// sees them, focus handling, waiting. Nothing here knows about a particular widget.

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export const KEY_DELAY_MS = 4;

// The pause between two keys, like a person typing. In a hidden tab nobody sees it and its timers
// run once a second: no pause there.
export const pace = (el) => (el.ownerDocument.hidden ? Promise.resolve() : sleep(KEY_DELAY_MS));

export function win(el) {
  return el.ownerDocument.defaultView;
}

// Re-renders can replace a control. An absent replacement is not a verified value.
export const liveElement = (el) => el?.isConnected ? el : (el?.id ? el.ownerDocument.getElementById(el.id) : null);

// Firefox content scripts see the page through Xray wrappers: values set and events built from
// here do not always reach the page's own code as a person's would (Workday's React kept its
// fields empty). Both are done in the page's realm when it is reachable (wrappedJSObject).
export const pageOf = (el) => win(el).wrappedJSObject ?? null;
export const unwrap = (el) => el.wrappedJSObject ?? el;

export function makeEvent(el, ctorName, type, init) {
  const page = pageOf(el);
  if (page && typeof page[ctorName] === "function") {
    return new page[ctorName](type, typeof cloneInto === "function" ? cloneInto(init, win(el)) : init);
  }
  const Ctor = win(el)[ctorName] ?? win(el).Event;
  return new Ctor(type, init);
}

export const dispatch = (el, event) => unwrap(el).dispatchEvent(event);

// Use the native setter, otherwise React/Angular ignore the new value.
export function setNativeValue(el, value) {
  const page = pageOf(el);
  const w = page ?? win(el);
  const proto = el.tagName === "TEXTAREA" ? w.HTMLTextAreaElement.prototype
    : el.tagName === "SELECT" ? w.HTMLSelectElement.prototype
    : w.HTMLInputElement.prototype;
  const setter = (page ? page.Object : Object).getOwnPropertyDescriptor(proto, "value").set;
  setter.call(unwrap(el), value);
}

export function fire(el, type) {
  dispatch(el, makeEvent(el, "Event", type, { bubbles: true }));
}

export function key(el, type, char) {
  const special = char === "Enter" ? { code: "Enter", keyCode: 13, which: 13 }
    : char === "Escape" ? { code: "Escape", keyCode: 27, which: 27 } : {};
  dispatch(el, makeEvent(el, "KeyboardEvent", type, { key: char, bubbles: true, cancelable: true, ...special }));
}

export function inputEvent(el, type, data, inputType) {
  dispatch(el, makeEvent(el, "InputEvent", type, { data, inputType, bubbles: true, cancelable: type === "beforeinput" }));
}

export function mouse(el, type) {
  dispatch(el, makeEvent(el, "MouseEvent", type, { bubbles: true, cancelable: true, button: 0, buttons: type === "mousedown" ? 1 : 0 }));
}

// Enters the field like a person clicking into it. Without focus on the page (the popup has it),
// focus() fires nothing there, and widgets that act on the focused element (Workday's lists of
// boxes) ignore the click that follows: the events are then sent explicitly. `force`: sent even
// when the page has the focus (a second attempt after a write the page did not keep).
export function enter(el, { force = false } = {}) {
  el.focus?.();
  if (!force && (el.ownerDocument.hasFocus?.() ?? true)) return;
  dispatch(el, makeEvent(el, "FocusEvent", "focusin", { bubbles: true }));
  dispatch(el, makeEvent(el, "FocusEvent", "focus", {}));
}

// Leaves the field like a person moving on: a real blur, so focusout handlers and validation run.
// While the extension's popup has the focus the page gets no focus events at all, and portals
// that save a field on blur (Workday) keep it empty: the events are then sent explicitly.
export function leave(el, { force = false } = {}) {
  const hadFocus = el.ownerDocument.hasFocus?.() ?? true;
  const wasActive = el.getRootNode().activeElement === el;
  if (typeof el.blur === "function") el.blur();
  if (hadFocus && wasActive && !force) return;
  dispatch(el, makeEvent(el, "FocusEvent", "focusout", { bubbles: true }));
  dispatch(el, makeEvent(el, "FocusEvent", "blur", {}));
}

export async function waitUntil(check, timeoutMs, pollMs = 80) {
  for (let waited = 0; waited < timeoutMs; waited += pollMs) {
    if (check()) return true;
    await sleep(pollMs);
  }
  return check();
}

// "  Paris " and "paris" are the same answer; a page may also reformat what it was given.
export const loose = (text) => String(text ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
