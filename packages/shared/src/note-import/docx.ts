import { BlobReader, type FileEntry } from "@zip.js/zip.js/index-native.js";
import sax, { type QualifiedTag } from "sax";
import { detectPublishImageMimeType, PUBLISH_IMAGE_EXTENSIONS } from "../publish-image";
import { invalidImportResourceSize } from "./metadata";
import { findImportReferences } from "./references";
import { addIssue, basename, dirname, normalPath, zipEntryBytes, type ImportSources } from "./sources";
import type { ImportIndex, ImportResource, SourceEntry } from "./types";

type Parts = Map<string, FileEntry>;
type Relation = { type: string; target: string; external: boolean };
type Style = { level?: number; parent?: string };
const wordNamespace = (uri: string) => uri === "http://schemas.openxmlformats.org/wordprocessingml/2006/main"
  || uri === "http://purl.oclc.org/ooxml/wordprocessingml/main";
const attribute = (tag: QualifiedTag, name: string) => Object.values(tag.attributes).find(attr => attr.local === name)?.value;
const invalid = () => { throw new Error("invalidDocx"); };

async function readXml(entry: FileEntry | undefined, signal: AbortSignal | undefined, handlers: {
  root: string;
  open: (tag: QualifiedTag) => void;
  text?: (value: string) => void;
  close?: (tag: QualifiedTag) => void;
}) {
  if (!entry) throw new Error("invalidDocx");
  const parser = sax.parser(true, { xmlns: true });
  const stack: QualifiedTag[] = [];
  let rootSeen = false;
  parser.onerror = parser.ondoctype = parser.onsgmldeclaration = invalid;
  parser.onopentag = node => {
    const tag = node as QualifiedTag;
    if (!stack.length) {
      if (rootSeen || tag.local !== handlers.root) invalid();
      rootSeen = true;
    }
    stack.push(tag);
    handlers.open(tag);
  };
  parser.onclosetag = () => {
    const tag = stack.pop()!;
    handlers.close?.(tag);
  };
  if (handlers.text) parser.ontext = parser.oncdata = handlers.text;
  let decoder: TextDecoder | undefined;
  for await (const bytes of zipEntryBytes(entry, signal, true)) {
    decoder ??= new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : "utf-8", { fatal: true });
    parser.write(decoder.decode(bytes, { stream: true }));
  }
  parser.write(decoder?.decode() ?? "").close();
  if (!rootSeen) invalid();
}

async function readRelations(parts: Parts, path: string, signal: AbortSignal | undefined) {
  const relations = new Map<string, Relation>();
  const rels = path ? normalPath([dirname(path), "_rels", basename(path) + ".rels"].filter(Boolean).join("/")) : "_rels/.rels";
  if (path && !parts.has(rels)) return relations;
  await readXml(parts.get(rels), signal, {
    root: "Relationships",
    open(tag) {
      if (tag.local !== "Relationship") return;
      const id = attribute(tag, "Id");
      const target = attribute(tag, "Target");
      const type = attribute(tag, "Type")?.split("/").at(-1);
      if (!id || !target || !type || relations.has(id)) throw new Error("invalidDocx");
      const external = attribute(tag, "TargetMode")?.toLowerCase() === "external" || /^(?:[a-z][\w+.-]*:|\/\/|\\)/i.test(target);
      relations.set(id, { type, target, external });
    },
  });
  return relations;
}

function partPath(from: string, relation: Relation) {
  if (relation.external) throw new Error("invalidDocx");
  const target = decodeURIComponent(relation.target);
  return normalPath(target.startsWith("/") ? target.slice(1) : [dirname(from), target].filter(Boolean).join("/"));
}

const headingLevel = (style: string) => Number(/^(?:heading|标题|標題)\s*([1-9])$/i.exec(style)?.[1]) || undefined;
const outlineLevel = (value: string) => /^[0-8]$/.test(value) ? Number(value) + 1 : value === "9" ? 0 : undefined;

async function readStyles(entry: FileEntry | undefined, signal: AbortSignal | undefined) {
  const styles = new Map<string, Style>();
  let style: Style | undefined;
  await readXml(entry, signal, {
    root: "styles",
    open(tag) {
      if (!wordNamespace(tag.uri)) return;
      const value = attribute(tag, "val") ?? "";
      if (tag.local === "style" && attribute(tag, "type") === "paragraph") {
        style = {};
        styles.set(attribute(tag, "styleId") ?? "", style);
      }
      if (!style) return;
      if (tag.local === "basedOn") style.parent = value;
      if (tag.local === "name") style.level = headingLevel(value);
      if (tag.local === "outlineLvl") style.level = outlineLevel(value);
    },
    close(tag) { if (tag.local === "style") style = undefined; },
  });
  return styles;
}

function styleLevel(styles: Map<string, Style>, id: string) {
  const seen = new Set<string>();
  while (id && !seen.has(id)) {
    seen.add(id);
    const style = styles.get(id);
    const level = style?.level ?? headingLevel(id);
    if (level !== undefined) return level;
    id = style?.parent ?? "";
  }
  return 0;
}

const literal = (text: string) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
  .replace(/[\\`*_[\]!#|~$]/g, "\\$&");

function paragraphMarkdown(value: string, inTable: boolean) {
  // GFM autolinks retain Markdown escapes and can consume adjacent images.
  return value.trim()
    .replace(/(?:(?:https?|ftp):\/\/|www\.)\S+/gi, url =>
      url.includes("\\") || url.includes("![image](") || url.includes("&amp;")
        ? url.replace(/[:.]/, "\\$&") : url)
    .replace(/^([ \t]*)([-+=])/gm, "$1\\$2")
    .replace(/^([ \t]*\d+)([.)])(?=\s)/gm, "$1\\$2")
    .replace(/\r\n?|\n/g, inTable ? "<br>" : "  \n");
}

const tableMarkdown = (rows: string[][]) => {
  const width = rows.reduce((n, row) => Math.max(n, row.length), 0);
  if (!width) return "";
  const line = (row: string[]) => `| ${row.join(" | ")} |`;
  const header = rows[0]!;
  while (header.length < width) header.push("");
  return [line(header), line(Array<string>(width).fill("---")), ...rows.slice(1).map(line)].join("\n");
};

async function readBody(entry: FileEntry | undefined, styles: Map<string, Style>, image: (id: string) => string,
  warnings: Set<string>, signal: AbortSignal | undefined) {
  const blocks: string[] = [];
  let body = false, hasBody = false, text = false, skip = 0;
  let paragraph: { value: string; level: number } | undefined;
  let table: string[][] | undefined, row: string[] | undefined, cell: string[] | undefined;
  let nested = 0;
  await readXml(entry, signal, {
    root: "document",
    open(tag) {
      if (skip) { skip++; return; }
      const name = tag.local;
      const word = wordNamespace(tag.uri);
      if (word && name === "body") {
        if (hasBody) invalid();
        body = hasBody = true;
      }
      if (!body) return;
      if (name === "Fallback" || (word && ["del", "moveFrom", "pPrChange"].includes(name))) { skip = 1; return; }
      if (["AlternateContent", "altChunk", "object", "chart", "oMath", "footnoteReference", "endnoteReference", "txbxContent", "sym", "numPr", "headerReference", "footerReference", "relIds"].includes(name)) warnings.add("docxComplex");
      if (name === "txbxContent") { skip = 1; return; }
      if (name === "blip" || name === "imagedata") {
        const id = attribute(tag, name === "blip" ? "embed" : "id") ?? attribute(tag, "link");
        if (id && paragraph) paragraph.value += image(id);
        else warnings.add("docxComplex");
        return;
      }
      if (!word) return;
      if (name === "tbl") {
        if (table) { nested++; warnings.add("docxComplex"); }
        else table = [];
      }
      if (!nested && name === "tr") row = [];
      if (!nested && name === "tc") cell = [];
      if (name === "gridSpan" || name === "vMerge") warnings.add("docxComplex");
      if (name === "p") paragraph = { value: "", level: 0 };
      if (!paragraph) return;
      if (name === "pStyle") paragraph.level = styleLevel(styles, attribute(tag, "val") ?? "");
      if (name === "outlineLvl") paragraph.level = outlineLevel(attribute(tag, "val") ?? "") ?? paragraph.level;
      if (name === "t") text = true;
      if (name === "tab") paragraph.value += "\t";
      if (name === "br" || name === "cr") paragraph.value += "\n";
      if (name === "noBreakHyphen") paragraph.value += "‑";
    },
    text(value) {
      if (text && paragraph && !skip) paragraph.value += literal(value);
    },
    close(tag) {
      if (skip) { skip--; return; }
      if (!wordNamespace(tag.uri) || !body) return;
      const name = tag.local;
      if (name === "body") body = false;
      if (name === "t") text = false;
      if (name === "p" && paragraph) {
        const { value, level } = paragraph;
        paragraph = undefined;
        const content = paragraphMarkdown(value, Boolean(cell));
        if (!content) return;
        if (cell) { cell.push(content); return; }
        if (level > 6) warnings.add("docxComplex");
        blocks.push(level ? `${"#".repeat(Math.min(6, level))} ${content}` : content);
      }
      if (nested) { if (name === "tbl") nested--; return; }
      if (name === "tc" && cell) { row?.push(cell.join("<br>")); cell = undefined; }
      if (name === "tr" && row) { table?.push(row); row = undefined; }
      if (name === "tbl" && table) { blocks.push(tableMarkdown(table)); table = undefined; }
    },
  });
  if (!hasBody) invalid();
  return blocks.join("\n\n").trim();
}

async function checkDocumentType(parts: Parts, path: string, signal: AbortSignal | undefined) {
  let override: string | undefined, fallback: string | undefined;
  await readXml(parts.get("[Content_Types].xml"), signal, {
    root: "Types",
    open(tag) {
      if (tag.local === "Override" && decodeURIComponent(attribute(tag, "PartName") ?? "") === "/" + path) {
        override = attribute(tag, "ContentType");
      }
      if (tag.local === "Default" && attribute(tag, "Extension") === path.split(".").at(-1)) {
        fallback = attribute(tag, "ContentType");
      }
    },
  });
  if ((override ?? fallback) !== "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml") invalid();
}

async function imageType(entry: FileEntry, signal: AbortSignal | undefined) {
  if (invalidImportResourceSize({ mimeType: "image/*", byteSize: entry.uncompressedSize })) throw new Error("resourceSize");
  const header = new Uint8Array(Math.min(64, entry.uncompressedSize));
  let size = 0;
  for await (const chunk of zipEntryBytes(entry, signal, true)) {
    if (size < header.length) header.set(chunk.subarray(0, header.length - size), size);
    size += chunk.length;
  }
  const mime = detectPublishImageMimeType(header);
  if (!mime || size !== entry.uncompressedSize) throw new Error("invalidDocxImage");
  return mime;
}

export async function readDocx(fileIndex: number, sources: ImportSources, index: ImportIndex, signal?: AbortSignal) {
  const { file, path } = sources.files[fileIndex]!;
  const entryKey = `docx:${fileIndex}`;
  const warnings = new Set<string>();
  try {
    if (!/\.docx$/i.test(path)) invalid();
    const { reader, entries: parts } = sources.openZip(new BlobReader(file), fileIndex);
    for await (const entry of reader.getEntriesGenerator()) {
      signal?.throwIfAborted();
      if (entry.directory) continue;
      const name = normalPath(entry.filename);
      if (entry.encrypted || parts.has(name) || (entry.unixMode && (entry.unixMode & 0xf000) === 0xa000)) invalid();
      parts.set(name, entry);
    }
    const root = await readRelations(parts, "", signal);
    const main = [...root.values()].find(rel => rel.type === "officeDocument");
    if (!main) throw new Error("invalidDocx");
    const documentPath = partPath("", main);
    await checkDocumentType(parts, documentPath, signal);
    const relations = await readRelations(parts, documentPath, signal);
    const style = [...relations.values()].find(rel => rel.type === "styles");
    const styles = style ? await readStyles(parts.get(partPath(documentPath, style)), signal) : new Map<string, Style>();
    const images = new Map<string, string>();
    const occurrences: string[] = [];
    const image = (id: string) => {
      const rel = relations.get(id);
      if (!rel || rel.type !== "image") throw new Error("missingResource");
      if (rel.external) { warnings.add("docxExternalImage"); return ""; }
      const name = partPath(documentPath, rel);
      if (!parts.has(name)) throw new Error("missingResource");
      const key = images.get(name) ?? `${entryKey}:${images.size}`;
      images.set(name, key);
      occurrences.push(key);
      return `![image](${key})`;
    };
    const contentMarkdown = await readBody(parts.get(documentPath), styles, image, warnings, signal);
    for (const warning of warnings) await addIssue(index, warning, path, "warning");
    if (!contentMarkdown) throw new Error("noNotes");
    const references = images.size ? findImportReferences(contentMarkdown).filter(ref => ref.image).map(ref => ({ ...ref, resourceKey: ref.href })) : [];
    if (references.length !== occurrences.length || references.some((ref, i) => ref.href !== occurrences[i])) throw new Error("invalidDocxImage");
    const resources: ImportResource[] = [];
    for (const [name, key] of images) {
      const entry = parts.get(name)!;
      const mimeType = await imageType(entry, signal);
      const filename = `image-${resources.length + 1}.${PUBLISH_IMAGE_EXTENSIONS[mimeType]}`;
      const size = entry.uncompressedSize;
      await index.put<SourceEntry>("entry", key, { key, path: name, size, fileIndex, archivePath: name });
      resources.push({ key, entryKey: key, filename, mimeType, byteSize: size });
    }
    return { entryKey, contentMarkdown, resources, references };
  } catch (error) {
    signal?.throwIfAborted();
    const code = error instanceof Error && ["missingResource", "resourceSize", "noNotes", "invalidDocxImage"].includes(error.message) ? error.message : "invalidDocx";
    await addIssue(index, code, path);
  }
}
