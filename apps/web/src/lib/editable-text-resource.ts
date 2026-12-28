export const MAX_EDITABLE_TEXT_BYTES = 20 * 1024 * 1024;

const TEXT_APPLICATION_MIME_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/xml",
  "application/xhtml+xml",
  "application/x-yaml",
  "application/yaml",
  "application/toml",
  "application/sql",
  "application/javascript",
  "application/ecmascript",
  "application/typescript",
  "application/x-httpd-php",
  "application/x-sh",
  "application/x-shellscript",
  "application/x-ndjson",
  "application/jsonl",
  "application/graphql",
  "application/x-www-form-urlencoded",
  "image/svg+xml",
]);

const TEXT_FILENAMES = new Set([
  "authors",
  "brewfile",
  "caddyfile",
  "changelog",
  "containerfile",
  "copying",
  "dockerfile",
  "gemfile",
  "gnumakefile",
  "jenkinsfile",
  "justfile",
  "license",
  "makefile",
  "notice",
  "procfile",
  "rakefile",
  "readme",
  "vagrantfile",
]);

const BINARY_DOTFILES = new Set([".ds_store", ".localized"]);

const EDITABLE_TEXT_EXTENSIONS = new Set([
  "txt", "text", "md", "markdown", "mdx", "csv", "tsv",
  "json", "jsonc", "json5", "jsonl", "ndjson", "xml", "yaml", "yml", "toml",
  "ini", "conf", "cfg", "env", "properties", "html", "htm", "css", "scss",
  "sass", "less", "js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts",
  "py", "pyw", "java", "go", "rs", "c", "h", "cc", "cpp", "cxx", "hpp",
  "cs", "swift", "kt", "kts", "rb", "php", "lua", "sql", "graphql", "gql",
  "sh", "bash", "zsh", "fish", "bat", "cmd", "ps1", "psm1", "log", "trace",
  "out", "patch", "diff", "dockerfile", "makefile", "gitignore", "editorconfig",
]);

const LANGUAGE_BY_EXTENSION: Readonly<Record<string, string>> = {
  js: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  ts: "typescript",
  tsx: "tsx",
  mts: "typescript",
  cts: "typescript",
  json: "json",
  jsonc: "json",
  json5: "json",
  jsonl: "json",
  ndjson: "json",
  md: "markdown",
  markdown: "markdown",
  mdx: "markdown",
  html: "html",
  htm: "html",
  css: "css",
  scss: "scss",
  sass: "sass",
  less: "less",
  xml: "xml",
  svg: "xml",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  sql: "sql",
  py: "python",
  pyw: "python",
  java: "java",
  go: "go",
  rs: "rust",
  c: "c",
  h: "c",
  cc: "cpp",
  cpp: "cpp",
  cxx: "cpp",
  hpp: "cpp",
  cs: "csharp",
  swift: "swift",
  kt: "kotlin",
  kts: "kotlin",
  rb: "ruby",
  php: "php",
  lua: "lua",
  sh: "shell",
  bash: "shell",
  zsh: "shell",
  fish: "shell",
  bat: "powershell",
  cmd: "powershell",
  ps1: "powershell",
  psm1: "powershell",
  graphql: "graphql",
  gql: "graphql",
  diff: "diff",
  patch: "diff",
};

const basenameOf = (filename: string | null | undefined) =>
  filename?.trim().replace(/\\/g, "/").split("/").at(-1)?.toLowerCase() ?? "";

const extensionOf = (filename: string | null | undefined) => {
  const basename = basenameOf(filename);
  if (!basename || basename.startsWith(".") && !basename.slice(1).includes(".")) return "";
  return basename.split(".").pop() ?? "";
};

export const isEditableTextResource = (
  mimeType: string | null | undefined,
  filename: string | null | undefined,
) => {
  const mime = mimeType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime.startsWith("image/") && mime !== "image/svg+xml") return false;
  if (mime.startsWith("text/") || TEXT_APPLICATION_MIME_TYPES.has(mime)) return true;
  if (mime.endsWith("+json") || mime.endsWith("+xml") || mime.endsWith("+yaml")) return true;

  const basename = basenameOf(filename);
  if (TEXT_FILENAMES.has(basename) || basename.startsWith("dockerfile.")) return true;
  if (basename.startsWith(".") && !BINARY_DOTFILES.has(basename)) return true;
  return EDITABLE_TEXT_EXTENSIONS.has(extensionOf(filename));
};

export const resolveEditableTextLanguage = (
  filename: string | null | undefined,
  mimeType: string | null | undefined,
) => {
  const byExtension = LANGUAGE_BY_EXTENSION[extensionOf(filename)];
  if (byExtension) return byExtension;
  const mime = mimeType?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (mime.includes("markdown")) return "markdown";
  if (mime.includes("json")) return "json";
  if (mime.includes("xml")) return "xml";
  if (mime.includes("yaml")) return "yaml";
  if (mime.includes("javascript")) return "javascript";
  if (mime.includes("typescript")) return "typescript";
  if (mime.includes("html")) return "html";
  if (mime.includes("css")) return "css";
  if (mime.includes("sql")) return "sql";
  return "text";
};

export type EditableTextErrorCode = "too_large" | "binary";

export class EditableTextError extends Error {
  constructor(public readonly code: EditableTextErrorCode) {
    super(code);
    this.name = "EditableTextError";
  }
}

export type EditableTextLineEnding = "lf" | "crlf" | "cr";

export type DecodedEditableText = {
  text: string;
  byteSize: number;
  language: string;
  lineEnding: EditableTextLineEnding;
  hasBom: boolean;
};

const UTF8_BOM = [0xef, 0xbb, 0xbf] as const;

const detectLineEnding = (text: string): EditableTextLineEnding => {
  let crlf = 0;
  let lf = 0;
  let cr = 0;
  for (let index = 0; index < text.length; index += 1) {
    const code = text.charCodeAt(index);
    if (code === 13) {
      if (text.charCodeAt(index + 1) === 10) {
        crlf += 1;
        index += 1;
      } else {
        cr += 1;
      }
    } else if (code === 10) {
      lf += 1;
    }
  }
  if (crlf > 0 && crlf >= lf && crlf >= cr) return "crlf";
  if (cr > lf) return "cr";
  return "lf";
};

export const normalizeEditableTextNewlines = (text: string) =>
  text.replace(/\r\n?/g, "\n");

export const encodeEditableText = (
  text: string,
  format: Pick<DecodedEditableText, "lineEnding" | "hasBom">,
) => {
  const normalized = normalizeEditableTextNewlines(text);
  const withLineEndings = format.lineEnding === "lf"
    ? normalized
    : normalized.replace(/\n/g, format.lineEnding === "crlf" ? "\r\n" : "\r");
  return new TextEncoder().encode(`${format.hasBom ? "\uFEFF" : ""}${withLineEndings}`);
};

export type EditableTextSavePreparation =
  | { ok: true; bytes: Uint8Array<ArrayBuffer> }
  | { ok: false; code: "too_large" | "invalid" };

export const prepareEditableTextSave = (
  text: string,
  format: Pick<DecodedEditableText, "lineEnding" | "hasBom">,
): EditableTextSavePreparation => {
  const bytes = encodeEditableText(text, format);
  if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
    return { ok: false, code: "too_large" };
  }
  try {
    const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    if (normalizeEditableTextNewlines(decoded) !== normalizeEditableTextNewlines(text)) {
      return { ok: false, code: "invalid" };
    }
  } catch {
    return { ok: false, code: "invalid" };
  }
  return { ok: true, bytes };
};

export const decodeEditableText = (
  bytes: Uint8Array,
  filename: string | null | undefined,
  mimeType?: string | null,
): DecodedEditableText => {
  if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) throw new EditableTextError("too_large");
  if (bytes.includes(0)) throw new EditableTextError("binary");

  const hasBom = UTF8_BOM.every((value, index) => bytes[index] === value);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new EditableTextError("binary");
  }
  return {
    text,
    byteSize: bytes.byteLength,
    language: resolveEditableTextLanguage(filename, mimeType),
    lineEnding: detectLineEnding(text),
    hasBom,
  };
};

const bytesToHex = (bytes: Uint8Array) =>
  Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");

export const sha256Hex = async (bytes: Uint8Array): Promise<string> => {
  const input = new Uint8Array(bytes.byteLength);
  input.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", input);
  return bytesToHex(new Uint8Array(digest));
};
