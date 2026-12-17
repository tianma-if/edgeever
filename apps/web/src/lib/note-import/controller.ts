import type { Notebook } from "@edgeever/shared";
import type { TolariaDuplicatePreview } from "@edgeever/client";
import { importsIntoNotebook, IMPORT_DESTINATION_RESULT_KEY, type ImportFile, type ImportFormat, type ImportIssue, type ImportNote, type ImportNotebook, type ImportNoteResult, type ImportRunResult, type ImportSummary } from "@edgeever/shared/note-import/types";
import type { ImportProgress } from "./execute";
import type { BrowserImportReader } from "./browser-reader";
import { api, createNoteImportClient } from "../api";
import { createClientUuid } from "../client-id";
import { isMarkdownFile } from "../markdown-file-import";
import { stableImportId, tolariaResumeIdentity } from "./resume";

import type { SheetChange, SpreadsheetSummary } from "./spreadsheet-session";

export type NoteImportSnapshot = {
  open: boolean; phase: "idle" | "scanning" | "ready" | "running" | "finished";
  format: ImportFormat; summary?: ImportSummary & Partial<Pick<SpreadsheetSummary, "spreadsheet">>; error?: string;
  includeUnreferencedAttachments: boolean;
  skipInvalidEvernoteAttachments: boolean;
  markdownFolderName?: string; keepMarkdownRoot?: boolean;
  mappingPending?: boolean;
  progress?: ImportProgress; scanningPath?: string; parentId: string;
  folders: ImportNotebook[]; issues: ImportIssue[]; results: ImportNoteResult[];
  destinations: Notebook[]; destinationStatus: "loading" | "ready" | "error";
  resultCount: number; outcome?: ImportRunResult;
  tolariaPreview?: { existingExternalIds: string[]; remainingNotes: number; remainingResources: number };
  duplicateCleanup?: "loading" | "ready" | "running" | "done" | "error";
  duplicates?: TolariaDuplicatePreview;
  duplicateTrashed?: number;
  duplicateError?: string;
};

export const canConfirmImportDestination = (state: NoteImportSnapshot) => {
  if (!importsIntoNotebook(state.format)) return true;
  if (state.mappingPending) return false;
  if (!state.parentId) return state.format === "markdown" && Boolean(state.keepMarkdownRoot);
  return state.destinationStatus === "ready" && state.destinations.some(notebook => notebook.id === state.parentId);
};

export class NoteImportController {
  private snapshot: NoteImportSnapshot = { open: false, phase: "idle", format: "evernote", includeUnreferencedAttachments: true, skipInvalidEvernoteAttachments: true, parentId: "", folders: [], issues: [], results: [], resultCount: 0, destinations: [], destinationStatus: "ready" };
  private files: ImportFile[] = [];
  private listeners = new Set<() => void>();
  private reader?: BrowserImportReader;
  private abort?: AbortController;
  private work: Promise<void> = Promise.resolve();
  private active = true;
  private generation = 0;
  private destinationRequest = 0;
  private defaultParentId = "";
  constructor(readonly accountId: string | null, readonly target: string, private label: () => string, private refresh: () => Promise<void>) {}
  get accountLabel() { return this.label(); }
  subscribe = (callback: () => void) => { this.listeners.add(callback); return () => { this.listeners.delete(callback); }; };
  getSnapshot = () => this.snapshot;
  private update(patch: Partial<NoteImportSnapshot>) {
    if (!this.active) return;
    this.snapshot = { ...this.snapshot, ...patch };
    for (const listener of this.listeners) listener();
  }
  activate = () => { this.active = true; };
  open = (format?: ImportFormat, defaultParentId = "") => {
    if (this.snapshot.phase === "idle") {
      this.generation++;
      this.defaultParentId = defaultParentId;
    }
    this.update({
      open: true,
      ...(format && this.snapshot.phase === "idle" ? { format } : {}),
    });
    void this.refreshDestinations();
  };
  refreshDestinations = async () => {
    const request = ++this.destinationRequest;
    const isCurrent = () => this.active && this.snapshot.open && request === this.destinationRequest;
    this.update({ destinationStatus: "loading" });
    try {
      const { notebooks } = await api.listNotebooks();
      if (isCurrent()) this.update({ destinations: notebooks, destinationStatus: "ready" });
    } catch {
      if (isCurrent()) this.update({ destinationStatus: "error" });
    }
  };
  beginDrop = () => {
    if (!this.active || !this.snapshot.open || this.snapshot.phase !== "idle") return () => false;
    const generation = ++this.generation;
    return () => this.active && this.snapshot.open && this.snapshot.phase === "idle" && generation === this.generation;
  };
  setFormat = (format: ImportFormat) => {
    if (this.snapshot.phase !== "idle" || this.snapshot.format === format) return;
    this.generation++;
    this.update({ format, error: undefined });
  };
  configureSheet = async (change: SheetChange) => {
    const reader = this.reader;
    if (!reader || this.snapshot.phase !== "ready" || this.snapshot.mappingPending) return;
    this.update({ mappingPending: true });
    try {
      const summary = await reader.configureSheet(change);
      if (reader === this.reader) this.update({ summary, mappingPending: false, error: undefined });
    } catch (error) {
      if (reader === this.reader) this.update({ mappingPending: false, error: String(error) });
    }
  };
  setParent = (parentId: string) => { if (this.snapshot.phase === "ready") this.update({ parentId }); };
  setIncludeUnreferencedAttachments = (includeUnreferencedAttachments: boolean) => {
    if (!["idle", "ready"].includes(this.snapshot.phase)) return;
    this.update({ includeUnreferencedAttachments });
    if (this.snapshot.phase === "ready") this.select(this.files, this.snapshot.parentId);
  };
  setSkipInvalidEvernoteAttachments = (skipInvalidEvernoteAttachments: boolean) => {
    if (!["idle", "ready"].includes(this.snapshot.phase)) return;
    this.update({ skipInvalidEvernoteAttachments });
    if (this.snapshot.phase === "ready") this.select(this.files, this.snapshot.parentId);
  };
  rejectMarkdownSelection = () => {
    if (this.snapshot.format === "markdown" && this.snapshot.phase === "idle") this.update({ error: "chooseSingleMarkdownSource" });
  };
  setKeepMarkdownRoot = (keepMarkdownRoot: boolean) => {
    const { phase, markdownFolderName, parentId } = this.snapshot;
    if (phase === "ready" && markdownFolderName) this.select(this.files, parentId, markdownFolderName, keepMarkdownRoot);
  };
  select = (files: ImportFile[], parentId?: string, markdownFolderName?: string, keepMarkdownRoot = Boolean(markdownFolderName)) => {
    if (!files.length || this.snapshot.phase === "running" || this.snapshot.phase === "scanning") return;
    const generation = ++this.generation;
    const markdown = this.snapshot.format === "markdown";
    if (markdown && !markdownFolderName && (files.length !== 1 || !isMarkdownFile(files[0]!.file))) {
      this.rejectMarkdownSelection();
      return;
    }
    if (markdown) files = files.map(file => ({ ...file, expandArchive: false }));
    this.files = files;
    const options = {
      includeUnreferencedAttachments: this.snapshot.includeUnreferencedAttachments,
      skipInvalidEvernoteAttachments: this.snapshot.skipInvalidEvernoteAttachments,
      ...(markdown && keepMarkdownRoot ? { markdownRootName: markdownFolderName } : {}),
    };
    const isCurrent = () => this.active && generation === this.generation;
    this.update({
      phase: "scanning", mappingPending: false, error: undefined, summary: undefined, folders: [], issues: [], results: [], outcome: undefined, scanningPath: "",
      tolariaPreview: undefined,
      duplicateCleanup: undefined, duplicates: undefined, duplicateTrashed: undefined, duplicateError: undefined,
      parentId: parentId ?? (importsIntoNotebook(this.snapshot.format) ? this.defaultParentId : ""),
      markdownFolderName: markdown ? markdownFolderName : undefined, keepMarkdownRoot: markdown && keepMarkdownRoot,
    });
    this.work = (async () => {
      await this.reader?.close();
      if (!isCurrent()) return;
      this.reader = undefined;
      const [{ BrowserImportReader }, { BrowserImportIndex }] = await Promise.all([import("./browser-reader"), import("./browser-index")]);
      if (!this.active || generation !== this.generation) return;
      const resumeIdentity = tolariaResumeIdentity(files, markdownFolderName);
      const id = this.snapshot.format === "tolaria"
        ? await stableImportId(resumeIdentity || `tolaria:v1:${files.map(file => file.path).sort()[0] ?? "unknown"}`)
        : createClientUuid();
      const reader = new BrowserImportReader(id, this.snapshot.format, new BrowserImportIndex(id), path => { if (isCurrent()) this.update({ scanningPath: path }); });
      this.reader = reader;
      try {
        const summary = await reader.scan(files, options);
        if (!isCurrent()) return;
        let tolariaPreview: NoteImportSnapshot["tolariaPreview"];
        if (this.snapshot.format === "tolaria") {
          const previewNotes: ImportNote[] = [];
          for (let offset = 0; ;) {
            const page = await reader.index.page<ImportNote>("note", offset, 500);
            if (!page.length) break;
            previewNotes.push(...page);
            offset += page.length;
          }
          try {
            const notes = previewNotes.map(note => ({
              externalId: note.externalId ?? note.key, title: note.title, updatedAt: note.updatedAt ?? null,
              resourceCount: note.resources.length,
            }));
            const existing = new Set<string>();
            // The API accepts at most 5,000 notes per preview. Large vaults are
            // sent in bounded chunks so identity checking never becomes a 4xx.
            for (let offset = 0; offset < notes.length; offset += 5000) {
              const preview = await api.previewTolariaImport({
                importId: id,
                notes: notes.slice(offset, offset + 5000),
              });
              preview.existingExternalIds.forEach(externalId => existing.add(externalId));
            }
            let remainingNotes = 0, remainingResources = 0;
            for (const note of previewNotes) {
              if (existing.has(note.externalId ?? note.key)) continue;
              remainingNotes += 1;
              remainingResources += note.resources.length;
            }
            tolariaPreview = { existingExternalIds: [...existing], remainingNotes, remainingResources };
          } catch {
            // Offline preflight keeps scan totals; import still rechecks identity.
          }
        }
        const [folders, issues] = await Promise.all([reader.index.page<ImportNotebook>("notebook", 0, 30), reader.index.page<ImportIssue>("issue", 0, 20)]);
        if (isCurrent()) this.update({ phase: "ready", summary, folders, issues, tolariaPreview });
      } catch (error) {
        if (!isCurrent()) return;
        this.update({ phase: "idle", error: error instanceof Error && error.name === "AbortError" ? undefined : String(error instanceof Error ? error.message : error) });
        await reader.close();
        if (isCurrent()) this.reader = undefined;
      }
    })().catch(error => { if (isCurrent()) this.update({ phase: "idle", error: String(error) }); });
  };
  more = async (kind: "notebook" | "issue" | "result") => {
    const reader = this.reader, generation = this.generation;
    if (!reader || !this.active) return;
    const isCurrent = () => this.active && generation === this.generation && reader === this.reader;
    if (kind === "notebook") {
      const offset = this.snapshot.folders.length;
      const folders = await reader.index.page<ImportNotebook>(kind, offset, 30);
      if (isCurrent() && this.snapshot.folders.length === offset) this.update({ folders: [...this.snapshot.folders, ...folders] });
    }
    if (kind === "issue") {
      const offset = this.snapshot.issues.length;
      const issues = await reader.index.page<ImportIssue>(kind, offset, 20);
      if (isCurrent() && this.snapshot.issues.length === offset) this.update({ issues: [...this.snapshot.issues, ...issues] });
    }
    if (kind === "result") {
      const offset = this.snapshot.results.length;
      const results = await reader.index.page<ImportNoteResult>(kind, offset, 20);
      if (isCurrent() && this.snapshot.results.length === offset) this.update({ results: [...this.snapshot.results, ...results] });
    }
  };
  run = () => {
    if (!this.reader || !this.snapshot.summary?.notes || this.snapshot.summary.errors || !["ready", "finished"].includes(this.snapshot.phase)) return;
    if (this.snapshot.phase === "ready" && !canConfirmImportDestination(this.snapshot)) return;
    const reader = this.reader;
    const generation = this.generation;
    this.abort = new AbortController();
    const abort = this.abort;
    const isCurrent = () => this.active && generation === this.generation;
    this.update({ phase: "running", error: undefined, progress: undefined });
    this.work = (async () => {
      try {
        await reader.reset();
        if (!isCurrent()) return;
        const [{ executeNoteImport }, { convertImportEnml }] = await Promise.all([import("./execute"), import("./enml")]);
        const outcome = await executeNoteImport({
          reader, index: reader.index,
          client: createNoteImportClient(abort.signal, this.accountId, isCurrent),
          parentId: this.snapshot.parentId || null, signal: abort.signal,
          existingExternalIds: this.snapshot.tolariaPreview?.existingExternalIds,
          concurrency: this.snapshot.format === "tolaria" || this.snapshot.format === "obsidian" ? 4 : 1,
          convertEnml: convertImportEnml,
          pauseSync: window.edgeeverDesktop?.isAvailable ? async () => (await import("../desktop-sync")).pauseDesktopSyncForImport() : undefined,
          refresh: async () => { if (isCurrent()) await this.refresh(); },
          onProgress: progress => { if (isCurrent()) this.update({ progress }); },
        });
        const results = await reader.index.page<ImportNoteResult>("result", 0, 20), resultCount = await reader.index.count("result");
        if (isCurrent()) this.update({ phase: "finished", outcome, results, resultCount });
      } catch (error) {
        const code = typeof error === "object" && error && "status" in error && error.status === 404 && !this.snapshot.progress ? "unsupportedImportServer" : error instanceof Error ? error.message : String(error);
        if (!isCurrent()) return;
        if (code === "missingParent" && importsIntoNotebook(reader.format)) {
          const boundDestination = await reader.index.get("folderResult", IMPORT_DESTINATION_RESULT_KEY);
          if (!isCurrent()) return;
          if (!boundDestination) {
            this.update({ phase: "ready", outcome: undefined, progress: undefined });
            void this.refreshDestinations();
            return;
          }
        }
        const results = await reader.index.page<ImportNoteResult>("result", 0, 20), resultCount = await reader.index.count("result");
        if (isCurrent()) this.update({ phase: "finished", error: code, results, resultCount });
      }
    })();
  };
  checkTolariaDuplicates = async () => {
    if (!this.active) return;
    const generation = this.generation;
    const isCurrent = () => this.active && generation === this.generation;
    this.update({ duplicateCleanup: "loading", duplicateError: undefined, duplicates: undefined, duplicateTrashed: undefined });
    try {
      const duplicates = await api.getTolariaDuplicates();
      if (isCurrent()) this.update({ duplicates, duplicateCleanup: "ready" });
    } catch (error) {
      if (isCurrent()) this.update({
        duplicateCleanup: "error",
        duplicateError: error instanceof Error ? error.message : String(error),
      });
    }
  };
  trashTolariaDuplicates = async () => {
    const duplicates = this.snapshot.duplicates;
    if (!duplicates?.total || this.snapshot.duplicateCleanup === "running") return;
    const generation = this.generation;
    const isCurrent = () => this.active && generation === this.generation;
    const memoIds = duplicates.groups.flatMap(group => group.duplicates.map(memo => memo.memoId));
    this.update({ duplicateCleanup: "running", duplicateError: undefined });
    try {
      // The cleanup endpoint accepts at most 1,000 IDs per call.
      let trashed = 0;
      for (let offset = 0; offset < memoIds.length; offset += 1000) {
        const result = await api.trashTolariaDuplicates(memoIds.slice(offset, offset + 1000));
        trashed += result.trashed;
      }
      if (!isCurrent()) return;
      this.update({ duplicateCleanup: "done", duplicateTrashed: trashed, duplicates: undefined });
      try { await this.refresh(); } catch { /* The trash write is already complete. */ }
    } catch (error) {
      if (isCurrent()) this.update({
        duplicateCleanup: "error",
        duplicateError: error instanceof Error ? error.message : String(error),
      });
    }
  };
  cancelTolariaDuplicateCleanup = () => {
    if (this.snapshot.duplicateCleanup === "running") return;
    this.update({ duplicateCleanup: undefined, duplicates: undefined, duplicateTrashed: undefined, duplicateError: undefined });
  };
  cancel = () => {
    this.abort?.abort(); this.reader?.abort();
    if (this.snapshot.phase !== "scanning") return;
    const generation = ++this.generation;
    const reader = this.reader;
    this.reader = undefined;
    this.update({ phase: "idle", summary: undefined, scanningPath: "", folders: [], issues: [], error: undefined });
    this.work = this.work.then(() => reader?.close()).catch(error => {
      if (generation === this.generation) this.update({ error: String(error) });
    });
  };
  hide = () => { this.update({ open: false }); };
  dismiss = () => {
    if (this.snapshot.phase === "running") { this.update({ open: false }); return; }
    this.files = [];
    this.cancel();
    const generation = ++this.generation;
    const reader = this.reader;
    this.reader = undefined;
    this.update({ open: false, phase: "idle", skipInvalidEvernoteAttachments: true, summary: undefined, outcome: undefined, results: [], issues: [], folders: [], error: undefined });
    void this.work.then(() => reader?.close()).catch(error => {
      if (generation === this.generation) this.update({ error: String(error) });
    });
  };
  restart = async () => {
    await this.work;
    await this.reader?.close(); this.reader = undefined;
    this.generation++;
    this.files = [];
    this.update({ phase: "idle", open: true, skipInvalidEvernoteAttachments: true, summary: undefined, error: undefined, outcome: undefined, progress: undefined, results: [], issues: [], folders: [], parentId: "", tolariaPreview: undefined, duplicateCleanup: undefined, duplicates: undefined, duplicateTrashed: undefined, duplicateError: undefined });
  };
  dispose = () => {
    this.files = [];
    this.active = false; this.generation++;
    this.cancel();
    void this.work.finally(() => this.reader?.close()).catch(() => {});
  };
}
