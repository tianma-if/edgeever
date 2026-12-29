import { describe, expect, test } from "bun:test";
import { emitRepositoryMutationEvent } from "./plugins/plugin-host-helpers.ts";
import { subscribeRepositoryMutations, withRepositoryMutationEvents } from "./repository-events.ts";

const memo = {
  id: "note-1",
  notebookId: "notebook-1",
  title: "Note",
  excerpt: "Excerpt",
  tags: [],
  isPinned: false,
  isArchived: false,
  isDeleted: false,
  revision: 1,
  createdAt: "2026-09-01T00:00:00.000Z",
  updatedAt: "2026-09-01T00:00:00.000Z",
  deletedAt: null,
  contentJson: { type: "doc", content: [] },
  contentMarkdown: "Note",
  contentText: "Note",
  contentHash: "hash",
  sourceMemoIds: [],
  mergeSourceCount: 0,
  mergedIntoMemoId: null,
};

describe("repository mutation events", () => {
  test("publishes successful host mutations once within the matching workspace", async () => {
    const base = {
      createMemo: async () => ({ memo }),
      useTemplate: async () => ({ memo }),
      updateMemo: async () => ({ memo: { ...memo, revision: 2 }, queued: true }),
      deleteMemo: async () => ({ ok: true }),
      renameTag: async () => ({ ok: true, updated: 1 }),
      deleteTag: async () => ({ ok: true, updated: 1 }),
      sync: async () => ({ bootstrapped: false, changed: 3 }),
    };
    const repository = withRepositoryMutationEvents(base, "workspace-a");
    const received = [];
    const otherWorkspace = [];
    const dispose = subscribeRepositoryMutations("workspace-a", (event) => received.push(event));
    const disposeOther = subscribeRepositoryMutations("workspace-b", (event) => otherWorkspace.push(event));

    await repository.createMemo({ notebookId: "notebook-1" });
    await repository.useTemplate("template-1", "notebook-1");
    await repository.updateMemo(memo, {});
    await repository.deleteMemo(memo.id);
    await repository.renameTag("old", "new");
    await repository.deleteTag("new");
    await repository.sync();

    expect(received.map((event) => event.type)).toEqual([
      "note.created",
      "note.created",
      "note.updated",
      "note.deleted",
      "tag.changed",
      "tag.changed",
      "workspace.synced",
    ]);
    expect(received[0]).toEqual({ type: "note.created", note: memo });
    expect(received[0].origin).toBeUndefined();
    expect(received[1]).toEqual({
      type: "note.created",
      note: memo,
      origin: { kind: "template", templateId: "template-1" },
    });
    expect(received.at(-1)).toEqual({ type: "workspace.synced", bootstrapped: false, changed: 3 });
    expect(otherWorkspace).toEqual([]);
    dispose();
    disposeOther();
  });

  test("marks note updates that keep the same tags", async () => {
    const tagged = { ...memo, tags: ["work", "home"] };
    const repository = withRepositoryMutationEvents({
      updateMemo: async (_memo, input) => ({ memo: { ...tagged, tags: input.tags }, queued: true }),
    }, "workspace-tags");
    const unchanged = [];
    const dispose = subscribeRepositoryMutations("workspace-tags", (event) => unchanged.push(event.tagsUnchanged));

    await repository.updateMemo(tagged, { tags: ["home", "work"] });
    await repository.updateMemo(tagged, { tags: ["work"] });
    await repository.updateMemo(tagged, { tags: ["work", "new"] });

    await repository.updateMemo({ ...tagged, tags: ["work", "work"] }, { tags: ["work", "new"] });

    expect(unchanged).toEqual([true, false, false, false]);
    dispose();
  });

  test("announces an adopted cloud note to the app but not to plugins", async () => {
    const repository = withRepositoryMutationEvents({ adoptCloudMemo: async () => ({ memo }) }, "workspace-adopt");
    const received = [];
    const forwarded = [];
    const dispose = subscribeRepositoryMutations("workspace-adopt", (event) => {
      received.push(event);
      emitRepositoryMutationEvent(event, (type) => forwarded.push(type));
    });

    await repository.adoptCloudMemo(memo.id);

    expect(received).toEqual([{ type: "note.adopted", note: memo }]);
    expect(forwarded).toEqual([]);
    dispose();
  });

  test("does not publish failed mutations", async () => {
    const repository = withRepositoryMutationEvents({
      createMemo: async () => { throw new Error("failed"); },
    }, "workspace-failed");
    const received = [];
    const dispose = subscribeRepositoryMutations("workspace-failed", (event) => received.push(event));

    await expect(repository.createMemo({ notebookId: "notebook-1" })).rejects.toThrow("failed");
    expect(received).toEqual([]);
    dispose();
  });
});
