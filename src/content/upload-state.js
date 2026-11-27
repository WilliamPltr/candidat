// Some upload widgets clear FileList after creating a server-side attachment. A filename
// alone is not a receipt: require the widget's URL field and its matching preview together.
export function uploadReceiptControl(input) {
  const widget=input.closest('[data-controller~="forms--inputs--upload"]');
  if(!widget||input.multiple||widget.querySelectorAll('input[type=file]').length!==1)return null;
  return widget.querySelector('[data-forms--inputs--upload-preview-target="urlInput"]');
}

export function uploadedFileName(input) {
  const receipt=uploadReceiptControl(input);
  if(!/^https?:\/\//i.test(receipt?.value ?? ''))return null;
  const widget=input.closest('[data-controller~="forms--inputs--upload"]');
  const deleted=widget.querySelector('[data-forms--inputs--upload-preview-target="deleteInput"]');
  if(/^(true|1)$/i.test(deleted?.value ?? ''))return null;
  return widget.querySelector('[data-forms--inputs--upload-preview-target="name"]')?.textContent.trim() || null;
}
