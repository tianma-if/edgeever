import { describe, expect, test } from "bun:test";
import { ApiRequestError } from "@edgeever/client";
import {
  MAX_COMPANION_INLINE_FILE_BYTES,
  createWebCompanionAttachmentTools,
} from "./companion-local-tools.ts";

const makeResource = (overrides = {}) => ({
  id: "res_1",
  memoId: "memo_1",
  kind: "attachment",
  mimeType: "application/pdf",
  filename: "brief.pdf",
  byteSize: 16,
  createdAt: "2026-12-21T00:00:00.000Z",
  ...overrides,
});

describe("web companion local attachment tools", () => {
  test("passes <= 4 MiB PDFs inline as mode=file for Anthropic and Google", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.7 test");
    const tools = createWebCompanionAttachmentTools({
      getResourceResponse: async () => new Response(pdfBytes, {
        status: 200,
        headers: { "content-length": String(pdfBytes.byteLength) },
      }),
    });

    const result = await tools.readResource({
      resource: makeResource({ byteSize: pdfBytes.byteLength }),
      provider: "anthropic",
    });

    expect(result).toMatchObject({
      available: true,
      mode: "file",
      file: {
        mediaType: "application/pdf",
        filename: "brief.pdf",
        data: Buffer.from(pdfBytes).toString("base64"),
      },
    });
  });

  test("rejects > 4 MiB inline PDFs on Anthropic/Google without downloading full payload", async () => {
    let fetched = false;
    const tools = createWebCompanionAttachmentTools({
      getResourceResponse: async () => {
        fetched = true;
        return new Response();
      },
    });

    const result = await tools.readResource({
      resource: makeResource({ byteSize: MAX_COMPANION_INLINE_FILE_BYTES + 10 }),
      provider: "google",
    });

    expect(fetched).toBe(false);
    expect(result).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "file_too_large",
    });
  });

  test("extracts PDF text locally for openai-compatible and flags scanned PDFs", async () => {
    const pdfBytes = new TextEncoder().encode("%PDF-1.7");
    const textTools = createWebCompanionAttachmentTools({
      getResourceResponse: async () => new Response(pdfBytes, { status: 200 }),
      extractPdfText: async () => ({ text: "[Page 1]\nQuarterly report", totalPages: 1, pagesRead: 1, truncated: false }),
    });

    const extracted = await textTools.readResource({
      resource: makeResource({ byteSize: pdfBytes.byteLength }),
      provider: "openai-compatible",
    });
    expect(extracted).toMatchObject({
      available: true,
      mode: "text",
      mimeType: "application/pdf",
      text: "[Page 1]\nQuarterly report",
      totalPages: 1,
      pagesRead: 1,
      truncated: false,
    });

    const scannedTools = createWebCompanionAttachmentTools({
      getResourceResponse: async () => new Response(pdfBytes, { status: 200 }),
      extractPdfText: async () => ({ text: "", totalPages: 3, pagesRead: 3, truncated: false }),
    });
    const scanned = await scannedTools.readResource({
      resource: makeResource({ byteSize: pdfBytes.byteLength }),
      provider: "openai-compatible",
    });
    expect(scanned).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "pdf_no_extractable_text",
      totalPages: 3,
    });
  });

  test("passes <= 4 MiB audio inline for Google and guides other providers to transcribe_resource", async () => {
    const audioBytes = new Uint8Array([0x49, 0x44, 0x33, 0x01]);
    const tools = createWebCompanionAttachmentTools({
      getResourceResponse: async () => new Response(audioBytes, { status: 200 }),
    });
    const audioResource = makeResource({
      id: "res_aud",
      filename: "voice.mp3",
      mimeType: "audio/mpeg",
      byteSize: audioBytes.byteLength,
    });

    const googleResult = await tools.readResource({ resource: audioResource, provider: "google" });
    expect(googleResult).toMatchObject({
      available: true,
      mode: "file",
      file: { mediaType: "audio/mpeg", filename: "voice.mp3" },
    });

    const openaiResult = await tools.readResource({ resource: audioResource, provider: "openai-compatible" });
    expect(openaiResult).toMatchObject({
      available: false,
      mode: "unavailable",
      reason: "unsupported_media_type",
    });
    expect(openaiResult?.message).toContain("transcribe_resource");
  });

  test("transcribeResource returns transcript locally and maps unconfigured speech model cleanly", async () => {
    const okTools = createWebCompanionAttachmentTools({
      getResourceResponse: async () => new Response(),
      transcribeResource: async () => ({ text: "  Action items: ship stage 3.  ", resourceId: "res_aud", filename: "voice.mp3" }),
    });
    const ok = await okTools.transcribeResource({
      resource: makeResource({ id: "res_aud", filename: "voice.mp3", mimeType: "audio/mpeg" }),
    });
    expect(ok).toEqual({
      available: true,
      resource: expect.objectContaining({ id: "res_aud" }),
      filename: "voice.mp3",
      transcript: "Action items: ship stage 3.",
      truncated: false,
    });

    const unconfiguredTools = createWebCompanionAttachmentTools({
      getResourceResponse: async () => new Response(),
      transcribeResource: async () => {
        throw new ApiRequestError("Choose a default speech model first.", 409, "ai_transcription_not_configured");
      },
    });
    const unconfigured = await unconfiguredTools.transcribeResource({
      resource: makeResource({ id: "res_aud", filename: "voice.mp3", mimeType: "audio/mpeg" }),
    });
    expect(unconfigured).toMatchObject({
      available: false,
      reason: "speech_model_not_configured",
    });
  });
});
