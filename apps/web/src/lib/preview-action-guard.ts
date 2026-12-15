type RestrictableEvent = {
  preventDefault: () => void;
  stopPropagation: () => void;
};

type ShortcutEvent = {
  ctrlKey: boolean;
  metaKey: boolean;
  key: string;
};

const RESTRICTED_KEYS = new Set(["c", "x", "a", "p", "s"]);

/** Only editable controls may keep their own clipboard and selection behavior. */
export const isEditablePreviewControl = (target: EventTarget | null) => {
  if (typeof Element === "undefined" || !(target instanceof Element)) return false;
  const control = target.closest("input, textarea, select, [contenteditable]");
  if (!control) return false;
  if (control instanceof HTMLInputElement || control instanceof HTMLTextAreaElement) {
    return !control.disabled && !control.readOnly;
  }
  if (control instanceof HTMLSelectElement) return !control.disabled;
  return control instanceof HTMLElement && control.isContentEditable;
};

export const isRestrictedPreviewShortcut = (event: ShortcutEvent) =>
  (event.ctrlKey || event.metaKey) && RESTRICTED_KEYS.has(event.key.toLowerCase());

export const blockRestrictedPreviewAction = (event: RestrictableEvent) => {
  event.preventDefault();
  event.stopPropagation();
};