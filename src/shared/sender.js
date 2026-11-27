// Who may name the tab to fill. A page of the extension (popup, options) may; a content script
// or a web page may not. Messages from web pages never reach the extension at all (no
// externally_connectable), and a content script reports the URL of its page.
export function fromExtensionPage(senderUrl, extensionBaseUrl) {
  return typeof senderUrl === "string" && typeof extensionBaseUrl === "string" && /^(moz|chrome)-extension:\/\/[^/]+\/$/.test(extensionBaseUrl)
    && senderUrl.startsWith(extensionBaseUrl);
}
