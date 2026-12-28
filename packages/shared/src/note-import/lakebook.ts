import { parseDocument } from "yaml";
import { MemoryImportIndex, indexItems } from "./index-store";
import { basename, dirname, ImportSources, stem } from "./sources";
import type { ImportFile, SourceEntry } from "./types";

type LakeNode = { type: string; title: string; path: string; slug: string; docId?: unknown };
type LakeDoc = { type?: string; format?: string; slug?: string; id?: unknown; body?: string; body_asl?: string };

const segment = (name: string) => name.replace(/[\\/\0\r\n]/g, " ").trim().replace(/^\.+$/, "_");
export const joinPath = (dir: string, name: string) => dir ? dir + "/" + name : name;

export function uniquePath(used: Set<string>, dir: string, name: string) {
  const base = joinPath(dir, segment(name));
  let path = base;
  for (let i = 2; used.has(path); i++) path = base + " (" + i + ")";
  used.add(path);
  return path;
}

function navigation(source: string) {
  const yaml = parseDocument(source, { schema: "core" });
  if (yaml.errors.length || yaml.warnings.length) throw new Error("invalidLakebook");
  const toc = yaml.toJS({ maxAliasCount: 0 });
  if (!Array.isArray(toc)) throw new Error("invalidLakebook");
  const paths = new Set<string>();
  const ids = new Set<string>();
  const nodes: LakeNode[] = [];
  const stack: { uuid: string; path: string }[] = [];
  for (const item of toc) {
    if (item.type === "META") continue;
    const { uuid, type, title, level, parent_uuid: parent } = item;
    if (typeof uuid !== "string" || !uuid || ids.has(uuid) || typeof type !== "string" || typeof title !== "string" || !segment(title)) throw new Error("invalidLakebook");
    const depth = level ?? (parent ? stack.findIndex(entry => entry.uuid === parent) + 1 : 0);
    if (!Number.isInteger(depth) || depth < 0 || depth > stack.length) throw new Error("invalidLakebook");
    stack.length = depth;
    const ancestor = stack.at(-1);
    if (parent != null && parent !== (ancestor?.uuid ?? "")) throw new Error("invalidLakebook");
    const slug = String(item.url ?? "");
    if (type === "DOC" && (!slug || /[\\/\0]/.test(slug) || slug === "$meta")) throw new Error("invalidLakebook");
    const node = { type, title, path: uniquePath(paths, ancestor?.path ?? "", title), slug, docId: item.doc_id };
    ids.add(uuid);
    nodes.push(node);
    stack.push({ uuid, path: node.path });
  }
  return nodes;
}

export async function readLakebook(files: ImportFile[], signal: AbortSignal, progress: (path: string) => void) {
  if (files.length !== 1 || !/\.lakebook$/i.test(files[0]!.file.name)) throw new Error("invalidLakebook");
  const file = files[0]!.file;
  const index = new MemoryImportIndex();
  const archive = new ImportSources([{ path: file.name, file, tar: true }], index, true);
  await archive.scan(signal, progress);
  if (await index.count("issue")) throw new Error("invalidLakebook");
  const entries = new Map<string, SourceEntry>();
  for await (const entry of indexItems<SourceEntry>(index, "entry")) entries.set(entry.path, entry);
  const metadata = [...entries.values()].filter(entry => basename(entry.path) === "$meta.json");
  if (metadata.length !== 1) throw new Error("invalidLakebook");
  const meta = metadata[0]!;
  const root = dirname(meta.path);
  const envelope = JSON.parse(await archive.text(meta, signal));
  const { book } = JSON.parse(envelope.meta);
  const nodes = navigation(book.tocYml);
  if (!nodes.length) throw new Error("invalidLakebook");
  const docs = new Map<string, LakeDoc>();
  entries.delete(meta.path);
  for (const node of nodes) {
    if (node.type !== "DOC") continue;
    signal.throwIfAborted();
    const path = joinPath(root, node.slug + ".json");
    const entry = entries.get(path);
    if (!entry) throw new Error("invalidLakebook");
    const { doc } = JSON.parse(await archive.text(entry, signal));
    if (!doc || (doc.slug != null && String(doc.slug) !== node.slug)
      || (node.docId != null && doc.id != null && String(node.docId) !== String(doc.id))) throw new Error("invalidLakebook");
    docs.set(node.slug, doc);
    entries.delete(path);
  }
  const resources = new Map<string, File>();
  for (const entry of entries.values()) {
    const path = root && entry.path.startsWith(root + "/") ? entry.path.slice(root.length + 1) : entry.path;
    if (resources.has(path) || entry.offset == null) throw new Error("invalidLakebook");
    resources.set(path, new File([file.slice(entry.offset, entry.offset + entry.size)], basename(path)));
  }
  return { nodes, docs, resources, name: segment(stem(file.name)), url: typeof book.path === "string" ? book.path : "" };
}
