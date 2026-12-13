const ASSET_LANGUAGE_LABELS: Readonly<Record<string, string>> = {
  bash: "Bash",
  c: "C",
  cpp: "C++",
  csharp: "C#",
  css: "CSS",
  diff: "Diff",
  go: "Go",
  graphql: "GraphQL",
  html: "HTML",
  java: "Java",
  javascript: "JavaScript",
  json: "JSON",
  jsx: "JSX",
  kotlin: "Kotlin",
  less: "Less",
  lua: "Lua",
  markdown: "Markdown",
  mdx: "MDX",
  "objective-c": "Objective-C",
  php: "PHP",
  plaintext: "Plain Text",
  powershell: "PowerShell",
  python: "Python",
  ruby: "Ruby",
  rust: "Rust",
  sass: "Sass",
  scss: "SCSS",
  shell: "Shell",
  sql: "SQL",
  swift: "Swift",
  text: "Plain Text",
  toml: "TOML",
  tsx: "TSX",
  typescript: "TypeScript",
  xml: "XML",
  yaml: "YAML",
};

const capitalizeWord = (word: string) =>
  word.replace(/^\p{L}/u, (letter) => letter.toLocaleUpperCase("en-US"));

/** Keep API language identifiers stable while presenting standard names in the UI. */
export const getAssetTextLanguageLabel = (language: string | null | undefined): string => {
  const normalized = language?.trim().toLowerCase() ?? "";
  if (!normalized) return ASSET_LANGUAGE_LABELS.text;

  return ASSET_LANGUAGE_LABELS[normalized]
    ?? normalized.split(/\s+/u).map(capitalizeWord).join(" ");
};
