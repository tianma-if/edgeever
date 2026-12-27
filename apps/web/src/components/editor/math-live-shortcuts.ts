import type { MathfieldElement } from "mathlive";

// MathLive clears its typed prefix when a shortcut selects a placeholder.
// Delay only those abbreviations that would mask a longer word (sq vs sqrt).
export const installMathShortcuts = (field: MathfieldElement, custom: Record<string, string>) => {
  const original = field.inlineShortcuts;
  const onShortcut = field.onInlineShortcut;
  const combined = { ...original, ...custom };
  const keys = Object.keys(combined);
  const continuations = new Map<string, Set<string>>();
  for (const [word, latex] of Object.entries(custom)) {
    if (!latex.includes("#?") || !/^[a-zA-Z]{2,}$/.test(word)) continue;
    const longer = keys.filter((key) => key.length > word.length && key.startsWith(word));
    if (!longer.length) continue;
    continuations.set(word, new Set(longer.map((key) => key[word.length])));
    delete combined[word];
  }
  field.inlineShortcuts = combined;

  let pending: { word: string; end: number; timer: number } | undefined;
  const cancel = () => {
    window.clearTimeout(pending?.timer);
    pending = undefined;
  };
  const expand = () => {
    const match = pending;
    cancel();
    if (!match || !field.isConnected || !field.selectionIsCollapsed || field.position !== match.end) return;
    const start = match.end - match.word.length;
    if (start < 0 || field.getValue(start, match.end, "latex") !== match.word) return;
    field.selection = { ranges: [[start, match.end]] };
    field.insert(custom[match.word], { format: "latex", selectionMode: "placeholder" });
  };
  const follow = (event: KeyboardEvent) => {
    if (!pending || event.key === "Shift") return;
    if (event.isComposing || event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey
      || ["Backspace", "Delete", "Escape"].includes(event.key)
      || continuations.get(pending.word)?.has(event.key)) {
      cancel();
    } else {
      expand();
    }
  };
  if (continuations.size) {
    field.onInlineShortcut = (sender, word) => {
      if (!continuations.has(word)) return onShortcut(sender, word);
      cancel();
      // This callback runs immediately before the last letter is inserted.
      pending = { word, end: field.position + 1, timer: window.setTimeout(expand, 400) };
      return "";
    };
    field.addEventListener("keydown", follow, true);
    field.addEventListener("pointerdown", cancel);
    field.addEventListener("blur", expand);
  }
  return () => {
    cancel();
    field.removeEventListener("keydown", follow, true);
    field.removeEventListener("pointerdown", cancel);
    field.removeEventListener("blur", expand);
    if (field.isConnected) {
      field.inlineShortcuts = original;
      field.onInlineShortcut = onShortcut;
    }
  };
};
