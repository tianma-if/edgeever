import { describe, expect, test } from "bun:test";
import {
  EditableTextError,
  MAX_EDITABLE_TEXT_BYTES,
  decodeEditableText,
  isEditableTextResource,
  resolveEditableTextLanguage,
  sha256Hex,
} from "./editable-text-resource.ts";

describe("editable text resource", () => {
  test("recognizes text MIME types and code-like filenames", () => {
    expect(isEditableTextResource("text/plain", "notes.bin")).toBe(true);
    expect(isEditableTextResource("application/json", "data.bin")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", "README")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", ".env.local")).toBe(true);
    expect(isEditableTextResource("application/octet-stream", "main.tsx")).toBe(true);
    expect(isEditableTextResource("image/svg+xml", "diagram.svg")).toBe(true);
  });

  test("keeps binary files out of the text editor", () => {
    expect(isEditableTextResource("image/png", "photo.png")).toBe(false);
    expect(isEditableTextResource("application/pdf", "report.pdf")).toBe(false);
    expect(isEditableTextResource("application/octet-stream", ".DS_Store")).toBe(false);
    expect(isEditableTextResource("application/octet-stream", "archive.zip")).toBe(false);
  });

  test("resolves editor language without loading a syntax extension", () => {
    expect(resolveEditableTextLanguage("README.md", "text/plain")).toBe("markdown");
    expect(resolveEditableTextLanguage("config", "application/json")).toBe("json");
    expect(resolveEditableTextLanguage("script", "text/x-shellscript")).toBe("text");
  });

  test("decodes UTF-8 bytes and rejects binary or non-UTF-8 content", () => {
    expect(decodeEditableText(new TextEncoder().encode("你好\nworld"), "notes.txt", "text/plain")).toEqual({
      text: "你好\nworld",
      byteSize: 12,
      language: "text",
    });
    expect(() => decodeEditableText(Uint8Array.of(0x61, 0, 0x62), "bad.txt")).toThrow(EditableTextError);
    expect(() => decodeEditableText(Uint8Array.of(0xff, 0xfe), "bad.txt")).toThrow(EditableTextError);
  });

  test("enforces the size limit while decoding", () => {
    expect(MAX_EDITABLE_TEXT_BYTES).toBe(20 * 1024 * 1024);
    expect(() => decodeEditableText(new Uint8Array(MAX_EDITABLE_TEXT_BYTES + 1), "large.txt")).toThrow(
      EditableTextError,
    );
  });

  test("hashes replacement bytes with the same SHA-256 used by resource writeback", async () => {
    expect(await sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });
});
