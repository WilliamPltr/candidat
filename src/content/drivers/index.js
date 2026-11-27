// Widget drivers. Each one knows one kind of widget and answers the same questions:
//   detect(entry)       is this entry for my widget?
//   read(field)         what the page holds now (as the page registered it)
//   options(field)      the choices known without interacting (null when they only appear on use)
//   write(entry, ctx)   act like a person; a truthy result when something was done
//   verify(entry, res)  read back: did the page keep it?
//   retry(entry, res)   (optional) a second way to write, tried once when verify fails
// `applyEntry` picks the driver, writes, verifies, and reports honestly: a value the page did not
// keep is never reported as filled.
import { checkboxDriver, checkboxGroupDriver } from "./checkbox.js";
import { comboboxDriver, comboboxMultiDriver } from "./combobox.js";
import { fileDriver } from "./file.js";
import { listboxDriver } from "./listbox.js";
import { nativeSelectDriver } from "./native-select.js";
import { radioDriver } from "./radio.js";
import { select2Driver } from "./select2.js";
import { textDriver } from "./text.js";
import { normalizeText } from "../../shared/normalize.js";
import { exactStudyChoice } from "../match.js";

// Most specific first: a Select2 list is also a <select>, a multiple prompt is also a combobox.
export const DRIVERS = [
  fileDriver, select2Driver, nativeSelectDriver, comboboxMultiDriver, comboboxDriver,
  listboxDriver, radioDriver, checkboxGroupDriver, checkboxDriver, textDriver,
];

export const driverFor = (entry) => DRIVERS.find((driver) => driver.detect(entry)) ?? textDriver;

async function verified(driver, entry, result) {
  if (!driver.verify) return true;
  try {
    if (await driver.verify(entry, result)) return true;
  } catch (err) {
    // A failed check cannot confirm that the page kept the value. Leave it for review.
    console.warn(`Candidat: ${driver.name} check failed`, err);
    return false;
  }
  if (!driver.retry) return false;
  try {
    const again = await driver.retry(entry, result);
    return Boolean(again) && (await driver.verify(entry, again === true ? result : again));
  } catch (err) {
    console.warn(`Candidat: ${driver.name} retry failed`, err);
    return false;
  }
}

// Applies one plan entry. Returns true when the page kept the value (the text chosen, for a
// combobox), false otherwise. `entry.written`: something was written, kept or not; `entry.unverified`:
// written but not kept (the caller marks it for review and the watch tries again).
export async function applyEntry(entry, documents = null) {
  entry.written = false;
  entry.unverified = false;
  const driver = driverFor(entry);
  entry.driver = driver.name;
  if (driver !== fileDriver && entry.status !== "filled" && entry.status !== "review") return false;
  const result = await driver.write(entry, { documents });
  if (!result) return false;
  entry.written = true;
  if (await verified(driver, entry, result)) {
    const chosen = typeof result === "string" ? result : entry.field.options?.[entry.optionIndex];
    const held = entry.studySubjects ? chosen ?? await driver.read?.(entry.field) : null;
    if (entry.studySubjects && !exactStudyChoice(held ?? "", entry.studySubjects)) {
      entry.status = "review";
      entry.searchStatus = "review";
      entry.note = "field-of-study-equivalence";
    }
    if (/^education\[\d+\]\.(school|jointSchool)$/.test(entry.profileKey ?? "") && /^(other|autre)(?: not listed)?$/.test(normalizeText(chosen ?? ""))) {
      entry.status = "review";
      entry.searchStatus = "review";
      entry.note = "school-not-listed";
    }
    return typeof result === "string" ? result : true;
  }
  entry.unverified = true;
  return false;
}
