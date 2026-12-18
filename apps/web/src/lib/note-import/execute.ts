import { ApiRequestError, type createEdgeEverClient } from "@edgeever/client";
import { DEFAULT_MEMO_TITLE, createMemoLinkHref, type MemoDetail } from "@edgeever/shared";
import { importsIntoNotebook, IMPORT_DESTINATION_RESULT_KEY, MARKDOWN_DESTINATION_REQUIRED, type ImportIndex, type ImportNotebook, type ImportNote, type ImportNoteResult, type ImportReader, type ImportRunResult, type ImportIssue } from "@edgeever/shared/note-import/types";
import { indexItems } from "../../../../../packages/shared/src/note-import/index-store";
import { findImportReferences, rewriteImportMarkdown } from "../../../../../packages/shared/src/note-import/references";
import { resourceLinkToMarkdown } from "../../../../../packages/shared/src/resource-links";
import { escapeImportText } from "../../../../../packages/shared/src/note-import/metadata";

export type ImportProgress = {
  phase: "folders" | "notes" | "resources" | "links" | "refresh"; path: string; completed: number; total: number; unit?: "bytes";
  counts?: {
    notebooks: { completed: number; total: number };
    notes: { completed: number; total: number };
    resources: { completed: number; total: number };
  };
};
type ImportClient = Pick<ReturnType<typeof createEdgeEverClient>, "getImportCapabilities" | "listNotebooks" | "createNotebook" | "importMemos" | "uploadMemoResourceParts" | "getMemo" | "createMemoEditSession" | "updateMemo" | "listResources">;
type FolderResult = { id?: string; uncertain?: boolean };
const statusOf = (error: unknown) => typeof error === "object" && error && "status" in error ? Number(error.status) : undefined;
const conflict = () => new Error("importConflict");
const isMemoEditConflict = (error: unknown) => error instanceof Error && (
  error.message === "importConflict" ||
  error instanceof ApiRequestError && (error.code === "revision_conflict" || error.code === "edit_session_conflict")
);
const sameBase = (a: ImportNoteResult["memo"], b: ImportNoteResult["memo"]) => a.revision === b.revision && a.contentHash === b.contentHash;
const memoBaseline = ({ id, notebookId, revision, contentHash, createdAt, updatedAt }: MemoDetail): ImportNoteResult["memo"] => ({ id, notebookId, revision, contentHash, createdAt, updatedAt });
const intendedWriteApplied = (state: ImportNoteResult, current: MemoDetail) =>
  state.intendedMarkdown !== undefined && current.contentMarkdown === state.intendedMarkdown
  && current.createdAt === state.memo.createdAt && current.updatedAt === state.memo.updatedAt;

export const executeNoteImport = async (input: {
  reader: ImportReader; index: ImportIndex; client: ImportClient;
  parentId?: string | null; signal?: AbortSignal;
  existingExternalIds?: readonly string[];
  concurrency?: number;
  convertEnml: (source: string, resources?: ImportNote["resources"]) => string;
  pauseSync?: () => Promise<() => void>; refresh?: () => Promise<void>;
  onProgress?: (progress: ImportProgress) => void;
}): Promise<ImportRunResult> => {
  const { reader, index, client, onProgress } = input;
  // A worker failure must stop in-flight siblings promptly without changing
  // the user's own cancellation signal.
  const importAbort = new AbortController();
  const signal = input.signal ? AbortSignal.any([input.signal, importAbort.signal]) : importAbort.signal;
  const result: ImportRunResult = { completed: 0, failed: 0, resources: 0, cancelled: false, syncPending: false };
  let release: (() => void) | undefined;
  let writesStarted = false;
  for await (const issue of indexItems<ImportIssue>(index, "issue")) if (issue.severity === "error") throw new Error("preflightErrors");
  const existingExternalIds = reader.format === "tolaria" ? new Set(input.existingExternalIds ?? []) : new Set<string>();
  let total = await index.count("note");
  if (existingExternalIds.size) {
    total = 0;
    for await (const note of indexItems<ImportNote>(index, "note")) {
      if (!existingExternalIds.has(note.externalId ?? note.key)) total++;
    }
  }
  signal?.throwIfAborted();
  const capabilities = await client.getImportCapabilities();
  if (capabilities.protocolVersion !== 1 || !capabilities.formats.includes(reader.format)) throw new Error("unsupportedImportServer");
  const directToNotebook = importsIntoNotebook(reader.format);
  if (directToNotebook && !input.parentId && (reader.format !== "markdown" || await index.get("alias", MARKDOWN_DESTINATION_REQUIRED))) throw new Error("chooseMarkdownDestination");
  const needsExistingNotebooks = Boolean(input.parentId) || reader.format === "tolaria";
  const existingNotebooks = needsExistingNotebooks ? (await client.listNotebooks()).notebooks : [];
  if (input.parentId && !existingNotebooks.some(nb => nb.id === input.parentId)) throw new Error("missingParent");
  // Reselecting a Tolaria vault must reuse its notebooks. Prefer a populated
  // match over empty copies left by earlier import attempts.
  const reusableFolders = new Map<string, string>();
  if (reader.format === "tolaria") {
    for (const notebook of [...existingNotebooks].sort((a, b) => b.memoCount - a.memoCount || a.createdAt.localeCompare(b.createdAt))) {
      const key = `${notebook.parentId ?? ""}\0${notebook.name}`;
      if (!reusableFolders.has(key)) reusableFolders.set(key, notebook.id);
    }
  }
  let boundDestination = await index.get<{ id: string | null }>("folderResult", IMPORT_DESTINATION_RESULT_KEY);
  if (boundDestination && boundDestination.id !== (input.parentId ?? null)) throw new Error("destinationChanged");
  const bindDestination = async () => {
    if (boundDestination) return;
    const destination = { id: input.parentId ?? null };
    await index.put("folderResult", IMPORT_DESTINATION_RESULT_KEY, destination);
    boundDestination = destination;
  };
  if (!directToNotebook) await bindDestination();
  const folders = await index.count("notebook");
  let foldersDone = 0;
  let foldersTotal = folders;
  const folderMap = new Map<string, ImportNotebook>();
  const folderPlacements = new Map<string, { existingId?: string }>();
  const folderPlacement = (key: string, visiting = new Set<string>()): { existingId?: string } => {
    const cached = folderPlacements.get(key);
    if (cached) return cached;
    const folder = folderMap.get(key);
    if (!folder || visiting.has(key)) return {};
    visiting.add(key);
    const parent = folder.parentKey ? folderPlacement(folder.parentKey, visiting) : { existingId: input.parentId ?? "" };
    const existingId = parent.existingId !== undefined ? reusableFolders.get(`${parent.existingId}\0${folder.name}`) : undefined;
    const placement = existingId ? { existingId } : {};
    folderPlacements.set(key, placement);
    return placement;
  };
  if (reader.format === "tolaria") {
    for await (const folder of indexItems<ImportNotebook>(index, "notebook")) folderMap.set(folder.key, folder);
    for (const key of folderMap.keys()) folderPlacement(key);
    foldersTotal = [...folderPlacements.values()].filter(placement => placement.existingId === undefined).length;
  }
  const ensureFolder = async (key: string): Promise<string> => {
    signal?.throwIfAborted();
    if (!key && directToNotebook && input.parentId) return input.parentId;
    const resultKey = `folder:${key}`;
    const existing = await index.get<FolderResult>("folderResult", resultKey);
    if (existing?.uncertain) throw new Error("uncertainNotebook");
    if (existing?.id) return existing.id;
    const folder = await index.get<ImportNotebook>("notebook", key);
    if (!folder) throw new Error("missingNotebook");
    const parentId = folder.parentKey ? await ensureFolder(folder.parentKey) : input.parentId;
    const folderKey = `${parentId ?? ""}\0${folder.name}`;
    if (reader.format === "tolaria") {
      const reusedId = reusableFolders.get(folderKey);
      if (reusedId) {
        await index.put<FolderResult>("folderResult", resultKey, { id: reusedId });
        return reusedId;
      }
    }
    await bindDestination();
    await index.put<FolderResult>("folderResult", resultKey, { uncertain: true });
    try {
      writesStarted = true;
      const { notebook } = await client.createNotebook({ name: folder.name, parentId });
      if (reader.format === "tolaria") reusableFolders.set(folderKey, notebook.id);
      await index.put<FolderResult>("folderResult", resultKey, { id: notebook.id });
      return notebook.id;
    } catch (error) {
      if (statusOf(error) !== undefined && statusOf(error)! < 500) await index.remove("folderResult", resultKey);
      throw error;
    }
  };
  const saveMarkdown = async (state: ImportNoteResult, current: MemoDetail, markdown: string, beforeWrite: () => void) => {
    if (markdown === current.contentMarkdown) return;
    const { editSession } = await client.createMemoEditSession(state.memo.id);
    if (editSession.baseRevision !== state.memo.revision || editSession.baseContentHash !== state.memo.contentHash) throw conflict();
    state.intendedMarkdown = markdown;
    await index.put("result", state.key, state);
    signal?.throwIfAborted();
    beforeWrite();
    const updated = await client.updateMemo(state.memo.id, {
      contentMarkdown: markdown, expectedRevision: state.memo.revision,
      expectedContentHash: state.memo.contentHash, editSessionId: editSession.id,
      createdAt: state.memo.createdAt, updatedAt: state.memo.updatedAt,
    });
    state.memo = memoBaseline(updated.memo);
  };
  const recordCompletion = async (state: ImportNoteResult, linksPending: boolean) => {
    const finishedState = {
      ...state, complete: !linksPending, linksPending: linksPending || undefined,
      error: undefined, uncertain: false, intendedMarkdown: undefined,
    };
    await index.put("result", state.key, finishedState);
    Object.assign(state, finishedState);
    if (finishedState.complete) {
      result.completed++;
      result.resources += Object.keys(state.urls).length;
    }
  };
  const noteDescriptors: ImportNote[] = [];
  for await (const descriptor of indexItems<ImportNote>(index, "note")) noteDescriptors.push(descriptor);
  let totalResources = 0;
  for (const descriptor of noteDescriptors) {
    if (!existingExternalIds.has(descriptor.externalId ?? descriptor.key)) totalResources += descriptor.resources.length;
  }
  let notesProcessed = 0;
  let resourcesProcessed = 0;
  // Attachments can be shared by several vault notes. Only release staged
  // chunks after the final referring note has completed or failed.
  const stagedResourceUses = new Map<string, number>();
  if (reader.format === "tolaria" || reader.format === "obsidian") {
    for (const descriptor of noteDescriptors) {
      for (const resource of descriptor.resources) {
        stagedResourceUses.set(resource.key, (stagedResourceUses.get(resource.key) ?? 0) + 1);
      }
    }
  }
  const releaseSharedResources = async (note: ImportNote) => {
    for (const resource of note.resources) {
      const remaining = (stagedResourceUses.get(resource.key) ?? 1) - 1;
      stagedResourceUses.set(resource.key, remaining);
      if (remaining > 0) continue;
      await reader.releaseNote({ ...note, resources: [resource] });
    }
  };
  const reportProgress = (progress: Omit<ImportProgress, "counts">) => {
    onProgress?.({
      ...progress,
      counts: {
        notebooks: { completed: foldersDone, total: foldersTotal },
        notes: { completed: notesProcessed, total },
        resources: { completed: resourcesProcessed, total: totalResources },
      },
    });
  };
  try {
    release = await input.pauseSync?.();
    for await (const folder of indexItems<ImportNotebook>(index, "notebook")) {
      const existingFolder = reader.format === "tolaria" && folderPlacements.get(folder.key)?.existingId !== undefined;
      if (!existingFolder) reportProgress({ phase: "folders", path: folder.key || folder.name, completed: foldersDone, total: foldersTotal });
      await ensureFolder(folder.key);
      if (!existingFolder) foldersDone++;
    }
    let nextDescriptor = 0;
    let stopNotes = false;
    const processNote = async (descriptor: ImportNote) => {
      signal?.throwIfAborted();
      if (existingExternalIds.has(descriptor.externalId ?? descriptor.key)) return;
      let state = await index.get<ImportNoteResult>("result", descriptor.key);
      if (state?.complete) { result.completed++; result.resources += Object.keys(state.urls).length; resourcesProcessed += descriptor.resources.length; notesProcessed++; return; }
      if (state?.linksPending) { resourcesProcessed += descriptor.resources.length; notesProcessed++; return; }
      let priorUncertainty = state?.uncertain ?? false;
      let note = descriptor;
      let uploadCompleting = false;
      let createAttempted = false;
      let createBodyRejected = false;
      let finalAttempted = false;
      try {
        reportProgress({ phase: "notes", path: descriptor.path, completed: notesProcessed, total });
        signal?.throwIfAborted();
        const doc = await reader.readNote(descriptor.key, signal);
        note = doc.note;
        const linksPending = note.references?.some(ref => ref.noteKey !== undefined) ?? false;
        let original = doc.enml !== undefined ? input.convertEnml(doc.enml, note.resources) : doc.contentMarkdown;
        if (doc.enml !== undefined) {
          for (const resource of note.resources) if (!original.includes(`evernote-resource:${resource.hash}`)) {
            original += `\n\n${resourceLinkToMarkdown(resource.filename.replace(/[\r\n]+/g, " "), `evernote-resource:${resource.hash}`)}`;
          }
          for (const resource of note.skippedResources ?? []) {
            original += `\n\n${escapeImportText(`[Attachment not imported: ${resource.filename} (${resource.hash}, ${resource.byteSize} bytes)]`)}`;
          }
          if (note.originalTitle) original = `# ${escapeImportText(note.originalTitle)}\n\n${original}`;
        }
        reportProgress({ phase: "notes", path: note.path, completed: notesProcessed, total });
        signal?.throwIfAborted();
        if (!state) {
          const notebookId = await ensureFolder(note.notebookKey);
          await bindDestination();
          createAttempted = true; writesStarted = true;
          const imported = await client.importMemos({
            importId: reader.id,
            format: reader.format,
            notebookId,
            ...(reader.format === "tolaria" ? { resumeExisting: true } : {}),
            items: [{ externalId: note.externalId ?? note.key, title: note.title, tags: note.tags, contentMarkdown: original, createdAt: note.createdAt, updatedAt: note.updatedAt }],
          });
          const item = imported.results[0];
          if (!item?.memo || item.status === "failed") {
            createBodyRejected = item?.status === "failed" && /^D1_ERROR:.*\bSQLITE_TOOBIG\b/.test(item.error ?? "");
            throw new Error(createBodyRejected ? "noteBodyTooLarge" : item?.error || "createFailed");
          }
          const importedMemo = item.memo;
          if (reader.format !== "spreadsheet" && reader.format !== "tolaria" && item.status === "skipped" && (importedMemo.contentMarkdown !== original || importedMemo.title !== (note.title.trim() || DEFAULT_MEMO_TITLE) || JSON.stringify(importedMemo.tags) !== JSON.stringify(note.tags))) throw conflict();
          state = { key: note.key, path: note.path, memo: memoBaseline(importedMemo), urls: {}, complete: false };
          if (reader.format !== "spreadsheet") await index.put("result", note.key, state);
          if (reader.format === "tolaria" && item.status === "skipped") {
            if (note.resources.length === 0 || importedMemo.contentMarkdown !== original) {
              await recordCompletion(state, false);
              resourcesProcessed += note.resources.length;
              notesProcessed++;
              reportProgress({ phase: "notes", path: note.path, completed: notesProcessed, total });
              return;
            }
            // The note was created by an interrupted import before its
            // attachments finished uploading or before the final Markdown
            // rewrite. Reuse resources that already exist and complete the rest.
            const existing = await client.listResources({ memoId: importedMemo.id }).then(
              response => [...response.resources],
              () => [],
            );
            for (const resource of note.resources) {
              const index = existing.findIndex(candidate =>
                !candidate.memoDeleted && candidate.memoId === importedMemo.id
                && candidate.filename === resource.filename && candidate.byteSize === resource.byteSize
                && (candidate.mimeType ?? "application/octet-stream") === (resource.mimeType || "application/octet-stream")
              );
              if (index < 0) continue;
              const [match] = existing.splice(index, 1);
              Object.defineProperty(state.urls, resource.key, {
                value: match.url, enumerable: true, configurable: true, writable: true,
              });
              resourcesProcessed++;
            }
          }
        }
        // The creation receipt covers the whole worksheet, including on retry.
        // Its hydrated shared-record projection can differ from the input Markdown.
        if (reader.format === "spreadsheet") {
          await recordCompletion(state, false);
          resourcesProcessed += note.resources.length;
          notesProcessed++;
          reportProgress({ phase: "notes", path: note.path, completed: notesProcessed, total });
          return;
        }
        if (state.uncertain && !state.intendedMarkdown) throw new Error("uncertainResource");
        // Linked notes without uploads can defer the revision read to the link update.
        const current = !linksPending || note.resources.length ? (await client.getMemo(state.memo.id)).memo : undefined;
        priorUncertainty = false;
        if (current && !sameBase(current, state.memo)) {
          if (intendedWriteApplied(state, current)) {
            state.memo = memoBaseline(current);
            await recordCompletion(state, false);
            resourcesProcessed += note.resources.length;
            notesProcessed++;
            return;
          }
          throw conflict();
        }
        for (const resource of note.resources) {
          signal?.throwIfAborted();
          if (Object.hasOwn(state.urls, resource.key)) { resourcesProcessed++; continue; }
          reportProgress({ phase: "resources", path: `${note.path} / ${resource.filename}`, completed: Object.keys(state.urls).length, total: note.resources.length });
          uploadCompleting = false;
          const resourceState = state;
          const uploaded = await client.uploadMemoResourceParts(state.memo.id, {
            filename: resource.filename, mimeType: resource.mimeType, byteSize: resource.byteSize,
            readPart: (start, end) => reader.readResourcePart(resource, start, end, signal),
            onBeforeComplete: async () => {
              resourceState.uncertain = true;
              await index.put("result", note.key, resourceState);
              uploadCompleting = true;
            },
            onPartUploaded: bytes => reportProgress({ phase: "resources", path: `${note.path} / ${resource.filename}`, completed: bytes, total: resource.byteSize, unit: "bytes" }),
          });
          Object.defineProperty(state.urls, resource.key, { value: uploaded.resource.url, enumerable: true, configurable: true, writable: true });
          resourcesProcessed++;
          state.uncertain = false;
          await index.put("result", note.key, state); uploadCompleting = false;
        }
        signal?.throwIfAborted();
        if (!linksPending && current) {
          const references = doc.enml !== undefined ? findImportReferences(original).map(ref => ({ ...ref, resourceKey: note.resources.find(resource => `evernote-resource:${resource.hash}` === ref.href)?.key })) : note.references ?? [];
          await saveMarkdown(state, current, rewriteImportMarkdown(original, references, state.urls), () => { finalAttempted = true; });
        }
        await recordCompletion(state, linksPending);
        notesProcessed++;
        reportProgress({ phase: "notes", path: note.path, completed: notesProcessed, total });
      } catch (error) {
        const userAborted = input.signal?.aborted === true;
        const stoppedForFailure = importAbort.signal.aborted && !userAborted;
        if (!stoppedForFailure && (!signal?.aborted || state || createAttempted)) result.failed++;
        if (state) {
          state.error = userAborted ? "incomplete" : stoppedForFailure ? "importStopped" : error instanceof Error ? error.message : String(error);
          state.uncertain = priorUncertainty || (uploadCompleting || finalAttempted) && (statusOf(error) === undefined || statusOf(error)! >= 500);
          await index.put("result", note.key, state);
          result.failure = { key: note.key, path: note.path, message: state.error, uncertain: state.uncertain ?? false };
        }
        if (!state && !stoppedForFailure && (!signal?.aborted || createAttempted)) {
          result.failure = {
            key: note.key, path: note.path,
            message: userAborted ? "incomplete" : error instanceof Error ? error.message : String(error),
            uncertain: createAttempted && !createBodyRejected && statusOf(error) === undefined,
          };
        }
        if (userAborted) result.cancelled = true;
        // A failed note is not a successful import; stop queued work and abort
        // in-flight siblings so a shared staged resource cannot be released
        // underneath them.
        if (!stoppedForFailure) {
          result.failure ??= undefined;
          stopNotes = true;
          importAbort.abort();
        }
        return;
      } finally { await releaseSharedResources(note); }
    };
    const concurrency = Math.max(1, Math.min(8, Math.floor(input.concurrency ?? 1)));
    const runWorker = async () => {
      try {
        while (!stopNotes) {
          const descriptor = noteDescriptors[nextDescriptor++];
          if (!descriptor) return;
          await processNote(descriptor);
        }
      } catch (error) {
        stopNotes = true;
        throw error;
      }
    };
    const settled = await Promise.allSettled(Array.from({ length: concurrency }, () => runWorker()));
    const rejected = settled.find((entry): entry is PromiseRejectedResult => entry.status === "rejected");
    if (rejected) throw rejected.reason;
    if (reader.format === "markdown" && !result.cancelled) {
      for await (const note of indexItems<ImportNote>(index, "note")) {
        signal?.throwIfAborted();
        const references = note.references ?? [];
        const targets = new Set(references.flatMap(ref => ref.noteKey ? [ref.noteKey] : []));
        if (!targets.size) continue;
        const state = await index.get<ImportNoteResult>("result", note.key);
        if (!state?.linksPending) continue;
        const links = new Map<string, string>();
        for (const key of targets) {
          const target = await index.get<ImportNoteResult>("result", key);
          if (target?.complete || target?.linksPending) links.set(key, createMemoLinkHref(target.memo.id));
        }
        let writeAttempted = false;
        let uncertain = state.uncertain ?? false;
        try {
          reportProgress({ phase: "links", path: note.path, completed: result.completed, total });
          signal?.throwIfAborted();
          const current = (await client.getMemo(state.memo.id)).memo;
          if (!sameBase(current, state.memo) && !intendedWriteApplied(state, current)) throw conflict();
          state.memo = memoBaseline(current);
          uncertain = false;
          const { contentMarkdown } = await reader.readNote(note.key, signal);
          const rewritten = rewriteImportMarkdown(contentMarkdown, references, state.urls, links);
          await saveMarkdown(state, current, rewritten, () => { writesStarted = true; writeAttempted = true; });
          await recordCompletion(state, links.size !== targets.size);
          reportProgress({ phase: "links", path: note.path, completed: result.completed, total });
        } catch (error) {
          const editConflict = isMemoEditConflict(error);
          state.error = signal?.aborted ? "incomplete" : editConflict ? "importConflict" : error instanceof Error ? error.message : String(error);
          state.uncertain = uncertain || writeAttempted && (statusOf(error) === undefined || statusOf(error)! >= 500);
          await index.put("result", note.key, state);
          if (signal?.aborted) throw error;
          result.failed++;
          result.failure ??= { key: note.key, path: note.path, message: state.error, uncertain: state.uncertain };
          if (!editConflict) break;
        }
      }
    }
  } catch (error) {
    if (signal?.aborted) result.cancelled = true;
    else throw error;
  } finally {
    release?.();
    try { await reader.finishReading?.(); }
    finally {
      if (writesStarted || result.completed || result.failed) {
        reportProgress({ phase: "refresh", path: "", completed: result.completed, total });
        try { await input.refresh?.(); } catch { result.syncPending = true; }
      }
    }
  }
  return result;
};
