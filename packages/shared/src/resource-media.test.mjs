import { expect, test } from "bun:test";
import { resolveResourceUploadMimeType } from "./resource-media.ts";

test("recognizes SVG picker fallbacks while respecting an explicit non-image MIME", () => {
  for (const type of [null, "", "application/octet-stream", "IMAGE/SVG+XML; charset=utf-8"]) {
    expect(resolveResourceUploadMimeType("diagram.SVG", type)).toBe("image/svg+xml");
  }
  expect(resolveResourceUploadMimeType("document.svg", "text/html")).toBe("text/html");
  expect(resolveResourceUploadMimeType("archive.bin", "")).toBe("application/octet-stream");
});

test("detects UTF-8 text when a picker reports a generic upload type", () => {
  const encoder = new TextEncoder();
  expect(resolveResourceUploadMimeType(
    "Dockerfile",
    "application/octet-stream",
    encoder.encode("FROM oven/bun:1\nWORKDIR /app\n"),
  )).toBe("text/plain");
  expect(resolveResourceUploadMimeType(
    "unknown-resource",
    "",
    encoder.encode("plain text without a conventional extension\n"),
  )).toBe("text/plain");
  expect(resolveResourceUploadMimeType(
    "payload.bin",
    "application/octet-stream",
    new Uint8Array([0x00, 0x01, 0x02, 0xff]),
  )).toBe("application/octet-stream");
  expect(resolveResourceUploadMimeType(
    "payload.bin",
    "application/zip",
    encoder.encode("do not override an explicit format"),
  )).toBe("application/zip");
});
