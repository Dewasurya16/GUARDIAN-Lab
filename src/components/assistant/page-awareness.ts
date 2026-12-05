import { CONTROL_DENY_LABEL } from "@/features/assistant/catalog";

/**
 * Browser-side "awareness" for the voice assistant: a bounded snapshot of what the user sees
 * (page, headings, form fields with values, run buttons, other controls, short visible text) and
 * helpers to fill/dictate into fields and press buttons.
 *
 * Buttons:
 *  - data-assistant-action="run"  → analysis buttons (always confirmed by voice).
 *  - tabs / toggles (role=tab, aria-pressed, aria-expanded) and data-assistant-action="ui" → pressed directly.
 *  - any other visible button → pressed only after a spoken "ya".
 *  - labels matching DENY_LABEL or inside [data-assistant="off"] are never exposed or pressed.
 */
export interface PageSnapshot {
  path: string; title: string; headings: string[]; text: string;
  fields: { id: string; label: string; type: string; value: string; options?: string[] }[];
  actions: { id: string; label: string; disabled: boolean }[];
  controls: { id: string; label: string; kind: ControlKind }[];
  /** Field currently receiving dictation, if any. */
  focus: string | null;
}
export type ControlKind = "ui" | "confirm";
export interface FieldInfo { id: string; label: string; type: string }

const PANEL = "[data-assistant-panel]";
const OFF = '[data-assistant="off"]';
/** Areas whose content never enters the snapshot at all (text, fields, buttons), e.g. leaked-data results. */
export const PRIVATE_SELECTOR = "[data-assistant-private]";
const SKIP_TYPES = new Set(["password", "hidden", "file", "submit", "button", "reset", "image"]);
const SKIP_AUTOCOMPLETE = new Set(["current-password", "new-password", "one-time-code", "cc-number", "cc-csc", "cc-exp"]);
/** Never pressed by voice, whatever the page says. */
export const DENY_LABEL = CONTROL_DENY_LABEL;
let counter = 0;
const text = (v: string | null | undefined, n: number) => (v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const visible = (el: Element) => el.getClientRects().length > 0 && !el.closest(PANEL) && !el.closest("[hidden]") && !el.closest(PRIVATE_SELECTOR);

/**
 * The page text without the private blocks. Fails closed: when a block cannot be cut out verbatim, no
 * page text is returned at all rather than some of the private text.
 */
export function stripPrivateText(body: string, privateTexts: string[]): string {
  let result = body;
  for (const raw of privateTexts) {
    const block = raw.trim();
    if (!block) continue;
    if (!result.includes(block)) return "";
    result = result.split(block).join(" ");
  }
  return result;
}
const idOf = (el: HTMLElement, prefix: string) => (el.dataset.assistantId ||= `${prefix}${++counter}`);
const root = (): HTMLElement => document.querySelector("main") ?? document.body;
const byId = <T extends Element>(id: string) => document.querySelector<T>(`[data-assistant-id="${CSS.escape(id)}"]`);

type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

function labelOf(el: Field): string {
  const aria = el.getAttribute("aria-label");
  if (aria) return text(aria, 100);
  if (el.id) { const l = document.querySelector(`label[for="${CSS.escape(el.id)}"]`); if (l) return text(l.textContent, 100); }
  const wrapping = el.closest("label");
  if (wrapping) return text(wrapping.textContent, 100);
  return text(("placeholder" in el ? el.placeholder : "") || el.name, 100) || "kolom tanpa label";
}

/** Fields the assistant may read, fill and dictate into (never passwords, OTP, card numbers or files). */
export function isEligibleField(el: Element | null): el is Field {
  if (!(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement)) return false;
  if (!visible(el) || el.disabled || el.closest(OFF)) return false;
  if (el instanceof HTMLInputElement && SKIP_TYPES.has(el.type)) return false;
  if ("readOnly" in el && el.readOnly) return false;
  return !SKIP_AUTOCOMPLETE.has((el.getAttribute("autocomplete") ?? "").toLowerCase());
}
const fieldType = (el: Field) => el instanceof HTMLSelectElement ? "select" : el instanceof HTMLTextAreaElement ? "textarea" : el.type;
export const fieldInfo = (el: Field): FieldInfo => ({ id: idOf(el, "f"), label: labelOf(el), type: fieldType(el) });
const allFields = () => Array.from(root().querySelectorAll("input, textarea, select")).filter(isEligibleField);

function controlLabel(el: HTMLElement): string {
  return text(el.dataset.assistantLabel || el.getAttribute("aria-label") || el.textContent || el.getAttribute("title"), 80);
}
/** Classify a button live (also re-checked right before pressing). */
export function controlKind(el: Element | null): ControlKind | null {
  if (!(el instanceof HTMLElement) || !visible(el) || el.closest(OFF)) return null;
  if (el.dataset.assistantAction === "run") return null; // exposed as actions instead
  if ((el as HTMLButtonElement).disabled || el.getAttribute("aria-disabled") === "true") return null;
  const label = controlLabel(el);
  if (!label || label.length < 2 || DENY_LABEL.test(label)) return null;
  if (el.dataset.assistantAction === "ui" || el.getAttribute("role") === "tab" || el.hasAttribute("aria-pressed") || el.hasAttribute("aria-expanded")) return "ui";
  return "confirm";
}

export function snapshotPage(focus: string | null = null): PageSnapshot {
  const main = root();
  const panelText = document.querySelector<HTMLElement>(PANEL)?.innerText ?? "";
  const privateTexts = Array.from(main.querySelectorAll<HTMLElement>(PRIVATE_SELECTOR)).map(el => el.innerText);
  const bodyText = stripPrivateText(main.innerText.replace(panelText, ""), privateTexts);
  const controls: PageSnapshot["controls"] = [];
  for (const el of Array.from(main.querySelectorAll<HTMLElement>('button, [role="tab"], [data-assistant-action="ui"]'))) {
    const kind = controlKind(el);
    if (kind && controls.length < 30) controls.push({ id: idOf(el, "c"), label: controlLabel(el), kind });
  }
  return {
    path: window.location.pathname,
    title: text(document.querySelector("h1")?.textContent || document.title, 200),
    headings: Array.from(main.querySelectorAll("h1, h2, h3")).filter(visible).map(h => text(h.textContent, 120)).filter(Boolean).slice(0, 12),
    text: text(bodyText, 1500),
    fields: allFields().slice(0, 25).map(el => ({
      ...fieldInfo(el),
      value: el instanceof HTMLInputElement && el.type === "checkbox" ? String(el.checked) : text(el.value, 200),
      ...(el instanceof HTMLSelectElement ? { options: Array.from(el.options).map(o => text(o.textContent, 80)) } : {}),
    })),
    actions: Array.from(document.querySelectorAll<HTMLButtonElement>('[data-assistant-action="run"]')).filter(b => visible(b) && !b.closest(OFF)).slice(0, 6)
      .map(b => ({ id: idOf(b, "a"), label: text(b.dataset.assistantLabel || b.textContent, 120), disabled: b.disabled })),
    controls,
    focus,
  };
}

function flash(el: HTMLElement) {
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  const previous = el.style.boxShadow;
  el.style.boxShadow = "0 0 0 3px rgba(45,212,191,.85)";
  setTimeout(() => { el.style.boxShadow = previous; }, 2000);
}

/** Set a value the way a user would, so React's onChange fires. */
function setValue(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
  el.dispatchEvent(new Event("change", { bubbles: true }));
}

/** Fill one field. Returns false when the field is gone or not eligible. */
export function fillField(id: string, value: string): boolean {
  const el = byId<Field>(id);
  if (!isEligibleField(el)) return false;
  if (el instanceof HTMLInputElement && el.type === "checkbox") {
    if (el.checked !== (value === "true")) el.click();
  } else if (el instanceof HTMLSelectElement) {
    const option = Array.from(el.options).find(o => text(o.textContent, 80).toLowerCase() === value.toLowerCase() || o.value === value);
    if (!option) return false;
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")!.set!.call(el, option.value);
    el.dispatchEvent(new Event("change", { bubbles: true }));
  } else setValue(el, value);
  flash(el);
  return true;
}

/** Put the cursor in a field so the next utterances are dictated into it. */
export function focusField(id: string): FieldInfo | null {
  const el = byId<Field>(id);
  if (!isEligibleField(el)) return null;
  el.focus({ preventScroll: true }); flash(el);
  return fieldInfo(el);
}

/** Dictate text into a field: single-line inputs are replaced, textareas get the text appended. */
export function dictateInto(id: string, value: string): boolean {
  const el = byId<Field>(id);
  if (!isEligibleField(el) || !value) return false;
  if (el instanceof HTMLSelectElement || (el instanceof HTMLInputElement && el.type === "checkbox")) return fillField(id, value);
  const next = el instanceof HTMLTextAreaElement && el.value ? `${el.value}${/\s$/.test(el.value) ? "" : " "}${value}` : value;
  setValue(el, next.slice(0, el.maxLength > 0 ? el.maxLength : 5000));
  return true;
}

/** Voice editing: clear, remove the last word, or add a newline (textarea). */
export function editField(id: string, command: "clear" | "undo_word" | "newline"): boolean {
  const el = byId<Field>(id);
  if (!isEligibleField(el) || el instanceof HTMLSelectElement) return false;
  if (command === "clear") setValue(el, "");
  else if (command === "undo_word") setValue(el, el.value.replace(/\s*\S+\s*$/, ""));
  else if (el instanceof HTMLTextAreaElement) setValue(el, `${el.value}\n`);
  else return false;
  return true;
}

/** Next/previous eligible field after `id` (wraps around). */
export function adjacentField(id: string | null, direction: 1 | -1): FieldInfo | null {
  const list = allFields();
  if (!list.length) return null;
  const index = id ? list.findIndex(el => el.dataset.assistantId === id) : -1;
  const target = list[(index + direction + list.length) % list.length]!;
  return focusField(idOf(target, "f"));
}

/** Find a field by spoken label, e.g. "kolom email" → the field labelled "Email (opsional)". */
export function findField(spoken: string): FieldInfo | null {
  const tokens = spoken.toLowerCase().replace(/\b(kolom|isian|field|input|di|ke|untuk|yang)\b/g, " ").split(/\s+/).filter(t => t.length > 1);
  if (!tokens.length) return null;
  let best: { el: Field; score: number } | null = null;
  for (const el of allFields()) {
    const label = `${labelOf(el)} ${el.name ?? ""} ${"placeholder" in el ? el.placeholder : ""}`.toLowerCase();
    const score = tokens.filter(t => label.includes(t)).length;
    if (score && (!best || score > best.score)) best = { el, score };
  }
  return best ? focusField(idOf(best.el, "f")) : null;
}

/** Press a non-run control after re-checking it live. Returns the kind pressed, or null. */
export function pressControl(id: string): ControlKind | null {
  const el = byId<HTMLElement>(id);
  const kind = controlKind(el);
  if (!kind || !el) return null;
  flash(el); el.click();
  return kind;
}

/** Press an opted-in run button; resolves when it finishes (re-enabled) or after the timeout. */
export function pressRun(id: string, timeoutMs = 300_000): { started: boolean; done: Promise<"finished" | "timeout"> } {
  const button = document.querySelector<HTMLButtonElement>(`[data-assistant-action="run"][data-assistant-id="${CSS.escape(id)}"]`);
  if (!button || button.disabled || button.closest(OFF)) return { started: false, done: Promise.resolve("timeout") };
  flash(button);
  button.click();
  const started = Date.now();
  const done = new Promise<"finished" | "timeout">(resolve => {
    let sawBusy = false;
    const timer = setInterval(() => {
      const current = byId<HTMLButtonElement>(id);
      if (current?.disabled) sawBusy = true;
      const elapsed = Date.now() - started;
      if ((sawBusy && current && !current.disabled) || (!sawBusy && elapsed > 4000) || !current) { clearInterval(timer); resolve("finished"); }
      else if (elapsed > timeoutMs) { clearInterval(timer); resolve("timeout"); }
    }, 800);
  });
  return { started: true, done };
}

/** Scan results on a module page (data-assistant-result), for "Jelaskan hasil ini". */
export const RESULT_SELECTOR = "[data-assistant-result]";
export const hasResult = (): boolean => Array.from(root().querySelectorAll(RESULT_SELECTOR)).some(visible);

/**
 * The visible text of the result areas, private parts removed. Sent as the page text in place of the page's opening
 * text, which on module pages is mostly the form above the result.
 */
export function resultText(limit = 1500): string {
  const regions = Array.from(root().querySelectorAll<HTMLElement>(RESULT_SELECTOR)).filter(visible);
  const privateTexts = regions.flatMap(region => Array.from(region.querySelectorAll<HTMLElement>(PRIVATE_SELECTOR)).map(el => el.innerText));
  return stripPrivateText(regions.map(region => region.innerText).join("\n"), privateTexts).replace(/\n{3,}/g, "\n\n").trim().slice(0, limit);
}
