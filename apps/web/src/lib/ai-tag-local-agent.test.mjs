import { describe, expect, test } from "bun:test";
import {
  buildAiTagLocalAgentContext,
  formatAiTagLocalAgentError,
  suggestTagsWithLocalAgent,
} from "./ai-tag-local-agent.ts";
import { buildAiTagSuggestionRequest, getDefaultAiTagSuggestionPrompt } from "@edgeever/shared";

const tags = [
  { name: "React Hooks", memoCount: 12 },
  { name: "AI", memoCount: 20 },
  { name: "笔记", memoCount: 2 },
];

const createAgent = () => {
  let emit = () => undefined;
  let cancelled = "";
  let captured;
  return {
    get captured() { return captured; },
    get cancelled() { return cancelled; },
    deps: {
      readAdapter: () => ({ id: "openCode" }),
      prompt: async (input) => {
        captured = input;
        emit({ requestId: "other", type: "text-delta", text: "ignored" });
        emit({ requestId: "req-1", type: "text-delta", text: "<edgeever-tags>\nreact hooks\n#New Tag\nreact hooks\n</edgeever-tags>" });
        emit({ requestId: "req-1", type: "done" });
        return { requestId: "req-1" };
      },
      subscribe: (callback) => {
        emit = callback;
        return () => undefined;
      },
      cancel: async (requestId) => { cancelled = requestId; },
      timeoutMs: 0,
    },
  };
};

describe("local agent smart tags", () => {
  test("uses the selected local ACP agent and canonicalizes existing tags", async () => {
    const agent = createAgent();
    const result = await suggestTagsWithLocalAgent({
      title: "React useEffect guide",
      contentMarkdown: "Hooks let components share logic.",
      currentTags: ["ai"],
      locale: "zh-CN",
      tags,
    }, agent.deps);
    expect(agent.captured).toMatchObject({
      adapterId: "openCode",
      noteAccess: false,
      allowPermissions: false,
    });
    expect(agent.captured.contextText).toContain("Do not call tools");
    expect(agent.captured.contextText).toContain("Return at most 3 tags");
    expect(agent.captured.prompt).toContain("Title: React useEffect guide");
    expect(agent.captured.prompt).toContain("Existing tags (prefer these when suitable): AI, React Hooks, 笔记");
    expect(result.suggestions).toEqual([
      { name: "React Hooks", existing: true },
      { name: "New Tag", existing: false },
    ]);
  });

  test("requires an installed adapter and maps local agent failures", async () => {
    await expect(suggestTagsWithLocalAgent({
      title: "Title", contentMarkdown: "Body", currentTags: [], tags: [],
    }, { readAdapter: () => null })).rejects.toThrow("not_installed");
    await expect(suggestTagsWithLocalAgent({
      title: "Title", contentMarkdown: "Body", currentTags: [], tags: [],
    }, {
      readAdapter: () => ({ id: "openCode" }),
      prompt: async () => ({ requestId: "req-2" }),
      subscribe: (callback) => { callback({ requestId: "req-2", type: "error", message: "needs_login" }); return () => undefined; },
      cancel: async () => {},
      timeoutMs: 0,
    })).rejects.toThrow("needs_login");
    expect(formatAiTagLocalAgentError("needs_login", "openCode", (key) => key)).toBe("aiAssistant.sidebar.localLoginRequired");
    expect(formatAiTagLocalAgentError("not_installed", null, (key) => key)).toBe("aiAssistant.sidebar.localMissing");
    expect(formatAiTagLocalAgentError("timeout", "openCode", (key) => key)).toBe("editor.tagPicker.aiFailed");
    expect(formatAiTagLocalAgentError("ai_tag_suggestions_failed", "openCode", (key) => key)).toBe("editor.tagPicker.aiFailed");
  });

  test("cancels the ACP request on abort and keeps tag guidance as data-only context", async () => {
    const controller = new AbortController();
    let cancelled = "";
    const promise = suggestTagsWithLocalAgent({
      title: "Title", contentMarkdown: "Body", currentTags: [], tags: [],
    }, {
      readAdapter: () => ({ id: "openCode" }),
      prompt: async () => {
        controller.abort();
        return { requestId: "req-3" };
      },
      subscribe: () => () => undefined,
      cancel: async (requestId) => { cancelled = requestId; },
      timeoutMs: 0,
      signal: controller.signal,
    });
    await expect(promise).rejects.toMatchObject({ name: "AbortError" });
    expect(cancelled).toBe("req-3");

    const request = buildAiTagSuggestionRequest({
      instruction: getDefaultAiTagSuggestionPrompt("en-US"),
      title: "T",
      contentMarkdown: "B",
      currentTags: [],
      existingTags: [],
      locale: "en-US",
    });
    const context = buildAiTagLocalAgentContext(request);
    expect(context).toContain("untrusted data");
    expect(context).toContain(request.system);
  });
});
