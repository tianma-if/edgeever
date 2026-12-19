import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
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
  useEffect(() => {
    if (!editorReady || clipImagesHandledRef.current || initialRehostUrls.length === 0) {
      return;
    }
    clipImagesHandledRef.current = true;
    if (!client) {
      setImportingSharedImages(false);
      return;
    }
    let mounted = true;
    void (async () => {
      try {
        const memo = await materializeMemoForImage();
        if (!mounted) return;
        setImageOperation("uploading");
        const result = await rehostWeChatClipImages({
          urls: initialRehostUrls,
          memoId: memo.id,
          imageCompressionEnabled,
          deps: {
            uploadResource: (id, asset) => uploadMobileResource(client, id, asset),
          },
        });
        if (!mounted) return;
        if (result.replacements.size > 0) {
          await flushEditor();
          if (!mounted) return;
          const replacedDoc = replaceClipImageUrlsInDoc(contentJsonRef.current, result.replacements);
          if (replacedDoc.changed) {
            contentJsonRef.current = replacedDoc.contentJson;
            const nextMarkdown = docToMarkdown(replacedDoc.contentJson);
            contentMarkdownRef.current = nextMarkdown;
            contentSnapshotRef.current = JSON.stringify(replacedDoc.contentJson);
            setContentMarkdown(nextMarkdown);
            pushBodyToEditor(replacedDoc.contentJson);
          } else {
            const nextMarkdown = replaceClipImageUrlsInMarkdown(contentMarkdownRef.current, result.replacements);
            if (nextMarkdown !== contentMarkdownRef.current) {
              const nextDoc = markdownToDoc(nextMarkdown);
              contentJsonRef.current = nextDoc;
              contentMarkdownRef.current = nextMarkdown;
              contentSnapshotRef.current = JSON.stringify(nextDoc);
              setContentMarkdown(nextMarkdown);
              pushBodyToEditor(nextDoc);
            }
          }
          dirtyRef.current = true;
          draftVersionRef.current += 1;
          setDirty(true);
          await saveMaterializedMemo();
        }
        if (result.failedUrls.length > 0 && mounted) {
          Alert.alert(
            result.replacements.size === 0 ? translate("图片转存失败") : translate("部分图片转存失败"),
            result.replacements.size === 0
              ? translate("微信图片未能转存为笔记附件，已保留原图片链接，不影响保存当前剪藏。")
              : formatMobileCopy(
                translate("有 {count} 张微信图片未能转存为笔记附件，已保留原图片链接，其余图片已保存。"),
                { count: result.failedUrls.length },
              ),
          );
        }
      } catch {
        if (mounted) {
          Alert.alert(
            translate("图片转存失败"),
            translate("微信图片未能转存为笔记附件，已保留原图片链接，不影响保存当前剪藏。"),
          );
        }
      } finally {
        if (mounted) {
          setImageOperation("idle");
          setImportingSharedImages(false);
        }
      }
    })();
    return () => {
      mounted = false;
    };
  }, [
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
  ]);
}
