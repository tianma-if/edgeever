import type { MutableRefObject } from "react";
import {
  docToMarkdown,
  getResourceIdFromUrl,
  markdownToDoc,
  resourceLinkToMarkdown,
  resourceNodeToMarkdown,
  type TiptapDoc,
} from "@edgeever/shared/mobile-native";
import type { LocalTiptapEditorRef } from "../components/local-tiptap/types";
import { safeDomCall } from "./safe-dom-call";

type EditorRef = MutableRefObject<LocalTiptapEditorRef | null>;
type FlushResolverRef = MutableRefObject<(() => void) | null>;

export const flushMobileEditor = async (
  editorRef: EditorRef,
  resolverRef: FlushResolverRef,
  timeoutMs = 1000,
) => {
  if (!editorRef.current) return;

  await new Promise<void>((resolve) => {
    let settled = false;
    let timeout: ReturnType<typeof setTimeout> | null = null;
    const finish = () => {
      if (settled) return;
      settled = true;
      if (timeout !== null) clearTimeout(timeout);
      resolverRef.current = null;
      resolve();
    };

    resolverRef.current = finish;
    safeDomCall(() => editorRef.current?.flush());
    timeout = setTimeout(finish, timeoutMs);
  });
};

export type UploadedEditorResource = {
  id?: string | null;
  kind: string;
  url: string;
  filename?: string | null;
  mimeType?: string | null;
  byteSize?: number | null;
};

export const applyMobileEditorUpload = (
  editorRef: EditorRef,
  resource: UploadedEditorResource,
  uploadId: string | null,
  fallbackFilename: string,
) => {
  const filename = resource.filename || fallbackFilename;
  if (resource.kind === "image") {
    safeDomCall(() => editorRef.current?.completeImageUpload(uploadId ?? "", resource.url, filename));
    return;
  }
  safeDomCall(() => editorRef.current?.appendAttachment(
    resource.url,
    filename,
    resource.mimeType || "",
    resource.byteSize || 0,
  ));
};

export const editorContentContainsResource = (
  contentJson: TiptapDoc,
  contentMarkdown: string,
  resource: Pick<UploadedEditorResource, "id" | "url">,
): boolean => {
  const serializedJson = JSON.stringify(contentJson);
  if (resource.url && (serializedJson.includes(resource.url) || contentMarkdown.includes(resource.url))) {
    return true;
  }
  const resourceId = resource.id?.trim() || getResourceIdFromUrl(resource.url);
  if (resourceId && (serializedJson.includes(resourceId) || contentMarkdown.includes(resourceId))) {
    return true;
  }
  return false;
};

/**
 * Guarantee that every uploaded server resource is represented in the note
 * payload even if the DOM WebView was backgrounded or timed out on flush.
 */
export const ensureUploadedResourcesInEditorContent = ({
  attachmentPrefix = "附件：",
  contentJson,
  contentMarkdown,
  resources,
}: {
  attachmentPrefix?: string;
  contentJson: TiptapDoc;
  contentMarkdown: string;
  resources: Array<{
    fallbackFilename: string;
    resource: UploadedEditorResource;
  }>;
}): {
  changed: boolean;
  contentJson: TiptapDoc;
  contentMarkdown: string;
} => {
  const missingBlocks: string[] = [];
  for (const { fallbackFilename, resource } of resources) {
    if (!resource.url || editorContentContainsResource(contentJson, contentMarkdown, resource)) {
      continue;
    }
    const filename = (resource.filename || fallbackFilename || (resource.kind === "image" ? "图片" : "附件")).trim();
    if (resource.kind === "image") {
      missingBlocks.push(resourceNodeToMarkdown({ type: "image", url: resource.url, alt: filename }));
    } else {
      missingBlocks.push(resourceLinkToMarkdown(`${attachmentPrefix}${filename}`, resource.url));
    }
  }

  if (missingBlocks.length === 0) {
    if (!contentMarkdown.trim()) {
      const recovered = docToMarkdown(contentJson);
      if (recovered.trim()) {
        return {
          changed: true,
          contentJson,
          contentMarkdown: recovered,
        };
      }
    }
    return {
      changed: false,
      contentJson,
      contentMarkdown,
    };
  }

  const baseMarkdown = contentMarkdown.trim() || docToMarkdown(contentJson).trim();
  const nextMarkdown = [baseMarkdown, ...missingBlocks].filter(Boolean).join("\n\n");
  return {
    changed: true,
    contentJson: markdownToDoc(nextMarkdown),
    contentMarkdown: nextMarkdown,
  };
};

export const cancelMobileEditorUpload = (editorRef: EditorRef, uploadId: string | null) => {
  if (!uploadId) return;
  safeDomCall(() => editorRef.current?.cancelImageUpload(uploadId));
};

export type MobileEditorAssetForUpload = {
  uri: string;
  name?: string | null;
  mimeType?: string | null;
  width?: number | null;
  height?: number | null;
  fileSize?: number | null;
};

export const uploadAndPersistMobileEditorAssets = async <TAsset extends MobileEditorAssetForUpload>({
  assets,
  attachmentPrefix,
  contentJsonRef,
  contentMarkdownRef,
  contentSnapshotRef,
  createImagePreviewDataUrl,
  createUploadId,
  editorRef,
  flushEditor,
  markDirty,
  prepareAsset,
  save,
  setError,
  setUploading,
  uploadResource,
  uploadingRef,
}: {
  assets: TAsset[];
  attachmentPrefix: string;
  contentJsonRef: MutableRefObject<TiptapDoc>;
  contentMarkdownRef: MutableRefObject<string>;
  contentSnapshotRef: MutableRefObject<string>;
  createImagePreviewDataUrl: (asset: TAsset) => Promise<string>;
  createUploadId: () => string;
  editorRef: EditorRef;
  flushEditor: () => Promise<void>;
  markDirty: () => void;
  prepareAsset: (asset: TAsset) => Promise<{ uri: string; name: string; type: string }>;
  save: () => Promise<unknown>;
  setError: (message: string | null) => void;
  setUploading: (uploading: boolean) => void;
  uploadResource: (asset: { uri: string; name: string; type: string }) => Promise<{ resource: UploadedEditorResource }>;
  uploadingRef: MutableRefObject<boolean>;
}) => {
  if (!assets.length || uploadingRef.current) {
    return;
  }

  let uploadId: string | null = null;
  const sources: string[] = [];
  const uploadedEntries: Array<{ fallbackFilename: string; resource: UploadedEditorResource }> = [];
  uploadingRef.current = true;
  setUploading(true);
  setError(null);
  try {
    for (const asset of assets) {
      const isImage = asset.mimeType?.startsWith("image/") ?? false;
      uploadId = isImage ? createUploadId() : null;
      if (isImage && uploadId) {
        const previewDataUrl = await createImagePreviewDataUrl(asset).catch(() => "");
        safeDomCall(() => editorRef.current?.beginImageUpload(uploadId, previewDataUrl));
      }
      const uploadAsset = await prepareAsset(asset);
      const { resource } = await uploadResource(uploadAsset);
      const fallbackFilename = uploadAsset.name || (resource.kind === "image" ? "图片" : "附件");
      applyMobileEditorUpload(editorRef, resource, uploadId, fallbackFilename);
      uploadedEntries.push({ fallbackFilename, resource });
      if (resource.kind === "image") sources.push(resource.url);
      uploadId = null;
    }
  } catch (uploadError) {
    cancelMobileEditorUpload(editorRef, uploadId);
    setError(uploadError instanceof Error ? uploadError.message : "附件上传失败");
  } finally {
    if (sources.length > 0) {
      safeDomCall(() => editorRef.current?.finishImageBatch(sources));
    }
    if (uploadedEntries.length > 0) {
      await flushEditor();
      const ensured = ensureUploadedResourcesInEditorContent({
        attachmentPrefix,
        contentJson: contentJsonRef.current,
        contentMarkdown: contentMarkdownRef.current,
        resources: uploadedEntries,
      });
      if (ensured.changed) {
        contentJsonRef.current = ensured.contentJson;
        contentMarkdownRef.current = ensured.contentMarkdown;
        contentSnapshotRef.current = JSON.stringify(ensured.contentJson);
        safeDomCall(() => editorRef.current?.setContent(contentSnapshotRef.current));
      }
      markDirty();
    }
    uploadingRef.current = false;
    setUploading(false);
    if (uploadedEntries.length > 0) {
      await save();
    }
  }
};
