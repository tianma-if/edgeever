import { NoteImportSession } from "@edgeever/shared/note-import";
import type { ImportFile, ImportIndex } from "@edgeever/shared/note-import/types";
import { readLakebook, joinPath, uniquePath } from "../../../../../packages/shared/src/note-import/lakebook";
import { lakeMarkdown } from "../../../../../packages/shared/src/note-import/yuque-html";
import { addIssue, dirname, normalPath } from "../../../../../packages/shared/src/note-import/sources";
import { readYuqueSheets, type YuqueSheet } from "./yuque-sheet";

type SheetChoice = Omit<YuqueSheet, "markdown"> & { path: string; selected: boolean };
export type YuquePreview = { sheets: SheetChoice[]; skipped: number; external: number };

function localUrl(path: string) {
  return "/" + path.split("/").map(part => encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")).join("/");
}

export async function scanYuque(files: ImportFile[], index: ImportIndex, id: string, selected: string[], signal: AbortSignal, progress: (path: string) => void) {
  const book = await readLakebook(files, signal, progress);
  const yuque: YuquePreview = { sheets: [], skipped: 0, external: 0 };
  const notes: { title: string; path: string; entryKey: string; spreadsheet: boolean; source: string }[] = [];
  const folders = new Set<string>();
  const paths = new Set<string>();
  const selectedPaths = new Set(selected);
  const targets = new Map<string, string>();
  const inputs: ImportFile[] = [];
  const skip = async (path: string, code: string) => {
    yuque.skipped++;
    await addIssue(index, code, path, "warning");
  };
  for (const node of book.nodes) {
    signal.throwIfAborted();
    const { path, title, slug, type } = node;
    if (type === "TITLE") {
      folders.add(path);
      continue;
    }
    const doc = book.docs.get(slug);
    if (type !== "DOC" || !doc) {
      await skip(path, "yuqueUnsupported");
      continue;
    }
    if (!doc.body && !doc.body_asl) {
      await skip(path, "yuqueNoBody");
      continue;
    }
    if (doc.type === "Sheet" && doc.format === "lakesheet") {
      const sheets = await readYuqueSheets(doc.body ?? "", signal).catch(() => null);
      signal.throwIfAborted();
      if (!sheets) {
        await skip(path, "yuqueInvalidSheet");
        continue;
      }
      for (const [i, sheet] of sheets.entries()) {
        if (!sheet) {
          await skip(path + " · " + (i + 1), "yuqueInvalidSheet");
          continue;
        }
        const label = sheets.length > 1 ? title + " · " + sheet.name : title;
        const key = uniquePath(paths, dirname(path), label) + ".md";
        const { markdown, ...info } = sheet;
        const include = selectedPaths.has(key);
        yuque.sheets.push({ ...info, name: sheets.length > 1 ? key.slice(0, -3) : path + " · " + sheet.name, path: key, selected: include });
        if (!include) continue;
        const entryKey = "_docs/" + id + "-" + notes.length + ".md";
        if (sheets.length === 1) targets.set(slug, entryKey);
        notes.push({ title: label, path: key, entryKey, spreadsheet: true, source: markdown() });
      }
      continue;
    }
    if (doc.type !== "Doc" || doc.format !== "lake" || typeof (doc.body_asl || doc.body) !== "string") {
      await skip(path, "yuqueUnsupported");
      continue;
    }
    const key = uniquePath(paths, dirname(path), title) + ".md";
    const entryKey = "_docs/" + id + "-" + notes.length + ".md";
    targets.set(slug, entryKey);
    notes.push({ title, path: key, entryKey, spreadsheet: false, source: doc.body_asl || doc.body! });
  }
  const used = new Set<string>();
  const prefix = book.url.replace(/\/+$/, "") + "/";
  const rootPrefix = "/" + prefix.replace(/^https?:\/\/[^/]+/i, "").replace(/^\/+/, "");
  function resolve(href: string, media: boolean) {
    const [bare] = href.split(/[?#]/);
    if (!bare) return;
    let path: string;
    try { path = decodeURIComponent(bare); } catch { return; }
    const slug = book.url && path.startsWith(prefix) ? path.slice(prefix.length)
      : book.url && path.startsWith(rootPrefix) ? path.slice(rootPrefix.length) : path.replace(/^\.\//, "");
    const target = targets.get(slug);
    if (!media && target) return localUrl(target) + href.slice(bare.length);
    if (/^(https?:)?\/\//i.test(path)) {
      yuque.external++;
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(path)) return;
    const resource = normalPath(path.replace(/^\//, ""));
    if (book.resources.has(resource)) {
      used.add(resource);
      return localUrl(joinPath("_resources", resource));
    }
  }
  const converted = [];
  for (const note of notes) {
    signal.throwIfAborted();
    const { source, ...descriptor } = note;
    let text = source;
    if (!note.spreadsheet) {
      const { markdown, unsupported } = lakeMarkdown(source, resolve);
      if (unsupported) await addIssue(index, "yuqueCards", note.path, "warning", String(unsupported));
      if (!markdown.trim()) {
        await skip(note.path, "yuqueNoBody");
        continue;
      }
      text = markdown;
    }
    inputs.push({ path: note.entryKey, file: new File([text], note.entryKey), expandArchive: false });
    converted.push(descriptor);
  }
  for (const [path, file] of book.resources) {
    if (used.has(path)) inputs.push({ path: joinPath("_resources", path), file, expandArchive: false });
    else await skip(path, "unusedResource");
  }
  if (yuque.sheets.some(sheet => sheet.selected)) await index.put("alias", "yuque:hasSheets", true);
  const session = new NoteImportSession("markdown", inputs, index, id, { markdownRootName: book.name });
  const summary = await session.scan(signal, progress, { folders: [...folders], notes: converted, hasOptionalSheets: yuque.sheets.length > 0 });
  return { session, summary: { ...summary, yuque } };
}
