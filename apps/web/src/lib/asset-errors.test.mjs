import { describe, expect, test } from "bun:test";
import { isKnownEmptyFolderDeleteError } from "./asset-errors.ts";

describe("asset error presentation", () => {
  test("suppresses the duplicate API message already shown by the folder delete description", () => {
    expect(isKnownEmptyFolderDeleteError({ code: "resource_folder_not_empty" })).toBe(true);
    expect(isKnownEmptyFolderDeleteError({ code: "resource_folder_not_found" })).toBe(false);
    expect(isKnownEmptyFolderDeleteError(new Error("network failed"))).toBe(false);
  });
});
