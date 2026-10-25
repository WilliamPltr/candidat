// Writes values into fields. Never touches submit buttons: only text-like inputs, textareas,
// selects, radios and boxes are written, and only through the drivers in ./drivers/.
// This file keeps the names the rest of the extension imports.
export { applyEntry } from "./drivers/index.js";
export { fillFile } from "./drivers/file.js";
export { optionSignature, waitForDependents } from "./drivers/native-select.js";
export { typeText } from "./drivers/text.js";
