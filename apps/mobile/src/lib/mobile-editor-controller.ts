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
