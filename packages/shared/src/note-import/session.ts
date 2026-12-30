import type { ImportDocument, ImportFile, ImportFormat, ImportIndex, ImportIssue, ImportNote, ImportNotebook, ImportOptions, ImportReference, ImportResource, ImportSummary, SourceEntry } from "./types";
import { HTML_NOTE_LANGUAGE, MARKDOWN_DESTINATION_REQUIRED, isLiteralNoteFile } from "./types";
import { IMPORT_CHUNK_BYTES } from "./types";
import { indexItems } from "./index-store";
import { addIssue, basename, dirname, ImportSources, normalPath, stem } from "./sources";
import { importTime, mimeFromName, readMarkdownMetadata, prepareImportNote, invalidImportResourceSize } from "./metadata";
import { findImportReferences } from "./references";
import { readEnex, type EnexNote } from "./evernote";
import { markdownExportName } from "./markdown-export";
import { ImportByteStore } from "./byte-store";
import { createClientUuid } from "../client-id";

const isSiYuanAsset = (path: string) => path.split("/").includes("assets");

type RawItem = { key: string; entryKey: string; title: string; props: Record<string, string> };
const readRaw = (text: string) => {
  const marker = /(?:^|\r?\n\r?\n)(?=id: [a-f0-9]{32}\r?\n)/ig;
  const matches = [...text.matchAll(marker)];
  const last = matches.at(-1);
  if (!last || last.index === undefined) return;
  const props: Record<string, string> = {};
  for (const line of text.slice(last.index + last[0].length).trimEnd().split(/\r?\n/)) {
    const match = /^([a-z_]+): ?(.*)$/.exec(line);
    if (!match) return;
    props[match[1]!] = match[2]!;
  }
  if (!/^[0-9a-f]{32}$/i.test(props.id ?? "") || !/^\d+$/.test(props.type_ ?? "")) return;
  const content = text.slice(0, last.index);
  const firstLine = content.indexOf("\n");
  return { props, title: (firstLine === -1 ? content : content.slice(0, firstLine)).trim(), body: firstLine === -1 ? "" : content.slice(firstLine + 1).replace(/^\r?\n/, "") };
};

export class NoteImportSession {
  readonly id: string;
  readonly sources: ImportSources;
  private enexReaders = new Map<string, { iterator: AsyncGenerator<EnexNote>; ordinal: number }>();
  private prepared?: ImportDocument;
  private staged = new Set<string>();
  private nextNote = 0;
  constructor(readonly format: ImportFormat, files: ImportFile[], readonly index: ImportIndex, id: string = createClientUuid(), private options: ImportOptions = {}) {
    this.id = id;
    this.sources = new ImportSources(files, index, format === "markdown");
  }
  private async notebook(path: string) {
    if (this.format === "markdown") {
      path = [this.options.markdownRootName, path].filter(Boolean).join("/");
      if (!path) return "";
    }
    if (!path && (this.format === "notion" || this.format === "siyuan")) {
      if (!await this.index.get("notebook", path)) {
        const name = this.format === "notion" ? "Notion" : "SiYuan";
        await this.index.put<ImportNotebook>("notebook", path, { key: path, name, parentKey: null });
      }
      return path;
    }
    path ||= this.format === "obsidian" ? "Obsidian" : "Joplin";
    let current = "";
    for (const name of path.split("/")) {
      const parent = current;
      current = parent ? `${parent}/${name}` : name;
      if (!await this.index.get("notebook", current)) {
        const displayName = markdownExportName(this.format, name);
        await this.index.put<ImportNotebook>("notebook", current, { key: current, name: displayName, parentKey: parent || null });
        if (!displayName.trim() || displayName.length > 80) await addIssue(this.index, "notebookName", current);
      }
    }
    return path;
  }
  private async saveNote(note: ImportNote) {
    note.key = `note-${String(this.nextNote++).padStart(12, "0")}`;
    await prepareImportNote(this.index, note);
    await this.index.put("note", note.key, note);
    await this.index.put("alias", `note:${note.entryKey}`, note.key);
  }
  private async rawBinaryId(entry: SourceEntry) {
    const id = /^([0-9a-f]{32})(?:\.[^.]+)?$/i.exec(basename(entry.path))?.[1];
    return id && (await this.index.get<SourceEntry>("rawBinary", id))?.key === entry.key ? id : undefined;
  }
  private async isRawPayload(entry: SourceEntry) {
    const id = await this.rawBinaryId(entry);
    const descriptor = id ? await this.index.get<RawItem>("raw", id) : undefined;
    return descriptor?.props.type_ === "4" && descriptor.entryKey !== entry.key;
  }
  private async indexRaw(entry: SourceEntry, signal?: AbortSignal) {
    const raw = readRaw(await this.sources.text(entry, signal));
    if (raw) {
      await this.index.put<RawItem>("raw", raw.props.id!, { key: raw.props.id!, entryKey: entry.key, title: raw.title, props: raw.props });
      await this.index.put("alias", `raw:${entry.key}`, true);
    }
  }
  private get skipInvalidAttachments() {
    return this.options.skipInvalidEvernoteAttachments !== false;
  }
  async scan(signal?: AbortSignal, progress?: (path: string) => void, converted?: {
    folders: string[];
    notes: { path: string; entryKey: string; title: string; spreadsheet: boolean }[];
    hasOptionalSheets: boolean;
  }): Promise<ImportSummary> {
    try {
      if (this.format === "docx") {
        const { readDocx } = await import("./docx");
        for (const [i, { path }] of this.sources.files.entries()) {
          signal?.throwIfAborted();
          progress?.(path);
          const document = await readDocx(i, this.sources, this.index, signal);
          if (!document) continue;
          const { entryKey, contentMarkdown, resources, references } = document;
          const note = { key: "", path, entryKey, notebookKey: "", title: stem(path), tags: [], resources, references };
          await this.saveNote(note);
          await this.index.put("raw", `docx:${note.key}`, contentMarkdown);
        }
        return this.summary();
      }
      if (this.format === "markdown" && !this.options.markdownRootName) await this.index.put("alias", MARKDOWN_DESTINATION_REQUIRED, true);
      await this.sources.scan(signal, progress, this.format === "notion");
      if (converted) {
        for (const path of converted.folders) await this.notebook(path);
        for (const { path, entryKey, title, spreadsheet } of converted.notes) {
          signal?.throwIfAborted();
          if (!await this.index.get("entry", entryKey)) throw new Error("missingNote");
          await this.saveNote({ key: "", path, title, spreadsheet, entryKey, notebookKey: await this.notebook(dirname(path)), tags: [], resources: [] });
        }
      } else for await (const entry of indexItems<SourceEntry>(this.index, "entry")) {
        signal?.throwIfAborted(); progress?.(entry.path);
        if (this.format === "notion" && /\.csv$/i.test(entry.path)) await addIssue(this.index, "notionCsv", entry.path, "warning");
        if (this.format === "flomo") {
          if (!/\.html?$/i.test(entry.path)) continue;
          await this.notebook("flomo");
          await this.index.put("alias", `used:${entry.key}`, true);
          try {
            const { readFlomo } = await import("./flomo");
            for await (const doc of readFlomo(await this.sources.text(entry, signal), entry, path => this.index.get<SourceEntry>("entry", path), signal, this.skipInvalidAttachments)) {
              if (doc.error) { await addIssue(this.index, doc.error.split(":")[0]!, doc.note.path, "error", doc.error); continue; }
              for (const warning of doc.warnings ?? []) await addIssue(this.index, warning.code, doc.note.path, "warning", warning.detail);
              await this.saveNote(doc.note);
              await this.index.put("raw", `flomo:${doc.note.key}`, doc.contentMarkdown);
              for (const resource of doc.note.resources) await this.index.put("alias", `used:${resource.entryKey}`, true);
            }
          } catch (error) { signal?.throwIfAborted(); await addIssue(this.index, "invalidFlomo", entry.path, "error", String(error)); }
        } else if (this.format === "evernote") {
          if (/\.notes$/i.test(entry.path)) { await addIssue(this.index, "notesFormat", entry.path); continue; }
          if (!/\.enex$/i.test(entry.path)) continue;
          const notebookKey = await this.notebook(entry.path.replace(/\.enex$/i, ""));
          try {
            for await (const raw of readEnex(this.sources.bytes(entry, signal), entry.key)) {
              const resources = raw.resources.filter((res, i, all) => all.findIndex(other => other.hash === res.hash) === i);
              const note: ImportNote = { key: "", path: `${entry.path} / ${raw.title}`, notebookKey, title: raw.title.trim() || stem(entry.path), tags: [...new Set(raw.tags.filter(Boolean))], createdAt: importTime(raw.created), updatedAt: importTime(raw.updated), resources, entryKey: entry.key, ordinal: raw.ordinal };
              if (note.title.length > 160) {
                note.originalTitle = note.title;
                note.title = note.title.slice(0, 160).replace(/[\uD800-\uDBFF]$/, "");
                await addIssue(this.index, "titleShortened", note.path, "warning");
              }
              const skipInvalid = this.skipInvalidAttachments;
              if (skipInvalid) {
                note.skippedResources = resources.filter(invalidImportResourceSize);
                note.resources = resources.filter(resource => !invalidImportResourceSize(resource));
                for (const resource of note.skippedResources) await addIssue(this.index, "skippedResource", note.path, "warning", `${resource.filename} (${resource.byteSize} bytes)`);
              }
              for (const match of raw.content.matchAll(/<en-media\b[^>]*\bhash=["']([^"']+)["']/gi)) if (!resources.some(res => res.hash === match[1])) {
                await addIssue(this.index, skipInvalid ? "skippedMissingResource" : "missingResource", note.path, skipInvalid ? "warning" : "error", match[1]);
              }
              await this.saveNote(note);
            }
          } catch (error) { signal?.throwIfAborted(); await addIssue(this.index, "invalidEnex", entry.path, "error", String(error)); }
        } else if (this.format === "markdown" && this.options.explicitTextFiles && isLiteralNoteFile(entry.path)) {
          await this.saveNote({ key: "", path: entry.path, entryKey: entry.key, title: basename(entry.path),
            notebookKey: await this.notebook(dirname(entry.path)), resources: [], tags: [] });
        } else if (/\.(?:md|markdown)$/i.test(entry.path)) {
          if (this.format === "joplin") {
            if (!await this.rawBinaryId(entry)) await this.indexRaw(entry, signal);
          } else {
            // Markdown in a SiYuan assets directory is read only as an attachment.
            if (this.format === "siyuan" && isSiYuanAsset(entry.path)) continue;
            const markdown = await this.sources.text(entry, signal);
            const meta = await readMarkdownMetadata(markdown, stem(entry.path), this.index, entry.path, this.format, {
              skipInvalidProperties: this.skipInvalidAttachments,
            });
            if ("skipped" in meta) {
              await this.index.put("alias", `note:${entry.key}`, true);
              continue;
            }
            const note: ImportNote = { key: "", path: entry.path, entryKey: entry.key, notebookKey: await this.notebook(dirname(entry.path)), resources: [], ...meta };
            await this.saveNote(note);
          }
        }
      }
      if (this.format === "joplin") {
        // Resource-folder Markdown may be an attachment, a renamed RAW record,
        // or an ordinary note. Read it only after other RAW records identify payloads.
        for await (const entry of indexItems<SourceEntry>(this.index, "entry")) {
          signal?.throwIfAborted();
          if (/\.(?:md|markdown)$/i.test(entry.path) && await this.rawBinaryId(entry) && !await this.isRawPayload(entry)) await this.indexRaw(entry, signal);
        }
        await this.scanRaw(signal);
        for await (const entry of indexItems<SourceEntry>(this.index, "entry")) {
          signal?.throwIfAborted();
          if (!/\.(?:md|markdown)$/i.test(entry.path)) continue;
          if (await this.index.get("alias", `raw:${entry.key}`) || await this.isRawPayload(entry)) continue;
          const markdown = await this.sources.text(entry, signal);
          const meta = await readMarkdownMetadata(markdown, stem(entry.path), this.index, entry.path, this.format, {
            skipInvalidProperties: this.skipInvalidAttachments,
          });
          if ("skipped" in meta) {
            await this.index.put("alias", `note:${entry.key}`, true);
            continue;
          }
          await this.saveNote({ key: "", path: entry.path, entryKey: entry.key, notebookKey: await this.notebook(dirname(entry.path)), resources: [], ...meta });
        }
      }
      if (this.format !== "evernote" && this.format !== "flomo") {
        for await (const note of indexItems<ImportNote>(this.index, "note")) {
          signal?.throwIfAborted();
          if (note.spreadsheet) continue;
          const doc = await this.readNote(note.key, signal);
          const refs = findImportReferences(doc.contentMarkdown);
          const resources = new Map<string, ImportResource>();
          for (const ref of refs) {
            const resource = await this.resolveReference(note, ref);
            if (resource) {
              ref.resourceKey = resource.key; resources.set(resource.key, resource);
              if (ref.wiki && !resource.mimeType.startsWith("image/")) {
                ref.image = false;
                if (ref.label === ref.href) ref.label = resource.filename;
              }
            }
          }
          note.references = refs;
          // Validate resources here; metadata was validated before reference resolution.
          const validResources: ImportResource[] = [];
          for (const resource of resources.values()) {
            if (invalidImportResourceSize(resource)) {
              if (this.skipInvalidAttachments) {
                for (const ref of refs) if (ref.resourceKey === resource.key) delete ref.resourceKey;
                await addIssue(this.index, "skippedResource", note.path, "warning", `${resource.filename} (${resource.byteSize} bytes)`);
                continue;
              }
              await addIssue(this.index, "resourceSize", note.path, "error", resource.filename);
            }
            validResources.push(resource);
            if (this.format !== "markdown") await this.index.put("alias", `used:${resource.entryKey}`, true);
          }
          note.resources = validResources;
          await this.index.put("note", note.key, note);
        }
      }
      if ((this.format === "obsidian" && this.options.includeUnreferencedAttachments !== false) || this.format === "notion") {
        for await (const entry of indexItems<SourceEntry>(this.index, "entry")) {
          signal?.throwIfAborted();
          // Import recognizable user documents/media, never hidden/config/cache files.
          if (entry.path.split("/").some(part => part.startsWith(".") || /^(?:node_modules|cache|caches|__pycache__)$/i.test(part))) continue;
          // Preserve database exports verbatim; do not pretend to reconstruct
          // Notion relations, formulas or views from CSV.
          if (this.format === "notion" && !/\.csv$/i.test(entry.path)) continue;
          if (!/\.(?:png|jpe?g|gif|webp|svg|avif|bmp|pdf|txt|csv|mp3|mp4|wav|m4a|ogg|webm|mov|docx?|xlsx?|pptx?|epub|zip)$/i.test(entry.path)) continue;
          if (await this.index.get("alias", `used:${entry.key}`)) continue;
          const resource: ImportResource = { key: entry.key, entryKey: entry.key, filename: basename(entry.path), mimeType: mimeFromName(entry.path), byteSize: entry.size };
          if (invalidImportResourceSize(resource) && this.skipInvalidAttachments) {
            await addIssue(this.index, "skippedResource", entry.path, "warning", `${resource.filename} (${resource.byteSize} bytes)`);
            continue;
          }
          const label = resource.filename.replace(/[\\`*_[\]<>!]/g, "\\$&");
          const href = encodeURIComponent(resource.filename).replace(/[!'()*]/g, char => `%${char.charCodeAt(0).toString(16)}`);
          const attachmentMarkdown = `${resource.mimeType.startsWith("image/") ? "!" : ""}[${label}](${href})`;
          const references = findImportReferences(attachmentMarkdown).map(ref => ({ ...ref, resourceKey: resource.key }));
          const title = this.format === "notion" ? markdownExportName(this.format, stem(entry.path), true) : resource.filename;
          await this.saveNote({ key: "", path: entry.path, entryKey: entry.key, notebookKey: await this.notebook(dirname(entry.path)), title, tags: [], resources: [resource], references, attachmentMarkdown });
        }
      }
      if (this.format === "notion" || this.format === "siyuan") {
        for await (const entry of indexItems<SourceEntry>(this.index, "entry")) {
          signal?.throwIfAborted();
          if (!await this.index.get("alias", `note:${entry.key}`) && !await this.index.get("alias", `used:${entry.key}`)) {
            const unsupported = /\.(?:sy|zip)$/i.test(entry.path);
            await addIssue(this.index, unsupported ? "markdownExportRequired" : "unusedResource", entry.path, unsupported ? "error" : "warning");
          }
        }
      }
      if (!converted?.hasOptionalSheets && !await this.index.count("note")) await addIssue(this.index, "noNotes", "");
    } catch (error) {
      signal?.throwIfAborted();
      await addIssue(this.index, "invalidArchive", "", "error", error instanceof Error ? error.message : String(error));
    }
    return this.summary();
  }
  private async summary(): Promise<ImportSummary> {
    let resources = 0, errors = 0, warnings = 0;
    for await (const note of indexItems<ImportNote>(this.index, "note")) resources += note.resources.length;
    for await (const issue of indexItems<ImportIssue>(this.index, "issue")) {
      if (issue.severity === "error") errors++;
      else warnings++;
    }
    return { id: this.id, format: this.format, notes: await this.index.count("note"), notebooks: await this.index.count("notebook"), resources, errors, warnings };
  }
  private async rawFolder(id: string) {
    if (!id) return this.notebook("");
    const chain: RawItem[] = [];
    const visited = new Set<string>();
    while (id) {
      if (visited.has(id)) throw new Error("cyclicNotebook");
      visited.add(id);
      const item = await this.index.get<RawItem>("raw", id);
      // Selected-note/subtree exports retain IDs of excluded ancestors.
      if (!item) break;
      if (item.props.type_ !== "2") throw new Error("missingNotebook");
      chain.push(item); id = item.props.parent_id ?? "";
    }
    let parentKey: string | null = null;
    for (const item of chain.reverse()) {
      // Hierarchical ID keys preserve distinct names and parent-first pagination.
      const key: string = parentKey ? `${parentKey}/${item.key}` : `joplin:${item.key}`;
      if (!await this.index.get("notebook", key)) {
        await this.index.put<ImportNotebook>("notebook", key, { key, name: item.title, parentKey });
        if (!item.title.trim() || item.title.length > 80) await addIssue(this.index, "notebookName", item.title);
      }
      parentKey = key;
    }
    return parentKey ?? this.notebook("");
  }
  private async scanRaw(signal?: AbortSignal) {
    for await (const item of indexItems<RawItem>(this.index, "raw")) {
      signal?.throwIfAborted();
      if (item.props.type_ === "6") {
        const tag = await this.index.get<RawItem>("raw", item.props.tag_id!);
        if (!tag) { await addIssue(this.index, "missingTag", item.entryKey); continue; }
        const tags = await this.index.get<string[]>("rawTag", item.props.note_id!) ?? [];
        await this.index.put("rawTag", item.props.note_id!, [...tags, tag.title]);
      }
    }
    for await (const item of indexItems<RawItem>(this.index, "raw")) {
      signal?.throwIfAborted();
      try {
        if (item.props.type_ === "2") await this.rawFolder(item.key);
        if (item.props.type_ !== "1") continue;
        const note: ImportNote = {
          key: "", path: item.title || item.entryKey, entryKey: item.entryKey,
          notebookKey: await this.rawFolder(item.props.parent_id ?? ""), title: item.title,
          tags: await this.index.get<string[]>("rawTag", item.key) ?? [],
          createdAt: importTime(item.props.user_created_time || item.props.created_time),
          updatedAt: importTime(item.props.user_updated_time || item.props.updated_time),
          resources: [], raw: true,
        };
        await this.saveNote(note);
      } catch (error) { await addIssue(this.index, "invalidJoplin", item.entryKey, "error", String(error)); }
    }
  }
  private async resolveReference(note: ImportNote, ref: ImportReference): Promise<ImportResource | undefined> {
    let href = ref.href;
    if (this.format === "markdown" && ref.wiki) {
      await addIssue(this.index, "noteLink", note.path, "warning", href);
      return;
    }
    if (this.format === "siyuan" && /^siyuan:\/\/blocks\//i.test(href)) {
      await addIssue(this.index, "noteLink", note.path, "warning", href);
      return;
    }
    if (/^(?:https?:|mailto:|tel:|data:|#|\/\/)/i.test(href)) return;
    // Keep file/drive forms in local-path validation; other URI targets are not opened.
    if (!ref.wiki && /^[a-z][a-z0-9+.-]*:/i.test(href) && !/^(?:file:|[a-z]:)/i.test(href)) return;
    if (this.format === "joplin" && /^:\/[0-9a-f]{32}/i.test(href)) {
      const suffixAt = ref.wiki ? href.indexOf("#") : href.search(/[?#]/);
      ref.suffix = suffixAt === -1 ? "" : href.slice(suffixAt);
      const id = href.slice(2, suffixAt === -1 ? undefined : suffixAt);
      const item = await this.index.get<RawItem>("raw", id);
      if (item?.props.type_ === "1") { await addIssue(this.index, "noteLink", note.path, "warning", href); return; }
      const binary = await this.index.get<SourceEntry>("rawBinary", id);
      if (!binary) {
        await addIssue(this.index, this.skipInvalidAttachments ? "missingAttachment" : "missingResource", note.path, this.skipInvalidAttachments ? "warning" : "error", href);
        return;
      }
      return { key: binary.key, entryKey: binary.key, filename: item?.title || basename(binary.path), mimeType: item?.props.mime || mimeFromName(binary.path), byteSize: binary.size };
    }
    try {
      const suffixAt = ref.wiki ? href.indexOf("#") : href.search(/[?#]/);
      ref.suffix = suffixAt === -1 ? "" : href.slice(suffixAt);
      href = suffixAt === -1 ? href : href.slice(0, suffixAt);
      if (!ref.wiki) href = decodeURIComponent(href.replace(/%(?![0-9a-f]{2})/ig, "%25"));
      if (!href || /^[a-z][a-z0-9+.-]*:/i.test(href)) throw new Error("outsideRoot");
      const relative = normalPath(href.startsWith("/") ? href.slice(1) : [dirname(note.entryKey), href].filter(Boolean).join("/"));
      const explicitRelative = /^\.\.?\//.test(href);
      const source = this.format === "obsidian" ? await this.index.get<SourceEntry>("entry", note.entryKey) : undefined;
      const prefix = source ? this.sources.archiveRoot(source) : "";
      const root = !explicitRelative && (ref.wiki || this.format === "obsidian") ? normalPath([prefix, href.replace(/^\//, "")].filter(Boolean).join("/")) : undefined;
      const rootFirst = this.format === "obsidian" && !explicitRelative && href.includes("/");
      let entry = await this.index.get<SourceEntry>("entry", rootFirst ? root! : relative);
      if (!entry && root) entry = await this.index.get<SourceEntry>("entry", rootFirst ? relative : root);
      if (!entry && this.format === "siyuan" && href.startsWith("assets/")) {
        // SiYuan exports use an assets directory at the export root. Find the
        // nearest ancestor's exact path, never a global basename match.
        let parent = dirname(note.entryKey);
        while (!entry) {
          entry = await this.index.get<SourceEntry>("entry", [parent, href].filter(Boolean).join("/"));
          if (!parent) break;
          parent = dirname(parent);
        }
      }
      if (!entry && ref.wiki && !href.includes("/")) {
        const candidates = await this.index.get<string[]>("alias", href) ?? [];
        if (candidates.length > 1) { await addIssue(this.index, "ambiguousResource", note.path, "error", href); return; }
        if (candidates[0]) entry = await this.index.get<SourceEntry>("entry", candidates[0]);
      }
      if (!entry && ref.wiki && !/\.[^/]+$/.test(href)) {
        await addIssue(this.index, "noteLink", note.path, "warning", href); return;
      }
      const isMarkdownAsset = this.format === "siyuan" && isSiYuanAsset(relative);
      if (!entry && !isMarkdownAsset && /\.(?:md|markdown)$/i.test(href)) { await addIssue(this.index, "noteLink", note.path, "warning", href); return; }
      if (!entry) {
        const allowMissing = this.skipInvalidAttachments || this.format === "notion" || this.format === "siyuan" || this.format === "markdown";
        await addIssue(this.index, allowMissing ? "missingAttachment" : "missingResource", note.path, allowMissing ? "warning" : "error", ref.href);
        return;
      }
      const targetNote = await this.index.get<string>("alias", `note:${entry.key}`);
      if (targetNote) {
        if (this.format === "markdown" && !ref.image) {
          ref.noteKey = targetNote;
          if (ref.suffix) await addIssue(this.index, "noteLinkLocation", note.path, "warning", ref.href);
        } else {
          await addIssue(this.index, "noteLink", note.path, "warning", href);
        }
        return;
      }
      return { key: entry.key, entryKey: entry.key, filename: basename(entry.path), mimeType: mimeFromName(entry.path), byteSize: entry.size };
    } catch { await addIssue(this.index, "outsideRoot", note.path, "error", ref.href); }
  }
  async readNote(key: string, signal?: AbortSignal): Promise<ImportDocument> {
    signal?.throwIfAborted();
    if (this.prepared?.note.key === key) return this.prepared;
    const note = await this.index.get<ImportNote>("note", key);
    if (!note) throw new Error("missingNote");
    if (this.format === "flomo" || this.format === "docx") {
      const contentMarkdown = await this.index.get<string>("raw", `${this.format}:${key}`);
      if (contentMarkdown === undefined) throw new Error("missingNote");
      return { note, contentMarkdown };
    }
    if (note.attachmentMarkdown !== undefined) return { note, contentMarkdown: note.attachmentMarkdown };
    const entry = await this.index.get<SourceEntry>("entry", note.entryKey);
    if (!entry) throw new Error("missingNote");
    if (this.format === "evernote") {
      let reader = this.enexReaders.get(entry.key);
      if (!reader || reader.ordinal >= note.ordinal!) {
        await reader?.iterator.return(undefined);
        reader = { iterator: readEnex(this.sources.bytes(entry, signal), entry.key, this.index, note.ordinal), ordinal: -1 };
        this.enexReaders.set(entry.key, reader);
      }
      let raw: EnexNote | undefined;
      while (reader.ordinal < note.ordinal!) {
        const next = await reader.iterator.next();
        if (next.done) throw new Error("missingNote");
        raw = next.value; reader.ordinal = raw.ordinal;
      }
      if (!raw) throw new Error("missingNote");
      const retained = new Set(note.resources.map(resource => resource.key));
      for (const resource of raw.resources) if (!retained.has(resource.key)) {
        for (let i = 0; i < (resource.chunks ?? 0); i++) await this.index.remove("chunk", `${resource.key}:${i}`);
      }
      this.prepared = { note: { ...note, resources: note.resources.map(res => ({ ...res, chunks: raw!.resources.find(item => item.key === res.key)?.chunks ?? 0 })) }, contentMarkdown: "", enml: raw.content };
      return this.prepared;
    }
    let text = await this.sources.text(entry, signal);
    if (note.spreadsheet) return { note, contentMarkdown: text };
    if (this.format === "markdown" && this.options.explicitTextFiles && isLiteralNoteFile(entry.path)) {
      // Never interpret front matter, links or markup in a literal document. Its own
      // backticks must not be able to close the fence and inject Markdown.
      let width = 3;
      for (const match of text.matchAll(/`+/g)) width = Math.max(width, match[0].length + 1);
      const fence = "`".repeat(width);
      const language = /\.html?$/i.test(entry.path) ? HTML_NOTE_LANGUAGE : "text";
      return { note, contentMarkdown: fence + language + "\n" + text + "\n" + fence };
    }
    const localImagesOnly = this.format === "markdown";
    const mediaTag = localImagesOnly ? /<img(?=[\s/>])/i : /<(?:img|audio|video|source)\b/i;
    if ((localImagesOnly || this.format === "notion" || this.format === "siyuan") && mediaTag.test(text)) {
      const { normalizeExportMedia } = await import("./markdown-export-html");
      text = normalizeExportMedia(text, localImagesOnly ? "local-images" : "all");
    }
    return { note, contentMarkdown: note.raw ? readRaw(text)!.body : text };
  }
  async readResourcePart(resource: ImportResource, start: number, end: number, signal?: AbortSignal): Promise<Uint8Array<ArrayBuffer>> {
    signal?.throwIfAborted();
    const bytes = new ImportByteStore(this.index, "chunk", resource.key);
    if (!resource.enex && !this.staged.has(resource.key)) {
      const entry = await this.index.get<SourceEntry>("entry", resource.entryKey!);
      if (!entry) throw new Error("missingResource");
      await bytes.stage(this.sources.bytes(entry, signal));
      this.staged.add(resource.key);
    }
    return bytes.read(start, end);
  }
  async releaseNote(note: ImportNote) {
    for (const res of note.resources) {
      for (let i = 0; i < Math.ceil(res.byteSize / IMPORT_CHUNK_BYTES); i++) await this.index.remove("chunk", `${res.key}:${i}`);
      this.staged.delete(res.key);
    }
    if (this.prepared?.note.key === note.key) this.prepared = undefined;
  }
  async finishReading() {
    for (const reader of this.enexReaders.values()) await reader.iterator.return(undefined).catch(() => {});
    this.enexReaders.clear(); this.prepared = undefined; this.staged.clear();
    await this.index.clearKind("chunk");
  }
  async close() {
    await this.finishReading();
    await this.sources.close(); await this.index.clear();
  }
}
