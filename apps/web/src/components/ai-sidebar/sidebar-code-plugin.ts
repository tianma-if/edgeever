import { common, createLowlight } from "lowlight";
import type { CodeHighlighterPlugin, HighlightOptions } from "streamdown";

type HighlightResult = NonNullable<ReturnType<CodeHighlighterPlugin["highlight"]>>;
type HighlightToken = HighlightResult["tokens"][number][number];

type HastNode = {
  type: string;
  value?: string;
  properties?: { className?: string[] };
  children?: HastNode[];
};

const lowlight = createLowlight(common);

const LANGUAGE_ALIASES: Record<string, string> = {
  cjs: "javascript",
  cts: "typescript",
  htm: "xml",
  html: "xml",
  js: "javascript",
  jsx: "javascript",
  md: "markdown",
  mjs: "javascript",
  mts: "typescript",
  objc: "objectivec",
  "objective-c": "objectivec",
  py: "python",
  rb: "ruby",
  rs: "rust",
  sh: "bash",
  svg: "xml",
  text: "plaintext",
  toml: "ini",
  ts: "typescript",
  tsx: "typescript",
  txt: "plaintext",
  yml: "yaml",
  zsh: "bash",
  "c++": "cpp",
  "c#": "csharp",
  cs: "csharp",
};

// GitHub Light / GitHub Dark token palette matching Streamdown's default themes.
const SCOPE_COLORS: Record<string, readonly [light: string, dark: string]> = {
  "hljs-comment": ["#6e7781", "#8b949e"],
  "hljs-quote": ["#6e7781", "#8b949e"],
  "hljs-keyword": ["#cf222e", "#ff7b72"],
  "hljs-selector-tag": ["#116329", "#7ee787"],
  "hljs-type": ["#cf222e", "#ff7b72"],
  "hljs-template-tag": ["#cf222e", "#ff7b72"],
  "hljs-template-variable": ["#cf222e", "#ff7b72"],
  "hljs-string": ["#0a3069", "#a5d6ff"],
  "hljs-regexp": ["#0a3069", "#a5d6ff"],
  "hljs-doctag": ["#cf222e", "#ff7b72"],
  "hljs-title": ["#8250df", "#d2a8ff"],
  "hljs-section": ["#0550ae", "#79c0ff"],
  "hljs-name": ["#116329", "#7ee787"],
  "hljs-selector-id": ["#0550ae", "#79c0ff"],
  "hljs-selector-class": ["#8250df", "#d2a8ff"],
  "hljs-attr": ["#0550ae", "#79c0ff"],
  "hljs-attribute": ["#0550ae", "#79c0ff"],
  "hljs-number": ["#0550ae", "#79c0ff"],
  "hljs-literal": ["#0550ae", "#79c0ff"],
  "hljs-variable": ["#953800", "#ffa657"],
  "hljs-built_in": ["#953800", "#ffa657"],
  "hljs-symbol": ["#953800", "#ffa657"],
  "hljs-meta": ["#0550ae", "#79c0ff"],
  "hljs-link": ["#0a3069", "#a5d6ff"],
  "hljs-addition": ["#116329", "#aff5b4"],
  "hljs-deletion": ["#82071e", "#ffdcd7"],
  "hljs-tag": ["#24292f", "#c9d1d9"],
  "hljs-punctuation": ["#24292f", "#c9d1d9"],
  "hljs-operator": ["#cf222e", "#ff7b72"],
};

const supportedLanguages = new Set(lowlight.listLanguages());
const supportedLanguageList = [...supportedLanguages, ...Object.keys(LANGUAGE_ALIASES)] as ReturnType<
  CodeHighlighterPlugin["getSupportedLanguages"]
>;

const resolveLanguage = (language: string): string => {
  const normalized = language.trim().toLowerCase();
  const mapped = LANGUAGE_ALIASES[normalized] ?? normalized;
  return supportedLanguages.has(mapped) ? mapped : "plaintext";
};

const resolvePalette = (classNames: string[]): readonly [string, string] | null => {
  for (let index = classNames.length - 1; index >= 0; index -= 1) {
    const cls = classNames[index];
    if (cls && cls in SCOPE_COLORS) return SCOPE_COLORS[cls]!;
  }
  return null;
};

const pushPlainText = (
  lines: HighlightToken[][],
  text: string,
  palette: readonly [string, string] | null,
  offsetRef: { value: number },
) => {
  const parts = text.split("\n");
  for (let index = 0; index < parts.length; index += 1) {
    if (index > 0) {
      lines.push([]);
      offsetRef.value += 1;
    }
    const content = parts[index] ?? "";
    if (!content) continue;
    const token: HighlightToken = {
      content,
      offset: offsetRef.value,
      ...(palette ? { color: palette[0], htmlStyle: { "--shiki-dark": palette[1] } } : {}),
    };
    lines[lines.length - 1]!.push(token);
    offsetRef.value += content.length;
  }
};

const walkHast = (
  nodes: readonly HastNode[],
  inheritedClasses: string[],
  lines: HighlightToken[][],
  offsetRef: { value: number },
) => {
  for (const node of nodes) {
    if (node.type === "text" && typeof node.value === "string") {
      pushPlainText(lines, node.value, resolvePalette(inheritedClasses), offsetRef);
      continue;
    }
    if (node.type === "element" && Array.isArray(node.children)) {
      const nextClasses = Array.isArray(node.properties?.className)
        ? [...inheritedClasses, ...node.properties.className]
        : inheritedClasses;
      walkHast(node.children, nextClasses, lines, offsetRef);
    }
  }
};

const DEFAULT_THEMES: ReturnType<CodeHighlighterPlugin["getThemes"]> = ["github-light", "github-dark"];

export const sidebarCodePlugin: CodeHighlighterPlugin = {
  name: "shiki",
  type: "code-highlighter",
  getThemes: () => DEFAULT_THEMES,
  getSupportedLanguages: () => supportedLanguageList,
  supportsLanguage: (language) => {
    const normalized = String(language ?? "").trim().toLowerCase();
    const mapped = LANGUAGE_ALIASES[normalized] ?? normalized;
    return supportedLanguages.has(mapped);
  },
  highlight({ code, language }: HighlightOptions): HighlightResult {
    const resolved = resolveLanguage(String(language ?? ""));
    const lines: HighlightToken[][] = [[]];
    const offsetRef = { value: 0 };

    if (resolved === "plaintext" || !code) {
      pushPlainText(lines, code, null, offsetRef);
    } else {
      try {
        const tree = lowlight.highlight(resolved, code) as unknown as { children: HastNode[] };
        walkHast(tree.children, [], lines, offsetRef);
      } catch {
        pushPlainText(lines, code, null, offsetRef);
      }
    }

    return {
      bg: "transparent",
      fg: "inherit",
      tokens: lines,
    };
  },
};
