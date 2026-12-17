import {
  defaultEmbeddedCanvasLabel,
  EmbeddedCanvas as BaseEmbeddedCanvas,
  EMBEDDED_CANVAS_PREVIEW_FILENAME,
  EMBEDDED_CANVAS_SCENE_FILENAME,
  normalizeEmbeddedCanvasAttributes,
  resolveEmbeddedCanvasPreviewSrc,
  type EmbeddedCanvasAttributes,
  type EmbeddedCanvasKind,
} from "@edgeever/shared";
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Check,
  GitFork,
  LoaderCircle,
  Maximize2,
  Minimize2,
  Network,
  Pencil,
  PenTool,
  Sparkles,
  Trash2,
  Workflow,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { isDesktopResourceRuntime, toDesktopResourceUrl } from "@/lib/desktop-resources";
import type { EdgeEverRepository } from "@/lib/repository";
import { validateWhiteboardSceneBlob } from "@/lib/whiteboard-save";
import type { EmbeddedExcalidrawHandle } from "./EmbeddedExcalidrawPanel";

const EmbeddedExcalidrawPanel = lazy(() => import("./EmbeddedExcalidrawPanel"));

const DEFAULT_CANVAS_HEIGHT = 420;
const EXPANDED_CANVAS_HEIGHT = 600;

let autoOpenNextEmptyCanvas = false;

export const requestAutoEditNextEmbeddedCanvas = () => {
  autoOpenNextEmptyCanvas = true;
};

const kindIcon = (kind: EmbeddedCanvasKind) => {
  switch (kind) {
    case "mind-map":
      return Network;
    case "flowchart":
      return Workflow;
    case "architecture":
      return GitFork;
    case "infographic":
      return Sparkles;
    case "whiteboard":
    default:
      return PenTool;
  }
};

export type EmbeddedCanvasExtensionOptions = {
  getMemoId?: () => string | null;
  repository?: Pick<EdgeEverRepository, "readResource" | "uploadMemoResource" | "deleteResource">;
};

export const EmbeddedCanvasCard = ({
  node,
  editor,
  updateAttributes,
  deleteNode,
  selected,
  getMemoId,
  repository,
}: NodeViewProps & EmbeddedCanvasExtensionOptions) => {
  const { t } = useTranslation();
  const attributes = useMemo(
    () =>
      normalizeEmbeddedCanvasAttributes(node.attrs) ?? {
        kind: "whiteboard" as const,
        resourceId: "",
        previewResourceId: "",
        previewUrl: "",
        title: "",
        width: null,
        height: null,
        aspectRatio: null,
        texts: [],
      },
    [node.attrs],
  );
  const editable = Boolean(editor?.isEditable);
  const canEditWhiteboard = editable && attributes.kind === "whiteboard" && Boolean(repository);

  const [editing, setEditing] = useState(() => {
    if (autoOpenNextEmptyCanvas && canEditWhiteboard && !attributes.resourceId && !attributes.previewResourceId) {
      autoOpenNextEmptyCanvas = false;
      return true;
    }
    return false;
  });
  const [draftTitle, setDraftTitle] = useState(attributes.title);
  const [canvasHeight, setCanvasHeight] = useState<number>(attributes.height ?? DEFAULT_CANVAS_HEIGHT);
  const [loadingScene, setLoadingScene] = useState(false);
  const [saving, setSaving] = useState(false);
  const [sceneDirty, setSceneDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadedSceneBlob, setLoadedSceneBlob] = useState<Blob | null>(null);
  const [localPreviewObjectUrl, setLocalPreviewObjectUrl] = useState<string | null>(null);
  const excalidrawHandleRef = useRef<EmbeddedExcalidrawHandle | null>(null);

  useEffect(() => {
    if (!editing) {
      setDraftTitle(attributes.title);
      setCanvasHeight(attributes.height ?? DEFAULT_CANVAS_HEIGHT);
    }
  }, [attributes.height, attributes.title, editing]);

  const directPreviewSrc = useMemo(() => {
    const resolved = resolveEmbeddedCanvasPreviewSrc(attributes);
    if (!resolved) return "";
    if (attributes.previewUrl) return resolved;
    return isDesktopResourceRuntime() ? toDesktopResourceUrl(resolved) : resolved;
  }, [attributes]);

  useEffect(() => {
    const resourceId = attributes.previewResourceId;
    if (!resourceId || attributes.previewUrl || !repository || (!resourceId.startsWith("local_resource_") && !isDesktopResourceRuntime())) {
      setLocalPreviewObjectUrl(null);
      return;
    }
    if (!resourceId.startsWith("local_resource_")) {
      setLocalPreviewObjectUrl(null);
      return;
    }
    let active = true;
    let objectUrl: string | null = null;
    void repository
      .readResource(resourceId)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setLocalPreviewObjectUrl(objectUrl);
      })
      .catch(() => {
        if (active) setLocalPreviewObjectUrl(null);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [attributes.previewResourceId, attributes.previewUrl, repository]);

  const effectivePreviewSrc = localPreviewObjectUrl || directPreviewSrc;

  const beginEdit = useCallback(async () => {
    if (!canEditWhiteboard || !repository) return;
    setError(null);
    setSceneDirty(false);
    setDraftTitle(attributes.title);
    setCanvasHeight(attributes.height ?? DEFAULT_CANVAS_HEIGHT);
    if (!attributes.resourceId) {
      setLoadedSceneBlob(null);
      setEditing(true);
      return;
    }
    setLoadingScene(true);
    try {
      const blob = await validateWhiteboardSceneBlob(
        await repository.readResource(attributes.resourceId),
        t("whiteboard.loadError"),
      );
      setLoadedSceneBlob(blob);
      setEditing(true);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.loadError"));
    } finally {
      setLoadingScene(false);
    }
  }, [attributes.height, attributes.resourceId, attributes.title, canEditWhiteboard, repository, t]);

  useEffect(() => {
    if (editing && attributes.resourceId && !loadedSceneBlob && !loadingScene) {
      void beginEdit();
    }
  }, [attributes.resourceId, beginEdit, editing, loadedSceneBlob, loadingScene]);

  const handleSave = async () => {
    if (!repository || saving) return;
    const handle = excalidrawHandleRef.current;
    if (!handle) {
      setEditing(false);
      return;
    }

    const memoId = getMemoId?.() ?? null;
    setSaving(true);
    setError(null);
    let uploadedSceneId = "";
    let uploadedPreviewId = "";
    let committed = false;

    try {
      const snapshot = await handle.captureSnapshot();
      const trimmedTitle = draftTitle.trim().slice(0, 500);
      if (snapshot.isEmpty) {
        updateAttributes({
          resourceId: "",
          previewResourceId: "",
          previewUrl: "",
          title: trimmedTitle,
          height: canvasHeight,
          texts: [],
        } satisfies Partial<EmbeddedCanvasAttributes>);
        committed = true;
        setEditing(false);
        setSceneDirty(false);
        return;
      }

      if (!sceneDirty && attributes.resourceId) {
        updateAttributes({
          title: trimmedTitle,
          height: canvasHeight,
        } satisfies Partial<EmbeddedCanvasAttributes>);
        committed = true;
        setEditing(false);
        return;
      }

      if (!memoId) {
        throw new Error(t("embeddedCanvas.missingNote"));
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        throw new Error(t("whiteboard.offline"));
      }

      const sceneFile = new File([snapshot.sceneJson], EMBEDDED_CANVAS_SCENE_FILENAME, {
        type: "application/vnd.excalidraw+json",
      });
      const sceneUpload = await repository.uploadMemoResource(memoId, sceneFile);
      uploadedSceneId = sceneUpload.resource.id;

      if (snapshot.previewPng) {
        const previewFile = new File([snapshot.previewPng], EMBEDDED_CANVAS_PREVIEW_FILENAME, {
          type: "image/png",
        });
        const previewUpload = await repository.uploadMemoResource(memoId, previewFile);
        uploadedPreviewId = previewUpload.resource.id;
      }

      updateAttributes({
        resourceId: uploadedSceneId,
        previewResourceId: uploadedPreviewId,
        previewUrl: "",
        title: trimmedTitle,
        height: canvasHeight,
        texts: snapshot.texts,
      } satisfies Partial<EmbeddedCanvasAttributes>);
      committed = true;
      setEditing(false);
      setSceneDirty(false);
      setLoadedSceneBlob(null);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("whiteboard.error"));
    } finally {
      if (!committed) {
        if (uploadedSceneId) await repository.deleteResource(uploadedSceneId).catch(() => undefined);
        if (uploadedPreviewId) await repository.deleteResource(uploadedPreviewId).catch(() => undefined);
      }
      setSaving(false);
    }
  };

  const handleCancel = () => {
    setError(null);
    setSceneDirty(false);
    setLoadedSceneBlob(null);
    setEditing(false);
  };

  const KindIcon = kindIcon(attributes.kind);
  const kindLabel = t(`embeddedCanvas.kinds.${attributes.kind}`, {
    defaultValue: defaultEmbeddedCanvasLabel(attributes.kind),
  });
  const displayTitle = attributes.title || kindLabel;

  return (
    <NodeViewWrapper
      className="edgeever-embedded-canvas-node my-4"
      contentEditable={false}
      data-embedded-canvas-kind={attributes.kind}
    >
      <div
        className={`overflow-hidden rounded-xl border bg-card transition-shadow ${
          selected
            ? "border-emerald-500/70 ring-2 ring-emerald-500/20"
            : "border-slate-200 dark:border-slate-700"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-3 py-2 dark:border-slate-800 dark:bg-slate-900/40">
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <KindIcon className="h-4 w-4 shrink-0 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
            {editing ? (
              <input
                type="text"
                value={draftTitle}
                onChange={(event) => setDraftTitle(event.target.value)}
                onKeyDown={(event) => event.stopPropagation()}
                placeholder={t("embeddedCanvas.titlePlaceholder")}
                aria-label={t("embeddedCanvas.titleLabel")}
                className="min-w-0 flex-1 rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
              />
            ) : (
              <span className="truncate text-xs font-medium text-slate-700 dark:text-slate-200">
                {displayTitle}
              </span>
            )}
            {!editing && attributes.kind !== "whiteboard" ? (
              <span className="shrink-0 rounded bg-slate-200/80 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {t("embeddedCanvas.previewOnlyBadge")}
              </span>
            ) : null}
          </div>

          <TooltipProvider delayDuration={0} skipDelayDuration={0}>
            <div className="flex shrink-0 items-center gap-1">
              {editing ? (
                <>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={
                          canvasHeight >= EXPANDED_CANVAS_HEIGHT
                            ? t("embeddedCanvas.compactHeight")
                            : t("embeddedCanvas.expandHeight")
                        }
                        onClick={() =>
                          setCanvasHeight((current) =>
                            current >= EXPANDED_CANVAS_HEIGHT ? DEFAULT_CANVAS_HEIGHT : EXPANDED_CANVAS_HEIGHT,
                          )
                        }
                      >
                        {canvasHeight >= EXPANDED_CANVAS_HEIGHT ? (
                          <Minimize2 className="h-3.5 w-3.5" />
                        ) : (
                          <Maximize2 className="h-3.5 w-3.5" />
                        )}
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      {canvasHeight >= EXPANDED_CANVAS_HEIGHT
                        ? t("embeddedCanvas.compactHeight")
                        : t("embeddedCanvas.expandHeight")}
                    </TooltipContent>
                  </Tooltip>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 gap-1 px-2 text-xs"
                    disabled={saving}
                    onClick={handleCancel}
                  >
                    <X className="h-3.5 w-3.5" />
                    {t("embeddedCanvas.cancel")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="h-7 gap-1 px-2.5 text-xs"
                    disabled={saving}
                    onClick={() => void handleSave()}
                  >
                    {saving ? (
                      <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="h-3.5 w-3.5" />
                    )}
                    {saving ? t("whiteboard.saving") : t("embeddedCanvas.done")}
                  </Button>
                </>
              ) : (
                <>
                  {canEditWhiteboard ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 gap-1 px-2.5 text-xs"
                      disabled={loadingScene}
                      onClick={() => void beginEdit()}
                    >
                      {loadingScene ? (
                        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Pencil className="h-3.5 w-3.5" />
                      )}
                      {attributes.resourceId ? t("embeddedCanvas.edit") : t("embeddedCanvas.startDrawing")}
                    </Button>
                  ) : null}
                  {editable ? (
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7 text-slate-500 hover:text-rose-600"
                          aria-label={t("embeddedCanvas.remove")}
                          onClick={() => deleteNode()}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent side="bottom">{t("embeddedCanvas.remove")}</TooltipContent>
                    </Tooltip>
                  ) : null}
                </>
              )}
            </div>
          </TooltipProvider>
        </div>

        {error ? (
          <div role="alert" className="border-b border-rose-100 bg-rose-50 px-3 py-1.5 text-xs text-rose-700 dark:border-rose-900/40 dark:bg-rose-950/30 dark:text-rose-300">
            {error}
          </div>
        ) : null}

        {editing ? (
          <Suspense
            fallback={
              <div
                className="flex items-center justify-center gap-2 bg-white text-xs text-slate-500"
                style={{ height: canvasHeight }}
              >
                <LoaderCircle className="h-4 w-4 animate-spin" />
                <span>{t("whiteboard.loading")}</span>
              </div>
            }
          >
            <EmbeddedExcalidrawPanel
              initialSceneBlob={loadedSceneBlob}
              height={canvasHeight}
              onReady={(handle) => {
                excalidrawHandleRef.current = handle;
              }}
              onSceneDirty={() => setSceneDirty(true)}
            />
          </Suspense>
        ) : effectivePreviewSrc ? (
          <div
            className={`relative flex items-center justify-center bg-white p-3 ${canEditWhiteboard ? "cursor-pointer" : ""}`}
            onClick={canEditWhiteboard ? () => void beginEdit() : undefined}
          >
            <img
              src={effectivePreviewSrc}
              alt={displayTitle}
              className="max-h-[460px] w-full rounded object-contain"
              loading="lazy"
            />
          </div>
        ) : (
          <div
            className={`flex min-h-40 flex-col items-center justify-center gap-2 bg-slate-50/50 px-4 py-8 text-center dark:bg-slate-900/20 ${canEditWhiteboard ? "cursor-pointer" : ""}`}
            onClick={canEditWhiteboard ? () => void beginEdit() : undefined}
          >
            <KindIcon className="h-7 w-7 text-slate-400" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-600 dark:text-slate-300">
              {attributes.kind === "whiteboard"
                ? canEditWhiteboard
                  ? t("embeddedCanvas.emptyPrompt")
                  : t("embeddedCanvas.emptyReadOnly")
                : t("embeddedCanvas.unsupportedKindPlaceholder", { kind: kindLabel })}
            </p>
            {canEditWhiteboard ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="mt-1 h-8 gap-1.5 text-xs"
                disabled={loadingScene}
                onClick={(event) => {
                  event.stopPropagation();
                  void beginEdit();
                }}
              >
                <PenTool className="h-3.5 w-3.5" />
                {t("embeddedCanvas.startDrawing")}
              </Button>
            ) : null}
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
};

export const createEmbeddedCanvasExtension = (
  options: EmbeddedCanvasExtensionOptions = {},
) =>
  BaseEmbeddedCanvas.extend({
    addNodeView() {
      return ReactNodeViewRenderer((props) => (
        <EmbeddedCanvasCard
          {...props}
          getMemoId={options.getMemoId}
          repository={options.repository}
        />
      ));
    },
  });
