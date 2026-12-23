import { describe, expect, test } from "bun:test";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import { NativeAttachmentMetadata } from "./native-attachment-content";
import {
  collectNativeVideoAttachments,
  getNativeVideoResourceId,
  normalizeNativeVideoHref,
} from "./native-video-preview";

const createTestEditor = (content) =>
  new Editor({
    extensions: [StarterKit, NativeAttachmentMetadata],
    content,
  });

describe("native video preview helpers", () => {
  test("extracts resource IDs from blob and bare resource URLs", () => {
    expect(getNativeVideoResourceId("/api/v1/resources/res_vid_1/blob")).toBe("res_vid_1");
    expect(getNativeVideoResourceId("/api/v1/resources/res_vid_2")).toBe("res_vid_2");
    expect(getNativeVideoResourceId("https://notes.example.com/api/v1/resources/res_vid_3/blob?v=1")).toBe("res_vid_3");
    expect(getNativeVideoResourceId("https://example.com/demo.mp4")).toBeNull();
  });

  test("normalizes bare resource paths to blob routes", () => {
    expect(normalizeNativeVideoHref("/api/v1/resources/res_vid_2", "res_vid_2")).toBe(
      "/api/v1/resources/res_vid_2/blob",
    );
    expect(normalizeNativeVideoHref("/api/v1/resources/res_vid_1/blob", "res_vid_1")).toBe(
      "/api/v1/resources/res_vid_1/blob",
    );
  });

  test("collects video attachments while ignoring non-video files and merging split link segments", () => {
    const editor = createTestEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "附件：demo",
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: "/api/v1/resources/res_vid_1/blob",
                    class: "edgeever-attachment-link edgeever-attachment-kind-video",
                    attachmentFilename: "demo.mp4",
                    attachmentMimeType: "video/mp4",
                  },
                },
                { type: "bold" },
              ],
            },
            {
              type: "text",
              text: ".mp4",
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: "/api/v1/resources/res_vid_1/blob",
                    class: "edgeever-attachment-link edgeever-attachment-kind-video",
                    attachmentFilename: "demo.mp4",
                    attachmentMimeType: "video/mp4",
                  },
                },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "附件：brief.pdf",
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: "/api/v1/resources/res_pdf_1/blob",
                    class: "edgeever-attachment-link edgeever-attachment-kind-pdf",
                  },
                },
              ],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Attachment: second.mov",
              marks: [
                {
                  type: "link",
                  attrs: {
                    href: "/api/v1/resources/res_vid_2",
                  },
                },
              ],
            },
          ],
        },
      ],
    });

    try {
      const entries = collectNativeVideoAttachments(editor.state.doc);
      expect(entries).toHaveLength(2);
      expect(entries[0]).toMatchObject({
        occurrenceIndex: 0,
        target: {
          filename: "demo.mp4",
          href: "/api/v1/resources/res_vid_1/blob",
          kind: "attachment",
          mimeType: "video/mp4",
          resourceId: "res_vid_1",
        },
      });
      expect(entries[1]).toMatchObject({
        occurrenceIndex: 0,
        target: {
          filename: "second.mov",
          href: "/api/v1/resources/res_vid_2/blob",
          kind: "attachment",
          resourceId: "res_vid_2",
        },
      });
    } finally {
      editor.destroy();
    }
  });

  test("tracks separate occurrence indices when the same video appears twice", () => {
    const editor = createTestEditor({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "clip.mp4",
              marks: [{ type: "link", attrs: { href: "/api/v1/resources/res_same/blob" } }],
            },
          ],
        },
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "clip.mp4",
              marks: [{ type: "link", attrs: { href: "/api/v1/resources/res_same/blob" } }],
            },
          ],
        },
      ],
    });

    try {
      const entries = collectNativeVideoAttachments(editor.state.doc);
      expect(entries.map((entry) => entry.occurrenceIndex)).toEqual([0, 1]);
    } finally {
      editor.destroy();
    }
  });
});
