// Only a page of the extension may name the tab to fill (the development trigger).
import { test } from "node:test";
import assert from "node:assert/strict";
import { fromExtensionPage } from "../src/shared/sender.js";

for (const scheme of ["moz-extension", "chrome-extension"]) {
test(`${scheme}: an extension page may name the tab, a web page or a content script may not`, () => {
  const base = `${scheme}://0d870701-0805-4e05-b49c-eb34ef58ed02/`;
  assert.equal(fromExtensionPage(`${base}src/options/options.html`, base), true);
  assert.equal(fromExtensionPage(`${base}src/popup/popup.html`, base), true);
  assert.equal(fromExtensionPage("https://evil.example/apply", base), false, "a content script reports its page's address");
  assert.equal(fromExtensionPage("moz-extension://other-extension-id/page.html", base), false);
  assert.equal(fromExtensionPage(undefined, base), false);
  assert.equal(fromExtensionPage(`${base}src/options/options.html`, "https://evil.example/"), false, "the base must be an extension's own");
  assert.equal(fromExtensionPage(`${base}src/options/options.html`, base.slice(0, -1)), false, "a partial origin is not an extension base");
});
}
