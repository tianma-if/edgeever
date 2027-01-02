import { markdownToDoc } from "@edgeever/shared";

const key = "edgeever.editor.numericInlineMath";
let sessionValue: boolean | undefined;

export const readNumericInlineMath = () => {
  if (sessionValue !== undefined) return sessionValue;
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(key) === "true";
  } catch {
    return false;
  }
};

export const writeNumericInlineMath = (enabled: boolean) => {
  try {
    window.localStorage.setItem(key, String(enabled));
    sessionValue = undefined;
  } catch {
    sessionValue = enabled;
  }
};

export const editorMarkdownToDoc = (markdown: string) =>
  markdownToDoc(markdown, { numericInlineMath: markdown.includes("$") && readNumericInlineMath() });
