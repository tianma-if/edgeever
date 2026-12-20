import { describe, expect, test } from "bun:test";
import { stableImportId, tolariaResumeIdentity } from "./resume.ts";

const file = (path) => ({ path, file: new File([""], path.split("/").at(-1)) });

describe("Tolaria import resume identity", () => {
  test("the same selected files produce the same UUID", async () => {
    const first = await stableImportId(tolariaResumeIdentity([file("note.md")], "vault"));
    const second = await stableImportId(tolariaResumeIdentity([file("note.md")], "vault"));
    expect(first).toBe(second);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  test("different file sets under the same folder name do not share the resume source", async () => {
    const first = await stableImportId(tolariaResumeIdentity([file("note.md")], "vault"));
    const second = await stableImportId(tolariaResumeIdentity([file("other.md")], "vault"));
    expect(first).not.toBe(second);
  });

  test("different vaults and archive names do not share the resume source", async () => {
    const vault = await stableImportId(tolariaResumeIdentity([file("note.md")], "vault"));
    const other = await stableImportId(tolariaResumeIdentity([file("note.md")], "second-vault"));
    const archive = await stableImportId(tolariaResumeIdentity([file("vault.zip")]));
    expect(new Set([vault, other, archive]).size).toBe(3);
  });
});
