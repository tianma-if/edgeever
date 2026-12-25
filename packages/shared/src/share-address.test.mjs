import { describe, expect, test } from "bun:test";
import {
  isResolvableMemoShareSegment,
  isValidMemoSharePathSegment,
  publicNoteRawSharePath,
  publicNoteSharePath,
} from "./share-address.ts";

describe("public note share addresses", () => {
  test("builds canonical paths without a Node-only module dependency", () => {
    expect(publicNoteSharePath("my-note")).toBe("/share/note/my-note");
    expect(publicNoteSharePath("my-note", { markdown: true })).toBe("/share/note/my-note.md");
    expect(publicNoteRawSharePath("my-note")).toBe("/share/note/my-note/raw");
  });

  test("matches the shared slug rules for custom addresses", () => {
    expect(isValidMemoSharePathSegment("my-note")).toBe(true);
    expect(isValidMemoSharePathSegment("My-Note")).toBe(false);
    expect(isValidMemoSharePathSegment("my--note")).toBe(false);
    expect(isValidMemoSharePathSegment("notebook")).toBe(false);
  });

  test("keeps lowercase legacy segments readable while preserving canonical note paths", () => {
    expect(isResolvableMemoShareSegment("My-Note")).toBe(true);
    expect(isResolvableMemoShareSegment("notebook")).toBe(false);
  });
});
