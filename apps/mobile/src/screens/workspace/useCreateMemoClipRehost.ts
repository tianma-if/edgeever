import { useEffect, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import type { useSession } from "../../lib/session";
import { docToMarkdown, markdownToDoc, type MemoDetail, type TiptapDoc } from "@edgeever/shared/mobile-native";
import { Alert } from "../../components/LocalizedText";
import { formatMobileCopy } from "../../lib/mobile-locale";
import { uploadMobileResource } from "../../lib/mobile-resource-upload";
import {
  rehostWeChatClipImages,
  replaceClipImageUrlsInDoc,
  replaceClipImageUrlsInMarkdown,
} from "../../lib/mobile-wechat-clip-images";

export function useCreateMemoClipRehost({
  client,
  clipImagesHandledRef,
  contentJsonRef,
  contentMarkdownRef,
  contentSnapshotRef,
  dirtyRef,
  draftVersionRef,
  editorReady,
  flushEditor,
  imageCompressionEnabled,
  initialRehostUrls,
  materializeMemoForImage,
  pushBodyToEditor,
  saveMaterializedMemo,
  setContentMarkdown,
  setDirty,
  setImageOperation,
  setImportingSharedImages,
  translate,
}: {
  client: ReturnType<typeof useSession>["client"];
  clipImagesHandledRef: MutableRefObject<boolean>;
  contentJsonRef: MutableRefObject<TiptapDoc>;
  contentMarkdownRef: MutableRefObject<string>;
  contentSnapshotRef: MutableRefObject<string>;
  dirtyRef: MutableRefObject<boolean>;
  draftVersionRef: MutableRefObject<number>;
  editorReady: boolean;
  flushEditor: () => Promise<void>;
  imageCompressionEnabled: boolean;
  initialRehostUrls: string[];
  materializeMemoForImage: () => Promise<MemoDetail>;
  pushBodyToEditor: (doc: TiptapDoc) => void;
  saveMaterializedMemo: (options?: { allowCreateLocal?: boolean; force?: boolean; localOnly?: boolean }) => Promise<MemoDetail | null>;
  setContentMarkdown: Dispatch<SetStateAction<string>>;
  setDirty: Dispatch<SetStateAction<boolean>>;
  setImageOperation: Dispatch<SetStateAction<"idle" | "creating" | "uploading">>;
  setImportingSharedImages: Dispatch<SetStateAction<boolean>>;
  translate: (text: string) => string;
}) {
  // Track the real component mount lifetime separately from effect dependency
  // reruns so query invalidations or parent rerenders during memo creation
  // never orphan an in-flight rehost and leave `imageOperation` stuck.
  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const latestRef = useRef({
    contentJsonRef,
    contentMarkdownRef,
    contentSnapshotRef,
    dirtyRef,
    draftVersionRef,
    flushEditor,
    imageCompressionEnabled,
    materializeMemoForImage,
    pushBodyToEditor,
    saveMaterializedMemo,
    setContentMarkdown,
    setDirty,
    setImageOperation,
    setImportingSharedImages,
    translate,
  });
  latestRef.current = {
    contentJsonRef,
    contentMarkdownRef,
    contentSnapshotRef,
    dirtyRef,
    draftVersionRef,
    flushEditor,
    imageCompressionEnabled,
    materializeMemoForImage,
    pushBodyToEditor,
    saveMaterializedMemo,
    setContentMarkdown,
    setDirty,
    setImageOperation,
    setImportingSharedImages,
    translate,
  };

  useEffect(() => {
    if (!editorReady || clipImagesHandledRef.current || initialRehostUrls.length === 0) {
      return;
    }
    clipImagesHandledRef.current = true;
    if (!client) {
      latestRef.current.setImportingSharedImages(false);
      return;
    }
    void (async () => {
      try {
        const memo = await latestRef.current.materializeMemoForImage();
        if (!isMountedRef.current) return;
        latestRef.current.setImageOperation("uploading");
        const result = await rehostWeChatClipImages({
          urls: initialRehostUrls,
          memoId: memo.id,
          imageCompressionEnabled: latestRef.current.imageCompressionEnabled,
          deps: {
            uploadResource: (id, asset) => uploadMobileResource(client, id, asset),
          },
        });
        if (!isMountedRef.current) return;
        if (result.replacements.size > 0) {
          await latestRef.current.flushEditor();
          if (!isMountedRef.current) return;
          const {
            contentJsonRef: currentJsonRef,
            contentMarkdownRef: currentMarkdownRef,
            contentSnapshotRef: currentSnapshotRef,
            dirtyRef: currentDirtyRef,
            draftVersionRef: currentDraftVersionRef,
            pushBodyToEditor: currentPushBodyToEditor,
            saveMaterializedMemo: currentSaveMaterializedMemo,
            setContentMarkdown: currentSetContentMarkdown,
            setDirty: currentSetDirty,
          } = latestRef.current;
          const replacedDoc = replaceClipImageUrlsInDoc(currentJsonRef.current, result.replacements);
          if (replacedDoc.changed) {
            currentJsonRef.current = replacedDoc.contentJson;
            const nextMarkdown = docToMarkdown(replacedDoc.contentJson);
            currentMarkdownRef.current = nextMarkdown;
            currentSnapshotRef.current = JSON.stringify(replacedDoc.contentJson);
            currentSetContentMarkdown(nextMarkdown);
            currentPushBodyToEditor(replacedDoc.contentJson);
          } else {
            const nextMarkdown = replaceClipImageUrlsInMarkdown(currentMarkdownRef.current, result.replacements);
            if (nextMarkdown !== currentMarkdownRef.current) {
              const nextDoc = markdownToDoc(nextMarkdown);
              currentJsonRef.current = nextDoc;
              currentMarkdownRef.current = nextMarkdown;
              currentSnapshotRef.current = JSON.stringify(nextDoc);
              currentSetContentMarkdown(nextMarkdown);
              currentPushBodyToEditor(nextDoc);
            }
          }
          currentDirtyRef.current = true;
          currentDraftVersionRef.current += 1;
          currentSetDirty(true);
          await currentSaveMaterializedMemo();
        }
        if (result.failedUrls.length > 0 && isMountedRef.current) {
          const { translate: t } = latestRef.current;
          Alert.alert(
            result.replacements.size === 0 ? t("图片转存失败") : t("部分图片转存失败"),
            result.replacements.size === 0
              ? t("微信图片未能转存为笔记附件，已保留原图片链接，不影响保存当前剪藏。")
              : formatMobileCopy(
                t("有 {count} 张微信图片未能转存为笔记附件，已保留原图片链接，其余图片已保存。"),
                { count: result.failedUrls.length },
              ),
          );
        }
      } catch {
        if (isMountedRef.current) {
          const { translate: t } = latestRef.current;
          Alert.alert(
            t("图片转存失败"),
            t("微信图片未能转存为笔记附件，已保留原图片链接，不影响保存当前剪藏。"),
          );
        }
      } finally {
        if (isMountedRef.current) {
          latestRef.current.setImageOperation("idle");
          latestRef.current.setImportingSharedImages(false);
        }
      }
    })();
  }, [client, clipImagesHandledRef, editorReady, initialRehostUrls]);
}
