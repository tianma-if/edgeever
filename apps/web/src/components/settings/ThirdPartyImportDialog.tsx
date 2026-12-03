import { useRef, useState, useSyncExternalStore, type DragEvent } from "react";
import { CheckCircle2, ExternalLink, FileText, FileUp, Folder, Info, LoaderCircle, TriangleAlert, Upload } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Notebook } from "@edgeever/shared";
import type { ImportFile, ImportFormat, ImportIssue } from "@edgeever/shared/note-import/types";
import { canConfirmImportDestination, type NoteImportController } from "@/lib/note-import/controller";
import { getImportFileAccept } from "@/lib/note-import/file-accept";
import { EVERNOTE_MIGRATION_BLOG_URL } from "@/lib/routes";
import { SpreadsheetPreview } from "./SpreadsheetPreview";
import { getImportSources } from "./import-sources";

export const ThirdPartyImportDialog = ({ controller, onOpenMemo }: { controller: NoteImportController; onOpenMemo: (memoId: string, notebookId: string) => void }) => {
  const state = useSyncExternalStore(controller.subscribe, controller.getSnapshot);
  const { t, i18n } = useTranslation();
  const importSources = getImportSources(i18n.resolvedLanguage);
  const files = useRef<HTMLInputElement>(null);
  const directory = useRef<HTMLInputElement>(null);
  const [isDragging, setIsDragging] = useState(false);
  const dragCounter = useRef(0);
  const busy = state.phase === "scanning" || state.phase === "running";
  const summary = state.summary;
  const failure = state.outcome?.failure;
  const markdown = state.format === "markdown";
  const spreadsheet = state.format === "spreadsheet";
  const needsNotebook = markdown || spreadsheet;
  const allowWorkspaceRoot = !needsNotebook || Boolean(state.keepMarkdownRoot);
  const canConfirmDestination = canConfirmImportDestination(state);

  const selectFiles = (input: HTMLInputElement, folder: boolean) => {
    const selected = Array.from(input.files ?? []);
    const folderName = folder ? selected[0]?.webkitRelativePath.split("/")[0] : undefined;
    const selection = selected.map(file => ({
      path: folder ? file.webkitRelativePath.split("/").slice(1).join("/") : file.name,
      file,
      expandArchive: !folder,
    }));
    controller.select(selection, markdown && state.phase === "ready" ? state.parentId : undefined, folderName);
    input.value = "";
  };

  const handleDragEnter = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragCounter.current += 1;
    if (event.dataTransfer.items && event.dataTransfer.items.length > 0) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragCounter.current -= 1;
    if (dragCounter.current <= 0) {
      setIsDragging(false);
      dragCounter.current = 0;
    }
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
  };

  const handleDrop = async (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragging(false);
    dragCounter.current = 0;

    const dataTransfer = event.dataTransfer;
    if (!dataTransfer) return;
    const isCurrentDrop = controller.beginDrop();
    if (!isCurrentDrop()) return;
    const fallbackFiles = Array.from(dataTransfer.files);

    try {
      const entries = Array.from(dataTransfer.items, item => item.webkitGetAsEntry?.()).filter(entry => entry != null);

      if (entries.length > 0) {
        if (markdown && entries.length !== 1) {
          controller.rejectMarkdownSelection();
          return;
        }
        const results: ImportFile[] = [];
        async function readDirectory(entry: FileSystemDirectoryEntry, pathPrefix: string) {
          const reader = entry.createReader();
          while (isCurrentDrop()) {
            const entries = await new Promise<FileSystemEntry[]>((resolve, reject) => reader.readEntries(resolve, reject));
            if (!entries.length) break;
            for (const child of entries) await readEntry(child, pathPrefix);
          }
        }
        async function readEntry(entry: FileSystemEntry, pathPrefix: string) {
          if (!isCurrentDrop()) return;
          const path = pathPrefix ? `${pathPrefix}/${entry.name}` : entry.name;
          if (entry.isFile) {
            const file = await new Promise<File>((resolve, reject) => (entry as FileSystemFileEntry).file(resolve, reject));
            if (isCurrentDrop()) results.push({ path, file, expandArchive: !pathPrefix });
          } else if (entry.isDirectory) {
            await readDirectory(entry as FileSystemDirectoryEntry, path);
          }
        }

        for (const entry of entries) {
          if (entry.isDirectory) {
            await readDirectory(entry as FileSystemDirectoryEntry, "");
          } else {
            await readEntry(entry, "");
          }
        }

        if (!isCurrentDrop()) return;
        if (results.length > 0) {
          const entry = entries[0];
          controller.select(results, undefined, entries.length === 1 && entry?.isDirectory ? entry.name : undefined);
          return;
        }
      }
    } catch {
      // Fall back to simple files if directory traversal is not supported
    }

    if (isCurrentDrop() && fallbackFiles.length > 0) {
      controller.select(
        fallbackFiles.map(file => ({
          path: file.name,
          file,
          expandArchive: true,
        }))
      );
    }
  };

  const errorText = (code: string) => t([`spreadsheetImport.${code}`, `noteImport.errors.${code}`], { defaultValue: code });
  const issueText = (issue: ImportIssue) =>
    t(markdown && issue.code === "missingAttachment" ? "noteImport.missingMarkdownAttachment" : `noteImport.issues.${issue.code}`, {
      defaultValue: issue.code,
      count: issue.code === "ignoredTags" ? Number(issue.detail) : undefined,
    });
  const foldersByKey = new Map(state.folders.map(folder => [folder.key, folder]));
  const folderDepth = (key: string): number => {
    const parent = foldersByKey.get(key)?.parentKey;
    return parent ? 1 + folderDepth(parent) : 0;
  };
  const destinationsById = new Map(state.destinations.map(notebook => [notebook.id, notebook]));
  const destinationPath = (notebook: Notebook): string => {
    const parent = notebook.parentId ? destinationsById.get(notebook.parentId) : undefined;
    return parent ? `${destinationPath(parent)} / ${notebook.name}` : notebook.name;
  };
  const destination = destinationsById.get(state.parentId);
  const selectedParentId = needsNotebook ? destination?.id : state.parentId;
  const destinationValue = selectedParentId || (!state.parentId && allowWorkspaceRoot ? "__root" : "");
  const markdownDestination = [
    destination ? destinationPath(destination) : undefined,
    state.keepMarkdownRoot ? state.markdownFolderName : undefined,
  ].filter(Boolean).join(" / ");
  const openResult = (memoId: string, notebookId: string) => {
    controller.hide();
    onOpenMemo(memoId, notebookId);
  };
  const formatHintNotice =
    state.format === "notion" || state.format === "siyuan" || state.format === "flomo"
      ? t(`noteImport.${state.format}Hint`)
      : null;
  const obsidianAttachmentOption = state.format === "obsidian" ? (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
      <div className="space-y-1">
        <label htmlFor="import-unreferenced-attachments" className="text-xs font-medium">{t("noteImport.unreferencedAttachments")}</label>
        <p className="text-xs text-muted-foreground">{t("noteImport.unreferencedAttachmentsHint")}</p>
      </div>
      <Switch
        id="import-unreferenced-attachments"
        checked={state.includeUnreferencedAttachments}
        disabled={busy}
        onCheckedChange={controller.setIncludeUnreferencedAttachments}
      />
    </div>
  ) : null;
  const evernoteAttachmentOption = state.format === "evernote" ? (
    <div className="flex items-center justify-between gap-4 rounded-lg border p-3">
      <div className="space-y-1">
        <label htmlFor="import-skip-invalid-attachments" className="text-xs font-medium">{t("noteImport.skipInvalidEvernoteAttachments")}</label>
        <p className="text-xs text-muted-foreground">{t("noteImport.skipInvalidEvernoteAttachmentsHint")}</p>
      </div>
      <Switch
        id="import-skip-invalid-attachments"
        checked={state.skipInvalidEvernoteAttachments}
        disabled={busy}
        onCheckedChange={controller.setSkipInvalidEvernoteAttachments}
      />
    </div>
  ) : null;

  return (
    <Dialog
      open={state.open}
      onOpenChange={open => {
        if (!open) controller.dismiss();
      }}
    >
      <DialogContent className={`flex max-h-[90dvh] flex-col gap-5 overflow-hidden ${spreadsheet && state.phase === "ready" ? "sm:max-w-5xl" : "sm:max-w-xl"}`}>
        <DialogHeader>
          <DialogTitle className="px-8 text-lg font-semibold tracking-tight sm:pl-0">{t(markdown ? "noteImport.markdownImport" : "noteImport.title")}</DialogTitle>
          <DialogDescription className="sr-only">
            {t(spreadsheet ? "spreadsheetImport.hint" : markdown ? "noteImport.markdownHint" : "noteImport.description")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 space-y-5 overflow-y-auto pr-1">
          {state.phase === "idle" ? (
            <div className="space-y-4">
              <div className="space-y-2">
                <span id="note-import-source" className="text-xs font-medium text-muted-foreground">
                  {t("noteImport.sourceType")}
                </span>
                <ToggleGroup
                  type="single"
                  aria-labelledby="note-import-source"
                  className="grid grid-cols-1 gap-2.5 sm:grid-cols-2"
                  value={state.format}
                  onValueChange={value => {
                    if (value) controller.setFormat(value as ImportFormat);
                  }}
                >
                  {Object.entries(importSources).map(([format, { label, logo, formatHint }]) => {
                    const active = state.format === format;
                    return (
                      <ToggleGroupItem
                        key={format}
                        value={format}
                        variant="outline"
                        className={`flex h-auto w-full flex-col items-start gap-1.5 rounded-lg border p-3 text-left transition-all ${
                          active
                            ? "border-primary/80 bg-primary/5 text-foreground ring-1 ring-primary/20 shadow-2xs"
                            : "border-border/60 bg-card hover:border-border hover:bg-muted/30 text-muted-foreground"
                        }`}
                      >
                        <div className="flex w-full items-center justify-between gap-1.5">
                          <div className="flex items-center gap-2 min-w-0">
                            {logo ? <img src={logo} alt="" className="size-4 shrink-0 object-contain" /> : <FileText aria-hidden="true" className="size-4 shrink-0" />}
                            <span className="truncate text-xs font-medium text-foreground">{label}</span>
                          </div>
                          {active ? <span className="size-1.5 shrink-0 rounded-full bg-primary" /> : null}
                        </div>
                        <span className="font-mono text-[11px] text-muted-foreground">{formatHint}</span>
                      </ToggleGroupItem>
                    );
                  })}
                </ToggleGroup>
              </div>

              {obsidianAttachmentOption}
              {evernoteAttachmentOption}
              {formatHintNotice ? (
                <div className="flex items-start gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
                  <Info aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
                  <span>{formatHintNotice}</span>
                </div>
              ) : null}

              {/* Dropzone Container */}
              <div
                className={`relative flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-6 text-center transition-all sm:p-7 ${
                  isDragging
                    ? "border-primary bg-primary/5 scale-[0.99]"
                    : "border-border/70 bg-muted/15 hover:border-border hover:bg-muted/30"
                }`}
                onDragEnter={handleDragEnter}
                onDragOver={handleDragOver}
                onDragLeave={handleDragLeave}
                onDrop={handleDrop}
              >
                <div className="mb-3 flex size-11 items-center justify-center rounded-full border border-border/50 bg-background text-muted-foreground shadow-2xs">
                  <Upload className="size-5" />
                </div>
                <p className="text-sm font-medium text-foreground">
                  {t("noteImport.dropzoneTitle")}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t(spreadsheet ? "spreadsheetImport.hint" : markdown ? "noteImport.markdownHint" : "noteImport.dropzoneHint")}
                </p>

                <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                  <Button
                    type="button"
                    variant="soft"
                    size="sm"
                    className="h-8 gap-1.5 text-xs shadow-2xs cursor-pointer"
                    onClick={() => files.current?.click()}
                  >
                    <FileUp className="size-3.5" />
                    {t(markdown ? "noteImport.chooseMarkdownFile" : "noteImport.files")}
                  </Button>
                  {!spreadsheet && <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 text-xs shadow-2xs cursor-pointer"
                    onClick={() => directory.current?.click()}
                  >
                    <Folder className="size-3.5" />
                    {t("noteImport.folder")}
                  </Button>}
                </div>

                <div className="mt-3.5 flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <span>{t("noteImport.supportedFormats")}</span>
                  <span className="font-mono rounded border border-border/50 bg-background/80 px-1.5 py-0.5 text-foreground/80">
                    {importSources[state.format].formatHint}
                  </span>
                </div>
              </div>
            </div>
          ) : null}

          <input
            ref={files}
            type="file"
            multiple={!markdown}
            className="hidden"
            data-testid="note-import-files"
            accept={getImportFileAccept(state.format)}
            onChange={event => selectFiles(event.currentTarget, false)}
          />
          <input
            ref={directory}
            type="file"
            multiple
            className="hidden"
            data-testid="note-import-directory"
            {...{ webkitdirectory: "", directory: "" }}
            onChange={event => selectFiles(event.currentTarget, true)}
          />

          {state.phase === "scanning" ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-border/60 bg-muted/20 py-10 px-6 text-center" role="status">
              <LoaderCircle className="size-8 animate-spin text-primary" />
              <p className="mt-3 text-sm font-medium text-foreground">{t("noteImport.scanning")}</p>
              <p className="mt-1 max-w-md truncate font-mono text-xs text-muted-foreground" title={state.scanningPath}>
                {state.scanningPath}
              </p>
            </div>
          ) : null}

          {state.phase === "scanning" || state.phase === "ready" ? obsidianAttachmentOption : null}
          {state.phase === "scanning" || state.phase === "ready" ? evernoteAttachmentOption : null}

          {summary && !spreadsheet ? (
            <dl className="grid grid-cols-3 gap-3 rounded-xl border border-border/60 bg-muted/30 p-4 text-center">
              {([ ["notebooks", summary.notebooks], ["notes", summary.notes], ["resources", summary.resources] ] as const).map(([label, count]) => (
                <div key={label} className="space-y-1">
                  <dd className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">{count.toLocaleString()}</dd>
                  <dt className="text-xs text-muted-foreground">{t(`noteImport.${label}`)}</dt>
                </div>
              ))}
            </dl>
          ) : null}

          {state.phase === "ready" ? (
            <div className="space-y-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">{t("noteImport.destination")}</label>
                <Select value={destinationValue} onValueChange={value => controller.setParent(value === "__root" ? "" : value)}>
                  <SelectTrigger aria-label={t("noteImport.destination")} className="w-full">
                    <SelectValue placeholder={t("noteImport.errors.chooseMarkdownDestination")} />
                  </SelectTrigger>
                  <SelectContent>
                    {allowWorkspaceRoot && <SelectItem value="__root">{t("noteImport.topLevel")}</SelectItem>}
                    {state.destinations.map(notebook => (
                      <SelectItem value={notebook.id} key={notebook.id}>
                        {destinationPath(notebook)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {needsNotebook && state.destinationStatus === "loading" && (
                  <p role="status" className="text-xs text-muted-foreground">{t("workspace.loading.notebooks")}</p>
                )}
                {needsNotebook && state.destinationStatus === "error" && (
                  <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
                    <p role="status">{t("noteImport.destinationLoadFailed")}</p>
                    <Button type="button" size="sm" variant="ghost" onClick={() => void controller.refreshDestinations()}>{t("common.refresh")}</Button>
                  </div>
                )}
                {needsNotebook && state.destinationStatus === "ready" && state.parentId && !destination && (
                  <p role="status" className="text-xs text-muted-foreground">{errorText("missingParent")}</p>
                )}
              </div>
              {markdown && state.markdownFolderName && (
                <div className="flex items-center justify-between gap-3">
                  <label className="text-xs font-medium" htmlFor="note-import-keep-markdown-root">{t("noteImport.keepMarkdownRoot")}</label>
                  <Switch id="note-import-keep-markdown-root" checked={Boolean(state.keepMarkdownRoot)} onCheckedChange={controller.setKeepMarkdownRoot} />
                </div>
              )}
              {markdown && canConfirmDestination && markdownDestination && (
                <p className="break-words text-xs text-muted-foreground">{t("noteImport.markdownRootDestination", { path: markdownDestination })}</p>
              )}
              {markdown && !state.markdownFolderName && (
                <p className="text-xs text-muted-foreground">
                  {t("noteImport.markdownAttachmentHint")}{" "}
                  <button type="button" className="cursor-pointer text-foreground underline underline-offset-2" onClick={() => directory.current?.click()}>{t("noteImport.folder")}</button>
                </p>
              )}
              {spreadsheet && summary?.spreadsheet && <SpreadsheetPreview preview={summary.spreadsheet} pending={state.mappingPending} onChange={controller.configureSheet} />}
              {(!needsNotebook || Boolean(summary?.notebooks)) && (
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">{t("noteImport.folderPreview")}</span>
                <div className="max-h-48 overflow-y-auto rounded-lg border border-border/70 bg-card p-3">
                  <ul className="space-y-1.5 text-sm" aria-label={t("noteImport.folderPreview")}>
                    {state.folders.map(folder => (
                      <li
                        key={folder.key}
                        className="flex items-center gap-2 break-all text-xs text-foreground/90"
                        style={{ paddingInlineStart: Math.min(folderDepth(folder.key), 10) * 14 }}
                      >
                        <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                        {folder.name}
                      </li>
                    ))}
                  </ul>
                  {summary && state.folders.length < summary.notebooks ? (
                    <Button variant="ghost" size="sm" className="mt-2 text-xs" onClick={() => void controller.more("notebook")}>
                      {t("noteImport.more")}
                    </Button>
                  ) : null}
                </div>
              </div>
              )}
            </div>
          ) : null}

          {state.phase === "running" && state.progress ? (
            <div className="space-y-3 rounded-xl border border-border/60 bg-muted/20 p-4" role="status" aria-live="polite">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-foreground">{t(`noteImport.phases.${state.progress.phase}`)}</span>
                <span className="font-mono tabular-nums text-muted-foreground">
                  {state.progress.unit === "bytes"
                    ? `${(state.progress.completed / 1048576).toFixed(1)} / ${(state.progress.total / 1048576).toFixed(1)} MiB`
                    : `${state.progress.completed} / ${state.progress.total}`}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuemin={0} aria-valuemax={state.progress.total} aria-valuenow={state.progress.completed}>
                <div
                  className="h-full bg-primary transition-[width] duration-200"
                  style={{ width: `${state.progress.total ? (state.progress.completed / state.progress.total) * 100 : 0}%` }}
                />
              </div>
              <p className="truncate font-mono text-xs text-muted-foreground" title={state.progress.path}>
                {state.progress.path}
              </p>
            </div>
          ) : null}

          {(state.phase === "ready" || state.phase === "finished") && state.issues.length > 0 ? (
            <details className="rounded-xl border border-border/70 bg-card p-3" open>
              <summary className="cursor-pointer text-xs font-medium text-foreground/80 hover:text-foreground">
                {t("noteImport.issueCounts", { errors: summary?.errors ?? 0, warnings: summary?.warnings ?? 0 })}
              </summary>
              <ul className="mt-3 space-y-2.5 text-xs">
                {state.issues.map(issue => (
                  <li key={issue.key} className="break-words space-y-0.5">
                    <p className={issue.severity === "error" ? "font-medium text-destructive" : "text-muted-foreground"}>
                      {issueText(issue)}
                    </p>
                    <p className="break-all font-mono text-[11px] text-muted-foreground/80">
                      {issue.path}
                      {issue.detail && issue.code !== "ignoredTags" ? ` · ${issue.detail}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
              {summary && state.issues.length < summary.errors + summary.warnings ? (
                <Button size="sm" variant="ghost" className="mt-2 text-xs" onClick={() => void controller.more("issue")}>
                  {t("noteImport.more")}
                </Button>
              ) : null}
            </details>
          ) : null}

          {state.outcome ? (
            <div className="space-y-2 rounded-xl border border-border/60 bg-muted/20 p-4" role="status">
              <p className="flex items-center gap-2 text-sm font-medium">
                {state.outcome.completed === summary?.notes ? (
                  <CheckCircle2 className="size-4 text-emerald-600" />
                ) : (
                  <TriangleAlert className="size-4 text-amber-600" />
                )}
                {t(
                  state.outcome.cancelled
                    ? "noteImport.cancelled"
                    : state.outcome.completed === summary?.notes
                      ? "noteImport.complete"
                      : "noteImport.incomplete",
                  { completed: state.outcome.completed, total: summary?.notes ?? 0 }
                )}
              </p>
              {state.outcome.syncPending ? <p className="text-xs text-amber-700">{t("noteImport.syncPending")}</p> : null}
              {failure && !state.results.some(result => result.key === failure.key) ? (
                <p className="break-all text-xs text-destructive">
                  {failure.path} · {errorText(failure.uncertain ? "uncertainResource" : failure.message)}
                </p>
              ) : null}
            </div>
          ) : null}

          {state.error ? (
            <p className="break-words text-xs text-destructive" role="alert">
              {errorText(state.error)}
            </p>
          ) : null}

          {state.phase === "finished" && state.results.length ? (
            <div className="max-h-60 overflow-y-auto space-y-2 rounded-xl border border-border/70 bg-card p-3 text-xs">
              {state.results.map(result => (
                <div key={result.key} className="flex items-start justify-between gap-3 border-b border-border/40 pb-2 last:border-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="break-all font-medium text-foreground">{result.path}</p>
                    {!result.complete ? (
                      <p className="text-destructive">{errorText(result.uncertain ? "uncertainResource" : result.error ?? "incomplete")}</p>
                    ) : null}
                  </div>
                  <Button size="sm" variant="ghost" className="h-7 shrink-0 text-xs px-2" onClick={() => openResult(result.memo.id, result.memo.notebookId)}>
                    {t("noteImport.openNote")}
                  </Button>
                </div>
              ))}
              {state.results.length < state.resultCount ? (
                <Button size="sm" variant="ghost" className="text-xs" onClick={() => void controller.more("result")}>
                  {t("noteImport.more")}
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>

        <DialogFooter className="gap-2 sm:justify-between border-t border-border/40 pt-3">
          {!spreadsheet && <Button asChild variant="ghost" size="sm" className="px-0 text-muted-foreground hover:text-foreground">
            <a href={EVERNOTE_MIGRATION_BLOG_URL} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="mr-1 size-3.5" />
              {t("noteImport.guide")}
            </a>
          </Button>}
          <div className="ml-auto flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" onClick={busy ? controller.cancel : controller.dismiss}>
              {t(busy ? "noteImport.cancel" : "noteImport.close")}
            </Button>
            {state.phase === "ready" ? (
              <Button size="sm" disabled={!summary?.notes || summary.errors > 0 || !canConfirmDestination} onClick={controller.run}>
                {t("noteImport.confirm")}
              </Button>
            ) : null}
            {state.phase === "finished" && summary && !summary.errors ? (
              <>
                {(state.outcome?.completed ?? 0) < summary.notes ? (
                  <Button size="sm" onClick={controller.run}>
                    {t("noteImport.retry")}
                  </Button>
                ) : null}
                <Button size="sm" variant="outline" onClick={() => void controller.restart()}>
                  {t("noteImport.another")}
                </Button>
              </>
            ) : null}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
