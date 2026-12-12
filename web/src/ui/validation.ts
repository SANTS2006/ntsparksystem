/** App-wide custom validation. Replaces the browser's native bubbles: every invalid field gets an inline message, aria-invalid, and the first one is focused. */
const msg = (el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement): string => {
  const v = el.validity, label = (el.getAttribute("aria-label") || el.closest("label")?.textContent || el.getAttribute("placeholder") || "This field").replace(/\*/g, "").trim();
  if (v.valueMissing) return el.type === "checkbox" ? "Please tick this box to continue" : el.tagName === "SELECT" ? "Please choose an option" : "This field is required";
  if (v.typeMismatch) return el.type === "email" ? "Enter a valid email address, e.g. name@example.com" : el.type === "url" ? "Enter a valid web address" : "Enter a valid value";
  if (v.tooShort) return `Use at least ${(el as HTMLInputElement).minLength} characters (now ${el.value.length})`;
  if (v.tooLong) return `Use at most ${(el as HTMLInputElement).maxLength} characters`;
  if (v.patternMismatch) return el.getAttribute("title") || (el.getAttribute("inputmode") === "numeric" ? "Digits only, in the required length" : "Use the requested format");
  if (v.rangeUnderflow) return `Value must be ${(el as HTMLInputElement).min} or later/higher`;
  if (v.rangeOverflow) return `Value must be ${(el as HTMLInputElement).max} or earlier/lower`;
  if (v.stepMismatch || v.badInput) return "Enter a valid number";
  return `${label}: invalid value`;
};
const hostOf = (el: Element): Element => { const p = el.parentElement; return p && p.matches("div.relative") && p.querySelectorAll("input,select,textarea").length === 1 ? p : el; };
const slot = (el: Element) => { let n = el.nextElementSibling; if (n?.classList.contains("field-error")) return n as HTMLElement; const host = hostOf(el); const p = document.createElement("p"); p.className = "field-error"; p.setAttribute("role", "alert"); host.insertAdjacentElement("afterend", p); return p; };
const clear = (el: Element) => { el.removeAttribute("aria-invalid"); const host = hostOf(el); [el.nextElementSibling, host.nextElementSibling].forEach((n) => n?.classList.contains("field-error") && n.remove()); };
export function initValidation() {
  document.addEventListener("invalid", (e) => {
    const el = e.target as HTMLInputElement; e.preventDefault();
    if (el.getAttribute("aria-describedby")?.endsWith("-err")) return; // a kit field already renders its own message
    clear(el); el.setAttribute("aria-invalid", "true"); slot(el).textContent = msg(el);
    const first = el.form?.querySelector<HTMLElement>(":invalid"); if (first === el) el.focus({ preventScroll: false });
  }, true);
  const ok = (e: Event) => { const el = e.target as HTMLInputElement; if (el?.getAttribute?.("aria-invalid") === "true" && el.validity?.valid) clear(el); };
  document.addEventListener("input", ok, true); document.addEventListener("change", ok, true);
  // live check once a field has been left (blur), so errors appear without waiting for submit
  document.addEventListener("focusout", (e) => { const el = e.target as HTMLInputElement; if (!el?.matches?.("input:not([type=checkbox]):not([type=radio]):not([type=file]):not([type=search]), textarea") || !el.value || el.closest(".glass-skip")) return; if (!el.validity.valid) { clear(el); el.setAttribute("aria-invalid", "true"); slot(el).textContent = msg(el); } }, true);
}
