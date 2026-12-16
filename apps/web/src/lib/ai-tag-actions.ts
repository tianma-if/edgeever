import type { TagSummary } from "@edgeever/shared";
import { api, ApiRequestError } from "./api";
import { formatAiTagLocalAgentError, suggestTagsWithLocalAgent } from "./ai-tag-local-agent";
import { readAiSidebarAdapter, readAiSidebarSource } from "./desktop-acp";

export const suggestTagsForNote = async (input: {
  title: string;
  contentMarkdown: string;
  currentTags: string[];
  locale?: string;
  loadTags: () => Promise<{ tags: TagSummary[] }>;
  signal?: AbortSignal;
}): Promise<{ suggestions: Array<{ name: string; existing: boolean }> }> => {
  if (readAiSidebarSource() === "local") {
    const adapter = readAiSidebarAdapter();
    if (!adapter) throw new Error("not_installed");
    let tags: TagSummary[] = [];
    try {
      tags = (await input.loadTags()).tags;
    } catch {
      // Local tag suggestions still work without existing-tag hints.
    }
    return suggestTagsWithLocalAgent(
      {
        title: input.title,
        contentMarkdown: input.contentMarkdown,
        currentTags: input.currentTags,
        locale: input.locale,
        tags,
      },
      { signal: input.signal, readAdapter: () => adapter },
    );
  }
  return api.suggestAiTags(
    {
      title: input.title,
      contentMarkdown: input.contentMarkdown,
      currentTags: input.currentTags,
      locale: input.locale,
    },
    input.signal,
  );
};

export const formatAiTagSuggestionError = (error: unknown, translate: (key: string) => string) => {
  if (readAiSidebarSource() === "local") {
    const code = error instanceof Error ? error.message : String(error ?? "");
    return formatAiTagLocalAgentError(code, readAiSidebarAdapter()?.id ?? null, translate);
  }
  if (error instanceof ApiRequestError && error.code === "ai_not_configured") {
    return translate("editor.tagPicker.aiConfigure");
  }
  return error instanceof Error && error.message ? error.message : translate("editor.tagPicker.aiFailed");
};
