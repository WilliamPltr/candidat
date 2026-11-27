// Driver: <input type="file">. A stored document (base64) is put in as if chosen by hand.
import { fire, win, waitUntil } from "./events.js";
import { uploadReceiptControl, uploadedFileName } from "../upload-state.js";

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
  read: (field) => uploadedFileName(field.element) ?? field.element.files?.[0]?.name ?? null,
  options: () => null,

  async write(entry, { documents } = {}) {
    const doc = entry.document && documents?.[entry.document];
    if (!doc) return false;
    const receipt = uploadReceiptControl(entry.field.element);
    const previous = receipt?.value ?? "";
    const written = fillFile(entry.field.element, doc);
    return receipt ? { previous, name: doc.name } : written;
  },

  // Plain inputs retain FileList; processed widgets need a new matching remote receipt.
  async verify(entry, result) {
    if (result && typeof result === "object") return waitUntil(() => uploadReceiptControl(entry.field.element)?.value !== result.previous
      && uploadedFileName(entry.field.element) === result.name, 3000);
    return true;
  },
};
