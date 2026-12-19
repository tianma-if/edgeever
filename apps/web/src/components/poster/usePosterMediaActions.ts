import { useCallback, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { z } from "zod";
import {
  resizePosterDocument,
  type MemoDetail,
  type PosterDocument,
  type PosterElement,
} from "@edgeever/shared";
import { api } from "@/lib/api";
import { createClientUuid } from "@/lib/client-id";
import { copyImageBlobToClipboard } from "@/lib/clipboard";
import { compressImageForUpload } from "@/lib/image-compression";
import { downloadBlob } from "@/lib/infographic-image-export";
import { isLocalMemoId } from "@/lib/local-mirror";
import { renderPosterBlob } from "@/lib/poster-canvas";
import {
  applyPosterDesign,
  DESIGN_TEMPLATES,
  PLATFORMS,
  posterImageSlot,
} from "@/lib/poster-design/templates";
import {
  posterImageReplacementTarget,
  replacePosterImage,
} from "@/lib/poster-image-replacement";
import type { EdgeEverRepository } from "@/lib/repository";
import {
  createLocalEditSession,
  requiresLocalEditSession,
} from "../editor/editor-pane-helpers";

export type PosterMediaActionsOptions = {
  repository: EdgeEverRepository;
  zh: boolean;
  title: string;
  document: PosterDocument;
  active: PosterElement | undefined;
  busy: boolean;
  setBusy: Dispatch<SetStateAction<boolean>>;
  setError: Dispatch<SetStateAction<string | null>>;
  setToast: Dispatch<SetStateAction<string>>;
  setTemplateFontsLoading: Dispatch<SetStateAction<boolean>>;
  setAutoFit: Dispatch<SetStateAction<boolean>>;
  exportScale: number;
  setExportScale: Dispatch<SetStateAction<number>>;
  exportQuality: number;
  currentRef: MutableRefObject<{
    title: string;
    document: PosterDocument;
    tagsText: string;
  }>;
  currentMemoRef: MutableRefObject<MemoDetail>;
  saveRef: MutableRefObject<(options?: { flushSync?: boolean }) => Promise<boolean>>;
  onSavedRef: MutableRefObject<(memo: MemoDetail) => Promise<void>>;
  readResource: (id: string) => Promise<Blob>;
  exitActiveTextEditing: () => void;
  waitForMappedMemoId: () => Promise<string>;
  commit: (next: PosterDocument, redraw?: boolean) => void;
  add: (element: PosterElement) => void;
  updateElement: (patch: Partial<PosterElement>) => void;
  syncSelection: (ids: string[]) => void;
  onOpenCompanionNote?: (id: string, notebookId: string) => void;
  t: (key: string) => string;
};

export function usePosterMediaActions({
  repository,
  zh,
  title,
  document,
  active,
  busy,
  setBusy,
  setError,
  setToast,
  setTemplateFontsLoading,
  setAutoFit,
  exportScale,
  setExportScale,
  exportQuality,
  currentRef,
  currentMemoRef,
  saveRef,
  onSavedRef,
  readResource,
  exitActiveTextEditing,
  waitForMappedMemoId,
  commit,
  add,
  updateElement,
  syncSelection,
  onOpenCompanionNote,
  t,
}: PosterMediaActionsOptions) {
  const run = useCallback(
    async (action: () => Promise<void>) => {
      if (busy) return;
      setBusy(true);
      setError(null);
      try {
        await action();
      } catch (caught) {
        setError(
          caught instanceof z.ZodError || caught instanceof SyntaxError
            ? t("poster.aiInvalid")
            : caught instanceof Error
              ? caught.message
              : t("poster.error"),
        );
      } finally {
        setBusy(false);
      }
    },
    [busy, setBusy, setError, t],
  );

  const exportImage = (format: "png" | "jpeg" | "webp") =>
    run(async () => {
      exitActiveTextEditing();
      const blob = await renderPosterBlob(
        currentRef.current.document,
        readResource,
        format,
        false,
        exportScale,
        exportQuality,
      );
      downloadBlob(
        blob,
        `${title.trim().replace(/[\\/:*?"<>|]/g, "_") || "poster"}.${format === "jpeg" ? "jpg" : format}`,
      );
    });

  const insertInSource = () =>
    run(async () => {
      const sourceId = document.sourceMemoId;
      if (!sourceId) return;
      if (!navigator.onLine) throw new Error(t("poster.offline"));
      if (!(await saveRef.current({ flushSync: true }))) return;
      const { memo: source } = await repository.getMemo(sourceId);
      if (
        source.isDeleted ||
        /<!--\s*edgeever-(?:poster|diagram|table|infographic)-v1:/.test(
          source.contentMarkdown,
        )
      ) {
        throw new Error(t("poster.sourceUnavailable"));
      }
      const blob = await renderPosterBlob(
        currentRef.current.document,
        readResource,
      );
      const { resource } = await repository.uploadMemoResource(
        source.id,
        new File([blob], "poster.png", { type: "image/png" }),
      );
      let inserted = false;
      try {
        const sourceSession = requiresLocalEditSession(source)
          ? createLocalEditSession(source)
          : (await api.createMemoEditSession(source.id)).editSession;
        const markdown = `${source.contentMarkdown}\n\n![${title.replace(/[[\]\\\n]/g, " ")}](${resource.url})`;
        const result = await repository.updateMemo(source, {
          expectedRevision: source.revision,
          expectedContentHash: source.contentHash,
          editSessionId: sourceSession.id,
          contentMarkdown: markdown,
          contentJson: {
            ...source.contentJson,
            content: [
              ...(source.contentJson.content ?? []),
              { type: "image", attrs: { src: resource.url, alt: title } },
            ],
          },
          title: source.title ?? "",
          tags: source.tags,
        });
        inserted = true;
        await onSavedRef.current(result.memo);
        onOpenCompanionNote?.(source.id, source.notebookId);
      } finally {
        if (!inserted) {
          const latest = await repository.getMemo(source.id).catch(() => null);
          if (
            latest &&
            !JSON.stringify(latest.memo.contentJson).includes(resource.id) &&
            !latest.memo.contentMarkdown.includes(resource.id)
          ) {
            await repository.deleteResource(resource.id).catch(() => undefined);
          }
        }
      }
    });

  const designAt = async (
    id: string,
    width = currentRef.current.document.width,
    height = currentRef.current.document.height,
    platformId = currentRef.current.document.platformId,
  ) => {
    exitActiveTextEditing();
    const value = currentRef.current.document;
    setTemplateFontsLoading(true);
    try {
      const built = await applyPosterDesign(value, id, zh, width, height, {
        title: t("poster.defaultHeading"),
        subtitle: t("poster.defaultSubtitle"),
      });
      return { ...built, platformId };
    } finally {
      setTemplateFontsLoading(false);
    }
  };

  const applyTemplate = (id: string) =>
    run(async () => {
      const next = await designAt(id);
      syncSelection([]);
      commit(next);
      setAutoFit(true);
    });

  const resize = (width: number, height: number, platformId?: string) =>
    run(async () => {
      const value = currentRef.current.document;
      const next =
        value.templateId &&
        DESIGN_TEMPLATES.some((template) => template.id === value.templateId)
          ? await designAt(value.templateId, width, height, platformId)
          : { ...resizePosterDocument(value, width, height), platformId };
      syncSelection([]);
      commit(next);
      setExportScale((scale) =>
        Math.min(scale, Math.floor(8192 / Math.max(width, height))),
      );
      setAutoFit(true);
    });

  const changePlatform = (id: string) => {
    const targetPlatform = PLATFORMS.find((entry) => entry.id === id);
    if (targetPlatform) {
      void resize(targetPlatform.width, targetPlatform.height, id);
    }
  };

  const upload = (file: File, replaceId: string | null = null) =>
    run(async () => {
      if (
        file.size > 10 * 1024 * 1024 ||
        !["image/png", "image/jpeg", "image/webp"].includes(file.type)
      ) {
        throw new Error(t("poster.imageLimit"));
      }
      if (!navigator.onLine) throw new Error(t("poster.offline"));
      if (!replaceId && currentRef.current.document.elements.length >= 500) {
        throw new Error(t("poster.invalid"));
      }
      const bitmap = await createImageBitmap(file);
      const width = bitmap.width;
      const height = bitmap.height;
      bitmap.close();
      if (width * height > 36_000_000) throw new Error(t("poster.imageLimit"));
      if (isLocalMemoId(currentMemoRef.current.id)) {
        const resolvedId = await waitForMappedMemoId();
        if (isLocalMemoId(resolvedId)) throw new Error(t("poster.offline"));
      }
      const compressed = await compressImageForUpload(file);
      const { resource } = await repository.uploadMemoResource(
        currentMemoRef.current.id,
        compressed.file,
      );
      const value = currentRef.current.document;
      const factor = Math.min(
        (value.width * 0.7) / width,
        (value.height * 0.5) / height,
        1,
      );
      if (replaceId) {
        const target = posterImageReplacementTarget(
          value,
          replaceId,
          undefined,
          posterImageSlot(value),
        );
        if (!target) {
          await repository.deleteResource(resource.id).catch(() => undefined);
          throw new Error(t("poster.invalid"));
        }
        const replacement = replacePosterImage(target, resource.id, width, height);
        commit({
          ...value,
          previewResourceId: undefined,
          elements: value.elements.map((element) =>
            element.id === replaceId ? replacement : element,
          ),
        });
        syncSelection([replaceId]);
        return;
      }
      add({
        id: createClientUuid(),
        name: file.name.slice(0, 120),
        type: "image",
        resourceId: resource.id,
        x: (value.width - width * factor) / 2,
        y: (value.height - height * factor) / 2,
        width: width * factor,
        height: height * factor,
        rotation: 0,
        opacity: 1,
        locked: false,
      });
    });

  const imageFit = (cover: boolean) =>
    run(async () => {
      if (active?.type !== "image") return;
      const bitmap = await createImageBitmap(
        await readResource(active.resourceId),
      );
      const ratio = bitmap.width / bitmap.height;
      bitmap.close();
      const value = currentRef.current.document;
      if (cover) {
        const frame = value.width / value.height;
        const width = frame < ratio ? frame / ratio : 1;
        const height = frame > ratio ? ratio / frame : 1;
        commit({
          ...value,
          elements: [
            {
              ...active,
              x: 0,
              y: 0,
              width: value.width,
              height: value.height,
              rotation: 0,
              crop: { x: (1 - width) / 2, y: (1 - height) / 2, width, height },
            },
            ...value.elements.filter((element) => element.id !== active.id),
          ],
        });
      } else {
        const width = Math.min(value.width * 0.8, value.height * 0.8 * ratio);
        const height = width / ratio;
        updateElement({
          x: (value.width - width) / 2,
          y: (value.height - height) / 2,
          width,
          height,
          crop: undefined,
          rotation: 0,
        });
      }
    });

  const copyImage = () =>
    run(async () => {
      const blob = await renderPosterBlob(
        currentRef.current.document,
        readResource,
      );
      if (!(await copyImageBlobToClipboard(blob))) {
        throw new Error(t("poster.design.copyFailed"));
      }
      setToast(t("poster.design.copied"));
    });

  return {
    exportImage,
    insertInSource,
    applyTemplate,
    resize,
    changePlatform,
    upload,
    imageFit,
    copyImage,
  };
}
