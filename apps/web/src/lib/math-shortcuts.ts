import katex from "katex";

export type MathShortcut = { trigger: string; latex: string };
export type MathShortcuts = { enabled: boolean; rules: MathShortcut[] };

const storageKey = "edgeever.editor.mathShortcuts";
export const MAX_MATH_SHORTCUTS = 100;
export const defaultMathShortcuts = (): MathShortcut[] => [
  { trigger: "@a", latex: "\\alpha" },
  { trigger: "@b", latex: "\\beta" },
  { trigger: "sq", latex: "\\sqrt{#?}" },
  { trigger: "sr", latex: "^{2}" },
];

// Only literal MathLive substitutions. Never evaluate scripts or user patterns.
export const mathShortcutPreview = (latex: string): string | null => {
  if (!latex.trim() || latex.length > 120 || /\\(?:html|href|url|include|def|gdef|edef|xdef|let|newcommand|renewcommand|class|style)/i.test(latex)) return null;
  try {
    const example = (/^[\^_]/.test(latex) ? "x" : "") + latex.replaceAll("#?", "\\square ");
    return katex.renderToString(example, {
      trust: false, throwOnError: true, strict: "error", output: "html", maxSize: 5,
    });
  } catch {
    return null;
  }
};

export const validMathTrigger = (trigger: string) =>
  /^[a-zA-Z0-9@!+_;:.,=<>/-]{1,16}$/.test(trigger) && !Object.hasOwn(Object.prototype, trigger);

export const inspectMathShortcuts = (rules: MathShortcut[]) => {
  const entries: Record<string, string> = {};
  const triggers = new Set<string>();
  const duplicates = new Set<string>();
  for (const { trigger } of rules) {
    if (triggers.has(trigger)) duplicates.add(trigger);
    triggers.add(trigger);
  }
  const rows = rules.map(({ trigger, latex }) => {
    const validTrigger = validMathTrigger(trigger) && !duplicates.has(trigger);
    const preview = mathShortcutPreview(latex);
    if (validTrigger && preview) entries[trigger] = latex;
    return { validTrigger, preview };
  });
  const valid = rules.length <= MAX_MATH_SHORTCUTS && Object.keys(entries).length === rules.length;
  return { rows, entries, valid };
};

export const readMathShortcuts = (): MathShortcuts => {
  const fallback = { enabled: false, rules: defaultMathShortcuts() };
  if (typeof window === "undefined") return fallback;
  try {
    const value = JSON.parse(window.localStorage.getItem(storageKey) ?? "null");
    if (typeof value?.enabled !== "boolean" || !Array.isArray(value.rules)
      || value.rules.length > MAX_MATH_SHORTCUTS
      || !value.rules.every((rule: MathShortcut) => typeof rule?.trigger === "string" && typeof rule?.latex === "string")
      || !inspectMathShortcuts(value.rules).valid) return fallback;
    return { enabled: value.enabled, rules: value.rules };
  } catch {
    return fallback;
  }
};

export const saveMathShortcuts = (settings: MathShortcuts) => {
  if (!inspectMathShortcuts(settings.rules).valid) return false;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
};
