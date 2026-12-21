import type { PluginContext, PluginJsonValue, PluginManifest } from "@edgeever/plugin-api";
import { markdownToDoc, projectLegacyTableDocument, type MemoDetail } from "@edgeever/shared";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  applyDiagramOperations,
  applyInfographicOperations,
  applyPosterEdits,
  applyTableOperations,
  assertPluginMarkdownNote,
  assertStructuredRevision,
  diagramSemanticGraph,
  pluginDiagram,
  pluginInfographic,
  pluginPoster,
  pluginTable,
  posterCapabilities,
  serializeInfographicDocument,
  serializePosterDocument,
  serializeTableDocument,
  structuredApiError,
  structuredEditToken,
  tableFallbackMarkdown,
  translateStructuredError,
} from "./structured-note-api";
import {
  applyPluginMarkdownEdits,
  assertPermission,
  createPluginApiError,
  memoHasTaskItems,
  sortPluginNotes,
  toPluginNote,
  toPluginNoteSummary,
  toPluginNotebook,
  toPluginResource,
  toPluginRevision,
  toPluginTemplate,
} from "./plugin-host-helpers";
import type { PluginEditorAdapter } from "./plugin-host-types";

export interface PluginDataContextDeps {
  manifest: PluginManifest;
  scope: string;
  repository: EdgeEverRepository;
  getEditorAdapter: () => PluginEditorAdapter | null;
  withNoteWrite: <T>(noteId: string, write: () => Promise<T>) => Promise<T>;
  onWorkspaceChanged?: () => void | Promise<void>;
}

export const createPluginDataContext = (
  deps: PluginDataContextDeps,
): Pick<
  PluginContext,
  "notes" | "diagrams" | "tables" | "posters" | "infographics" | "notebooks" | "tags" | "templates" | "resources"
> => {
  const { manifest, scope, repository, getEditorAdapter, withNoteWrite, onWorkspaceChanged } = deps;

  const assertSaved = (noteId: string) => {
    const active = getEditorAdapter()?.getDocument();
    if (active?.noteId === noteId && active.hasUnsavedChanges) {
      throw structuredApiError("NOTE_CONFLICT", "Save the active editor's changes before editing from a plugin.");
    }
  };

  const persistStructured = async (current: MemoDetail, contentMarkdown: string, contentJson = markdownToDoc(contentMarkdown)) => {
    assertSaved(current.id);
    const latest = (await repository.getMemo(current.id)).memo;
    if (await structuredEditToken(latest) !== await structuredEditToken(current)) {
      throw structuredApiError("NOTE_CONFLICT", "The note changed while the batch was being validated. Read it again.");
    }
    assertSaved(current.id);
    if (contentMarkdown === current.contentMarkdown) return current;
    const updated = (await repository.updateMemo(current, {
      expectedRevision: current.revision, expectedContentHash: current.contentHash,
      editSessionId: `plugin:${manifest.id}`, title: current.title ?? "", tags: current.tags,
      contentMarkdown, contentJson,
    }, { guardLocalSnapshot: true })).memo;
    await onWorkspaceChanged?.();
    return updated;
  };

  return {
    notes: {
      localSnapshot: async () => {
        assertPermission(manifest, "notes:read");
        if (typeof window === "undefined" || typeof indexedDB === "undefined" || window.edgeeverDesktop?.isAvailable) return null;
        const { isLocalMirrorInitialized, listLocalMemos } = await import("@/lib/local-mirror");
        if (!await isLocalMirrorInitialized(scope)) return null;
        const page = await listLocalMemos(scope, { scope: "all-notes", limit: 2000, includeTotal: true });
        return {
          notes: page.memos.map(toPluginNoteSummary),
          totalCount: page.totalCount ?? page.memos.length,
          nextOffset: page.nextCursor ? page.memos.length : null,
        };
      },
      query: async (input = {}) => {
        assertPermission(manifest, "notes:read");
        const result = await repository.listMemos({
          ...(input.scope === "all-notes" ? { scope: input.scope } : {}),
          notebookId: input.notebookId,
          includeTotal: true,
          q: input.text,
          sort: input.sort,
          limit: Math.min(Math.max(input.limit ?? 50, 1), 200),
          offset: Math.max(input.offset ?? 0, 0),
        });
        const notes = result.memos
          .filter((note) => !input.tags?.length || input.tags.every((tag) => note.tags.includes(tag)))
          .map(toPluginNoteSummary);
        const offset = Math.max(input.offset ?? 0, 0);
        if (result.totalCount === undefined) throw new Error("note_query_total_missing");
        return { notes, totalCount: result.totalCount, nextOffset: result.nextCursor ? offset + result.memos.length : null };
      },
      queryContent: async (input = {}) => {
        assertPermission(manifest, "notes:read");
        const limit = Math.min(Math.max(input.limit ?? 50, 1), 200);
        const offset = Math.max(input.offset ?? 0, 0);
        if (input.hasTaskItems) {
          let candidates: MemoDetail[] | null = null;
          if (repository.listTodoMemos) {
            candidates = (await repository.listTodoMemos()).memos;
          } else if (typeof indexedDB !== "undefined" && !window.edgeeverDesktop?.isAvailable) {
            try {
              const [{ localDb }, { hasLocalMirrorData, isLocalMirrorInitialized }] = await Promise.all([
                import("@/lib/local-db"),
                import("@/lib/local-mirror"),
              ]);
              if ((await isLocalMirrorInitialized(scope)) || (await hasLocalMirrorData(scope))) {
                candidates = await localDb.memos.where("scope").equals(scope).toArray();
              }
            } catch {
              candidates = null;
            }
          }
          if (candidates) {
            const needle = input.text?.trim().toLowerCase() ?? "";
            const filtered = sortPluginNotes(
              candidates.filter((note) => {
                if (note.isDeleted) return false;
                if (input.notebookId && note.notebookId !== input.notebookId) return false;
                if (input.tags?.length && !input.tags.every((tag) => note.tags.includes(tag))) return false;
                if (needle && !(note.title ?? "").toLowerCase().includes(needle) && !note.contentText.toLowerCase().includes(needle) && !note.contentMarkdown.toLowerCase().includes(needle)) {
                  return false;
                }
                return memoHasTaskItems(note);
              }),
              input.sort,
            );
            const page = filtered.slice(offset, offset + limit).map(toPluginNote);
            return {
              notes: page,
              totalCount: filtered.length,
              nextOffset: offset + page.length < filtered.length ? offset + page.length : null,
            };
          }
        }
        const result = await repository.listMemos({
          notebookId: input.notebookId,
          includeTotal: true,
          q: input.text,
          sort: input.sort,
          limit,
          offset,
        });
        const summaries = result.memos.filter(
          (note) => !input.tags?.length || input.tags.every((tag) => note.tags.includes(tag)),
        );
        const loaded = await Promise.all(summaries.map(async (note) =>
          toPluginNote((await repository.getMemo(note.id)).memo)));
        const notes = input.hasTaskItems ? loaded.filter((note) => memoHasTaskItems(note)) : loaded;
        if (result.totalCount === undefined) throw new Error("note_query_total_missing");
        return { notes, totalCount: result.totalCount, nextOffset: result.nextCursor ? offset + result.memos.length : null };
      },
      get: async (noteId) => {
        assertPermission(manifest, "notes:read");
        return toPluginNote((await repository.getMemo(noteId)).memo);
      },
      editMarkdown: async (noteId, input) => withNoteWrite(noteId, async () => {
        assertPermission(manifest, "notes:read");
        assertPermission(manifest, "notes:write");
        if (
          !input
          || !Number.isSafeInteger(input.expectedRevision)
          || input.expectedRevision < 0
          || typeof input.expectedContentHash !== "string"
          || !input.expectedContentHash.trim()
        ) {
          throw createPluginApiError("INVALID_MARKDOWN_EDIT", "A valid expected revision and content hash are required.");
        }
        const current = (await repository.getMemo(noteId)).memo;
        if (current.revision !== input.expectedRevision || current.contentHash !== input.expectedContentHash) {
          throw createPluginApiError("NOTE_CONFLICT", "The note changed after the plugin read it. Reload the note before editing.");
        }
        assertPluginMarkdownNote(current);
        const activeDocument = getEditorAdapter()?.getDocument();
        if (activeDocument?.noteId === noteId && activeDocument.hasUnsavedChanges) {
          throw createPluginApiError("NOTE_CONFLICT", "The note has unsaved editor changes. Save them before editing from a plugin.");
        }
        const contentMarkdown = applyPluginMarkdownEdits(current.contentMarkdown, input.edits);
        assertPluginMarkdownNote({ contentMarkdown });
        if (contentMarkdown === current.contentMarkdown) return toPluginNote(current);
        const updated = (await repository.updateMemo(current, {
          expectedRevision: input.expectedRevision,
          expectedContentHash: input.expectedContentHash,
          editSessionId: `plugin:${manifest.id}`,
          title: current.title ?? "",
          contentJson: markdownToDoc(contentMarkdown),
          contentMarkdown,
          tags: current.tags,
        }, { guardLocalSnapshot: true })).memo;
        const note = toPluginNote(updated);
        await onWorkspaceChanged?.();
        return note;
      }),
      create: async (input) => {
        assertPermission(manifest, "notes:write");
        assertPluginMarkdownNote({ contentMarkdown: input.contentMarkdown });
        const note = toPluginNote((await repository.createMemo(input)).memo);
        await onWorkspaceChanged?.();
        return note;
      },
      update: async (noteId, input) => withNoteWrite(noteId, async () => {
        assertPermission(manifest, "notes:write");
        assertPermission(manifest, "notes:read");
        const current = (await repository.getMemo(noteId)).memo;
        assertSaved(noteId);
        if (input.contentMarkdown !== undefined) {
          assertPluginMarkdownNote(current);
          assertPluginMarkdownNote({ contentMarkdown: input.contentMarkdown });
        }
        const contentMarkdown = input.contentMarkdown ?? current.contentMarkdown;
        const updated = (await repository.updateMemo(current, {
          expectedRevision: current.revision,
          expectedContentHash: current.contentHash,
          editSessionId: `plugin:${manifest.id}`,
          title: input.title ?? current.title ?? "",
          contentJson: input.contentMarkdown === undefined ? current.contentJson : markdownToDoc(contentMarkdown),
          contentMarkdown,
          tags: input.tags ?? current.tags,
        }, { guardLocalSnapshot: true })).memo;
        const note = toPluginNote(updated);
        await onWorkspaceChanged?.();
        return note;
      }),
      delete: async (noteId, options) => {
        assertPermission(manifest, "notes:delete");
        await repository.deleteMemo(noteId, Boolean(options?.permanent));
        await onWorkspaceChanged?.();
      },
      move: async (noteIds, notebookId) => {
        assertPermission(manifest, "notes:write");
        const { moved } = await repository.moveMemos({ memoIds: noteIds, notebookId });
        await onWorkspaceChanged?.();
        return moved;
      },
      pin: async (noteIds, isPinned) => {
        assertPermission(manifest, "notes:write");
        const { updated } = await repository.pinMemos({ memoIds: noteIds, isPinned });
        await onWorkspaceChanged?.();
        return updated;
      },
      restore: async (noteId) => {
        assertPermission(manifest, "notes:write");
        assertPermission(manifest, "notes:read");
        const note = toPluginNote((await repository.restoreMemo(noteId)).memo);
        await onWorkspaceChanged?.();
        return note;
      },
      revisions: {
        list: async (noteId) => {
          assertPermission(manifest, "notes:read");
          return (await repository.listMemoRevisions(noteId)).revisions.map(toPluginRevision);
        },
        restore: async (noteId, revisionId) => {
          assertPermission(manifest, "notes:read");
          assertPermission(manifest, "notes:write");
          const note = toPluginNote((await repository.restoreMemoRevision(noteId, revisionId)).memo);
          await onWorkspaceChanged?.();
          return note;
        },
      },
    },
    diagrams: {
      get: async (noteId, options) => {
        assertPermission(manifest, "notes:read");
        const current = (await repository.getMemo(noteId)).memo;
        return { note: toPluginNote(current), diagram: diagramSemanticGraph(pluginDiagram(current), options?.includeLayout === true), editToken: await structuredEditToken(current) };
      },
      edit: async (noteId, input) => withNoteWrite(noteId, async () => {
        assertPermission(manifest, "notes:read"); assertPermission(manifest, "notes:write");
        const current = (await repository.getMemo(noteId)).memo;
        await assertStructuredRevision(current, input); assertSaved(noteId);
        try {
          const mutation = await applyDiagramOperations({ operations: input.operations, reflow: input.reflow }, pluginDiagram(current));
          const note = input.dryRun === true ? current : await persistStructured(current, mutation.contentMarkdown);
          return { note: toPluginNote(note), diagram: diagramSemanticGraph(mutation.document, true), editToken: await structuredEditToken(note), dryRun: input.dryRun === true };
        } catch (error) { return translateStructuredError(error); }
      }),
    },
    tables: {
      get: async (noteId) => {
        assertPermission(manifest, "notes:read");
        const current = (await repository.getMemo(noteId)).memo;
        return { note: toPluginNote(current), table: projectLegacyTableDocument(pluginTable(current)), editToken: await structuredEditToken(current) };
      },
      edit: async (noteId, input) => withNoteWrite(noteId, async () => {
        assertPermission(manifest, "notes:read"); assertPermission(manifest, "notes:write");
        const current = (await repository.getMemo(noteId)).memo;
        await assertStructuredRevision(current, input); assertSaved(noteId);
        if (input.allowDataChanges !== undefined && typeof input.allowDataChanges !== "boolean") throw structuredApiError("INVALID_STRUCTURED_EDIT", "allowDataChanges must be a boolean.");
        try {
          // Resolve attachments once per batch through the host repository.
          let resourcesPromise: ReturnType<EdgeEverRepository["listResources"]> | undefined;
          const mutation = await applyTableOperations(pluginTable(current), input.operations, async (resourceId) => {
            const resources = (await (resourcesPromise ??= repository.listResources())).resources;
            const resource = resources.find((item) => item.id === resourceId && item.memoId === noteId && item.kind === "attachment" && !item.memoDeleted);
            return resource ? { resourceId: resource.id, filename: resource.filename ?? "attachment", mimeType: resource.mimeType ?? "application/octet-stream", byteSize: resource.byteSize } : null;
          });
          if (!input.dryRun && mutation.changedCellCount > 0 && input.allowDataChanges !== true) throw structuredApiError("TABLE_DATA_CHANGES_REQUIRED", "Schema changes affect populated cells. Preview with dryRun, then set allowDataChanges=true.");
          const note = input.dryRun === true ? current : await persistStructured(current, serializeTableDocument(mutation.document), markdownToDoc(tableFallbackMarkdown(mutation.document)));
          return { note: toPluginNote(note), table: projectLegacyTableDocument(mutation.document), editToken: await structuredEditToken(note), dryRun: input.dryRun === true, changedCellCount: mutation.changedCellCount, removedAttachmentCount: mutation.removedAttachmentCount };
        } catch (error) { return translateStructuredError(error); }
      }),
    },
    posters: {
      capabilities: async () => {
        assertPermission(manifest, "notes:read");
        const capabilities = posterCapabilities();
        return { templates: capabilities.templates.map((template) => template.id), platforms: capabilities.platforms.map(({ id, width, height }) => ({ id, width, height })), fonts: capabilities.fonts.map((font) => font.family), editableFields: capabilities.editableFields, limits: capabilities.limits };
      },
      get: async (noteId) => {
        assertPermission(manifest, "notes:read");
        const current = (await repository.getMemo(noteId)).memo;
        return { note: toPluginNote(current), poster: pluginPoster(current), editToken: await structuredEditToken(current) };
      },
      edit: async (noteId, input) => withNoteWrite(noteId, async () => {
        assertPermission(manifest, "notes:read");
        assertPermission(manifest, "notes:write");
        const current = (await repository.getMemo(noteId)).memo;
        await assertStructuredRevision(current, input);
        assertSaved(noteId);
        try {
          const { expectedContentHash: _hash, expectedEditToken: _token, ...edits } = input;
          const mutation = applyPosterEdits({ ...edits, memoId: noteId }, pluginPoster(current));
          const images = mutation.document.elements.filter((element) => element.type === "image");
          if (images.length) {
            const owned = new Set((await repository.listResources()).resources
              .filter((resource) => resource.memoId === noteId && resource.kind === "image" && !resource.memoDeleted).map((resource) => resource.id));
            if (images.some((image) => !owned.has(image.resourceId))) throw structuredApiError("INVALID_STRUCTURED_EDIT", "Poster images must be active image resources belonging to this note.");
          }
          const note = input.dryRun === true || !mutation.changed ? current : await persistStructured(current, serializePosterDocument(mutation.document));
          return { note: toPluginNote(note), poster: mutation.document, editToken: await structuredEditToken(note), dryRun: input.dryRun === true, changed: mutation.changed };
        } catch (error) { return translateStructuredError(error); }
      }),
    },
    infographics: {
      capabilities: async () => {
        assertPermission(manifest, "notes:read");
        const { infographicCapabilities } = await import("./infographic-syntax-adapter");
        return infographicCapabilities();
      },
      get: async (noteId) => {
        assertPermission(manifest, "notes:read");
        const current = (await repository.getMemo(noteId)).memo;
        const infographic = pluginInfographic(current);
        const { infographicSyntaxAdapter } = await import("./infographic-syntax-adapter");
        const parsed = infographicSyntaxAdapter.parse(infographic.syntax);
        return { note: toPluginNote(current), infographic, data: (parsed.options.data ?? {}) as Record<string, PluginJsonValue>, template: parsed.options.template ?? "", theme: parsed.options.theme, editToken: await structuredEditToken(current) };
      },
      edit: async (noteId, input) => withNoteWrite(noteId, async () => {
        assertPermission(manifest, "notes:read");
        assertPermission(manifest, "notes:write");
        const current = (await repository.getMemo(noteId)).memo;
        await assertStructuredRevision(current, input);
        assertSaved(noteId);
        try {
          const { infographicSyntaxAdapter } = await import("./infographic-syntax-adapter");
          const mutation = applyInfographicOperations(pluginInfographic(current), input.operations, infographicSyntaxAdapter);
          const note = input.dryRun === true || !mutation.changed ? current : await persistStructured(current, serializeInfographicDocument(mutation.document));
          return { note: toPluginNote(note), infographic: mutation.document, editToken: await structuredEditToken(note), dryRun: input.dryRun === true, changed: mutation.changed };
        } catch (error) { return translateStructuredError(error); }
      }),
    },
    notebooks: {
      list: async () => {
        assertPermission(manifest, "metadata:read");
        const { notebooks } = await repository.listNotebooks();
        return notebooks.map(toPluginNotebook);
      },
      create: async (input) => {
        assertPermission(manifest, "metadata:write");
        const notebook = toPluginNotebook((await repository.createNotebook(input)).notebook);
        await onWorkspaceChanged?.();
        return notebook;
      },
      update: async (notebookId, input) => {
        assertPermission(manifest, "metadata:write");
        assertPermission(manifest, "metadata:read");
        const notebook = toPluginNotebook((await repository.updateNotebook(notebookId, input)).notebook);
        await onWorkspaceChanged?.();
        return notebook;
      },
      delete: async (notebookId) => {
        assertPermission(manifest, "metadata:write");
        await repository.deleteNotebook(notebookId);
        await onWorkspaceChanged?.();
      },
    },
    tags: {
      list: async () => {
        assertPermission(manifest, "metadata:read");
        const { tags } = await repository.listTags();
        return tags.map(({ name, memoCount }) => ({ name, noteCount: memoCount }));
      },
      rename: async (name, nextName) => {
        assertPermission(manifest, "metadata:write");
        const { updated } = await repository.renameTag(name, nextName);
        await onWorkspaceChanged?.();
        return updated;
      },
      delete: async (name) => {
        assertPermission(manifest, "metadata:write");
        const { updated } = await repository.deleteTag(name);
        await onWorkspaceChanged?.();
        return updated;
      },
    },
    templates: {
      list: async () => {
        assertPermission(manifest, "templates:read");
        return (await repository.listTemplates()).templates.map(toPluginTemplate);
      },
      create: async (input) => {
        assertPermission(manifest, "templates:write");
        if (input.noteId) assertPermission(manifest, "notes:read");
        const template = toPluginTemplate((await repository.createTemplate({
          name: input.name,
          description: input.description,
          memoId: input.noteId,
          title: input.title,
          contentMarkdown: input.contentMarkdown,
          tags: input.tags,
        })).template);
        await onWorkspaceChanged?.();
        return template;
      },
      update: async (templateId, input) => {
        assertPermission(manifest, "templates:read");
        assertPermission(manifest, "templates:write");
        const template = toPluginTemplate((await repository.updateTemplate(templateId, input)).template);
        await onWorkspaceChanged?.();
        return template;
      },
      delete: async (templateId) => {
        assertPermission(manifest, "templates:write");
        await repository.deleteTemplate(templateId);
        await onWorkspaceChanged?.();
      },
      use: async (templateId, notebookId) => {
        assertPermission(manifest, "templates:read");
        assertPermission(manifest, "notes:write");
        const note = toPluginNote((await repository.useTemplate(templateId, notebookId)).memo);
        await onWorkspaceChanged?.();
        return note;
      },
    },
    resources: {
      list: async (noteId) => {
        assertPermission(manifest, "resources:read");
        const { resources } = await repository.listResources();
        return resources.filter((resource) => !noteId || resource.memoId === noteId).map(toPluginResource);
      },
      read: async (resourceId) => {
        assertPermission(manifest, "resources:read");
        return repository.readResource(resourceId);
      },
      upload: async (noteId, file) => {
        assertPermission(manifest, "resources:write");
        const resource = toPluginResource((await repository.uploadMemoResource(noteId, file)).resource);
        await onWorkspaceChanged?.();
        return resource;
      },
      update: async (resourceId, input) => {
        assertPermission(manifest, "resources:read");
        assertPermission(manifest, "resources:write");
        if (!(input?.file instanceof File) || !input.expectedContentHash?.trim()) {
          throw new Error("A file and expected resource content hash are required.");
        }
        try {
          const resource = toPluginResource((await repository.updateResource(
            resourceId,
            input.file,
            input.expectedContentHash,
          )).resource);
          await onWorkspaceChanged?.();
          return resource;
        } catch (error) {
          if (error && typeof error === "object" && "code" in error && error.code === "resource_conflict") {
            throw createPluginApiError("RESOURCE_CONFLICT", "The resource changed after the plugin read it. Reload it before saving.");
          }
          throw error;
        }
      },
      rename: async (resourceId, filename) => {
        assertPermission(manifest, "resources:write");
        assertPermission(manifest, "resources:read");
        const resource = toPluginResource((await repository.renameResource(resourceId, filename)).resource);
        await onWorkspaceChanged?.();
        return resource;
      },
      delete: async (resourceId) => {
        assertPermission(manifest, "resources:write");
        await repository.deleteResource(resourceId);
        await onWorkspaceChanged?.();
      },
    },
  };
};
