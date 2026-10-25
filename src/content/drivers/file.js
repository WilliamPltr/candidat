// Driver: <input type="file">. A stored document (base64) is put in as if chosen by hand.
import { fire, win } from "./events.js";

// Returns false when the page refuses it (the user then attaches it by hand).
export function fillFile(el, doc) {
  const w = win(el);
  try {
    const binary = atob(doc.data);
    let bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    // Firefox content scripts: hand the bytes to the page's compartment before building the File.
    if (typeof cloneInto === "function") bytes = cloneInto(bytes, w);
    const file = new w.File([bytes], doc.name, { type: doc.type || "application/pdf" });
    const transfer = new w.DataTransfer();
    transfer.items.add(file);
    el.files = transfer.files;
    fire(el, "input");
    fire(el, "change");
    return el.files?.length === 1 && el.files[0].name === doc.name;
  } catch (err) {
    console.warn("Candidat: file upload refused", err);
    return false;
  }
}

export const fileDriver = {
  name: "file",
  detect: (entry) => entry.field.kind === "file",
  read: (field) => field.element.files?.[0]?.name ?? null,
  options: () => null,

  async write(entry, { documents } = {}) {
    return Boolean(entry.document && documents?.[entry.document] && fillFile(entry.field.element, documents[entry.document]));
  },

  // fillFile already reads the file back from the input (a name that matches).
  async verify() {
    return true;
  },
};
