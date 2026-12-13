import { resolveAttachmentKind } from "./attachment-kind";

export const MAX_EDITABLE_TEXT_BYTES = 20 * 1024 * 1024;
export const MAX_ASSET_NAME_LENGTH = 160;
export const ASSET_SHARE_CODE_MIN_LENGTH = 8;
export const ASSET_SHARE_CODE_MAX_LENGTH = 32;
export const ASSET_SHARE_CODE_DEFAULT_LENGTH = 16;
export const ASSET_SHARE_CUSTOM_CODE_MIN_LENGTH = 3;
export const ASSET_SHARE_CODE_PATTERN = /^[a-z0-9]+$/;

export const normalizeAssetShareCodeLength = (value: unknown) => {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) return ASSET_SHARE_CODE_DEFAULT_LENGTH;
  return Math.min(
    ASSET_SHARE_CODE_MAX_LENGTH,
    Math.max(ASSET_SHARE_CODE_MIN_LENGTH, parsed),
  );
};

export const isValidAssetShareCode = (
  value: string,
  minLength = ASSET_SHARE_CODE_MIN_LENGTH,
) => {
  const normalized = value.trim();
  return normalized.length >= minLength
    && normalized.length <= ASSET_SHARE_CODE_MAX_LENGTH
    && ASSET_SHARE_CODE_PATTERN.test(normalized);
};

export const ASSET_CATEGORIES = ["image", "document", "other"] as const;
export type AssetCategory = (typeof ASSET_CATEGORIES)[number];

const extensionOf = (filename: string | null | undefined) =>
  filename?.trim().toLowerCase().match(/\.([a-z0-9]+)(?:[?#].*)?$/)?.[1] ?? "";

const basenameOf = (filename: string | null | undefined) =>
  filename?.trim().replace(/\\/g, "/").split("/").at(-1)?.toLowerCase() ?? "";

export const normalizeAssetName = (name: string) =>
  name.trim().normalize("NFKC").slice(0, MAX_ASSET_NAME_LENGTH);

export const resourceNameKey = (name: string) =>
  normalizeAssetName(name).normalize("NFKC").toLowerCase();

export const validateAssetName = (name: string): string | null => {
  const trimmed = name.trim().normalize("NFKC");
  if (!trimmed) return "Name cannot be empty.";
  if (trimmed === "." || trimmed === "..") return "Name cannot be . or ..";
  if (/[\\/]/.test(trimmed)) return "Name cannot contain path separators.";
  // oxlint-disable-next-line no-control-regex -- names cannot contain terminal control bytes
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) return "Name cannot contain control characters.";
  return null;
};

/**
 * Returns the first free name in a directory. Files keep their extension so
 * collisions become "Report (2).pdf" rather than "Report.pdf (2)".
 */
export const nextAvailableAssetName = (
  name: string,
  usedNameKeys: ReadonlySet<string>,
): string => {
  const normalized = normalizeAssetName(name);
  const key = resourceNameKey(normalized);
  if (!usedNameKeys.has(key)) return normalized;

  const dot = normalized.lastIndexOf(".");
  const hasExtension = dot > 0 && dot < normalized.length - 1;
  const stem = hasExtension ? normalized.slice(0, dot) : normalized;
  const extension = hasExtension ? normalized.slice(dot) : "";
  for (let index = 2; index < 10_000; index += 1) {
    const suffix = ` (${index})`;
    const stemLength = MAX_ASSET_NAME_LENGTH - suffix.length - extension.length;
    const candidate = stemLength >= 1
      ? `${stem.slice(0, stemLength)}${suffix}${extension}`
      : `${stem.slice(0, Math.max(1, MAX_ASSET_NAME_LENGTH - suffix.length))}${suffix}`;
    if (!usedNameKeys.has(resourceNameKey(candidate))) return candidate;
  }
  throw new Error("Could not allocate a unique attachment name.");
};

export const classifyAssetCategory = (
  mimeType: string | null | undefined,
  filename: string | null | undefined,
): AssetCategory => {
  const kind = resolveAttachmentKind(mimeType, filename);
  if (kind === "image") return "image";
  if ([
    "pdf",
    "spreadsheet",
    "document",
    "presentation",
    "book",
    "code",
    "script",
    "text",
    "log",
  ].includes(kind)) return "document";
  return "other";
};

const TEXT_APPLICATION_MIME_TYPES = new Set([
  "application/json",
  "application/ld+json",
  "application/xml",
  "application/x-yaml",
  "application/yaml",
  "application/toml",
  "application/sql",
  "application/javascript",
  "application/typescript",
  "application/x-ndjson",
  "application/jsonl",
  "application/x-httpd-php",
  "application/x-sh",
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

const BINARY_DOTFILES = new Set([
  ".ds_store",
  ".localized",
]);

const EDITABLE_TEXT_EXTENSIONS = new Set([
  "txt", "text", "md", "markdown", "mdx", "csv", "tsv",
  "json", "jsonc", "json5", "xml", "yaml", "yml", "toml", "ini", "conf", "env", "properties",
  "html", "htm", "css", "scss", "sass", "less",
  "js", "jsx", "mjs", "cjs", "ts", "tsx", "mts", "cts",
  "py", "pyw", "java", "go", "rs", "c", "h", "cc", "cpp", "cxx", "hpp",
  "cs", "swift", "kt", "kts", "rb", "php", "lua", "sql", "graphql", "gql",
  "sh", "bash", "zsh", "fish", "bat", "cmd", "ps1", "psm1",
  "log", "trace", "out", "patch", "diff", "dockerfile", "makefile", "gitignore",
]);

export const isEditableTextResource = (
  mimeType: string | null | undefined,
  filename: string | null | undefined,
) => {
  const mime = mimeType?.trim().toLowerCase() ?? "";
  if (mime.startsWith("image/")) return false;
  if (mime.startsWith("text/")) return true;
  if (TEXT_APPLICATION_MIME_TYPES.has(mime)) return true;
  if (mime.includes("+json") || mime.includes("+xml") || mime.includes("+yaml")) return true;
  const basename = basenameOf(filename);
  if (TEXT_FILENAMES.has(basename) || basename.startsWith("dockerfile.")) return true;
  if (basename.startsWith(".") && !BINARY_DOTFILES.has(basename)) return true;
  return EDITABLE_TEXT_EXTENSIONS.has(extensionOf(filename));
};

const LANGUAGE_BY_EXTENSION: Readonly<Record<string, string>> = {
  js: "javascript", jsx: "jsx", mjs: "javascript", cjs: "javascript",
  ts: "typescript", tsx: "tsx", mts: "typescript", cts: "typescript",
  json: "json", jsonc: "json", json5: "json",
  md: "markdown", markdown: "markdown", mdx: "markdown",
  html: "html", htm: "html", css: "css", scss: "scss", sass: "sass", less: "less",
  xml: "xml", yaml: "yaml", yml: "yaml", toml: "toml", sql: "sql",
  py: "python", pyw: "python", java: "java", go: "go", rs: "rust",
  c: "c", h: "c", cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp",
  cs: "csharp", swift: "swift", kt: "kotlin", kts: "kotlin",
  rb: "ruby", php: "php", lua: "lua", sh: "shell", bash: "shell", zsh: "shell",
  fish: "shell", bat: "powershell", cmd: "powershell", ps1: "powershell", psm1: "powershell",
  graphql: "graphql", gql: "graphql", diff: "diff", patch: "diff",
};

export const resolveCodeLanguage = (
  filename: string | null | undefined,
  mimeType: string | null | undefined,
) => {
  const byExtension = LANGUAGE_BY_EXTENSION[extensionOf(filename)];
  if (byExtension) return byExtension;
  const mime = mimeType?.trim().toLowerCase() ?? "";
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

export type DecodedEditableText = {
  text: string;
  language: string;
  byteSize: number;
};

export class EditableTextError extends Error {
  constructor(
    public readonly code: "editable_text_empty" | "editable_text_too_large" | "editable_text_binary",
    message: string,
    public readonly status: 400 | 413 | 415,
  ) {
    super(message);
    this.name = "EditableTextError";
  }
}

export const decodeEditableText = (
  bytes: Uint8Array,
  filename: string | null | undefined,
  mimeType?: string | null,
): DecodedEditableText => {
  if (bytes.byteLength === 0) {
    throw new EditableTextError("editable_text_empty", "Editable text cannot be empty.", 400);
  }
  if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
    throw new EditableTextError("editable_text_too_large", "Editable text cannot exceed 20 MiB.", 413);
  }
  if (bytes.includes(0)) {
    throw new EditableTextError("editable_text_binary", "Binary files cannot be edited as text.", 415);
  }

  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new EditableTextError("editable_text_binary", "Editable text must use UTF-8 encoding.", 415);
  }
  if (!text.trim()) {
    throw new EditableTextError("editable_text_empty", "Editable text cannot be empty.", 400);
  }
  return {
    text,
    language: resolveCodeLanguage(filename, mimeType),
    byteSize: bytes.byteLength,
  };
};
