import { common, createLowlight } from "lowlight";

export const CODE_BLOCK_LANGUAGE_ALIASES: Record<string, string> = {
  text: "plaintext",
  txt: "plaintext",
  plain: "plaintext",
  none: "plaintext",
  sh: "bash",
  shell: "bash",
  zsh: "bash",
  shellscript: "bash",
  console: "bash",
  terminal: "bash",
  h: "c",
  cs: "csharp",
  "c#": "csharp",
  dotnet: "csharp",
  "c++": "cpp",
  cc: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  hh: "cpp",
  hxx: "cpp",
  golang: "go",
  htm: "html",
  xhtml: "html",
  js: "javascript",
  jsx: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsonc: "json",
  json5: "json",
  kt: "kotlin",
  kts: "kotlin",
  md: "markdown",
  mkd: "markdown",
  mkdn: "markdown",
  mdown: "markdown",
  mmd: "mermaid",
  phtml: "php",
  py: "python",
  py3: "python",
  python3: "python",
  rb: "ruby",
  rs: "rust",
  ts: "typescript",
  tsx: "typescript",
  mts: "typescript",
  cts: "typescript",
  yml: "yaml",
};

const resolveCodeBlockLowlightLanguage = (
  lowlight: ReturnType<typeof createLowlight>,
  language: unknown,
): string | null => {
  if (typeof language !== "string") {
    return null;
  }

  const normalized = language.trim().toLowerCase();
  if (!normalized) {
    return null;
  }

  const mapped = Object.hasOwn(CODE_BLOCK_LANGUAGE_ALIASES, normalized)
    ? CODE_BLOCK_LANGUAGE_ALIASES[normalized]
    : normalized;
  if (lowlight.registered(mapped)) {
    return mapped;
  }

  return lowlight.registered(normalized) ? normalized : null;
};

export const createCodeBlockLowlight = () => {
  const lowlight = createLowlight(common);

  return {
    ...lowlight,
    registered: (aliasOrName: string) =>
      resolveCodeBlockLowlightLanguage(lowlight, aliasOrName) !== null,
    highlight: (
      language: string,
      value: string,
      options?: Parameters<typeof lowlight.highlight>[2],
    ) => {
      const resolved = resolveCodeBlockLowlightLanguage(lowlight, language);
      return lowlight.highlight(resolved ?? language, value, options);
    },
    // TipTap calls highlightAuto for unregistered languages, including Mermaid
    // and our front-matter node. Guessing across every grammar blocks note
    // switching on the main thread. Keep their text and language untouched;
    // only omit syntax decorations when the language is not supported.
    highlightAuto: (value: string) => lowlight.highlight("plaintext", value),
  };
};
