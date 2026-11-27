// Copies text to the clipboard. navigator.clipboard only exists on HTTPS and
// localhost, so a plain-HTTP office address falls back to the older copy command.
export async function copyText(text) {
  if (window.isSecureContext && navigator.clipboard) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.style.position = "fixed";
  field.style.opacity = "0";
  const previousFocus = document.activeElement;
  document.body.appendChild(field);
  field.select();
  const copied = document.execCommand("copy");
  field.remove();
  previousFocus?.focus?.();
  if (!copied) throw new Error("Copy failed.");
}
