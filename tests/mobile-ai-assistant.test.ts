import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { enUS } from "../packages/shared/src/i18n/en-US";

const readSource = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

const androidAssistantSource = readSource("../apps/mobile/src/components/MobileAiAssistantModal.tsx");
const androidEditorSource = [
  readSource("../apps/mobile/src/components/LocalTiptapEditor.tsx"),
  readSource("../apps/mobile/src/components/local-tiptap/use-local-tiptap-ai.ts"),
  readSource("../apps/mobile/src/components/local-tiptap/selection-ai-panel.tsx"),
].join("\n");
const androidDetailSource = [
  readSource("../apps/mobile/src/screens/WorkspaceMemoDetail.tsx"),
  readSource("../apps/mobile/src/screens/workspace/MemoDetailChrome.tsx"),
  readSource("../apps/mobile/src/screens/workspace/MemoDetailHeader.tsx"),
].join("\n");
const androidWorkspaceSource = [
  readSource("../apps/mobile/src/screens/WorkspaceScreen.tsx"),
  readSource("../apps/mobile/src/screens/workspace/useWorkspaceNavigation.ts"),
  readSource("../apps/mobile/src/screens/workspace/useWorkspaceMutations.ts"),
  readSource("../apps/mobile/src/screens/workspace/WorkspaceChromeModals.tsx"),
  readSource("../apps/mobile/src/screens/WorkspaceEditors.tsx"),
  readSource("../apps/mobile/src/screens/workspace/RichEditorModal.tsx"),
  readSource("../apps/mobile/src/screens/workspace/editor-shared.tsx"),
  readSource("../apps/mobile/src/screens/WorkspacePickers.tsx"),
].join("\n");
const androidSessionSource = readSource("../apps/mobile/src/lib/session.tsx");
const iosAssistantSource = readSource("../apps/ios/EdgeEver/Features/Workspace/AiAssistantSheet.swift");
const iosDetailSource = [
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoDetailView.swift"),
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoDetailView+Actions.swift"),
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoDetailView+Banners.swift"),
].join("\n");
const iosEditorSource = [
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoEditView.swift"),
  readSource("../apps/ios/EdgeEver/Features/Workspace/MemoEditView+MediaAndAI.swift"),
].join("\n");
const iosApiSource = [
  readSource("../apps/ios/EdgeEver/Data/Network/APIClient.swift"),
  readSource("../apps/ios/EdgeEver/Data/Network/APIClient+AI.swift"),
].join("\n");

describe("native mobile AI note assistant", () => {
  test("exposes all five first-version actions on Android and iOS", () => {
    for (const action of [
      "summarize",
      "extract-key-points",
      "extract-todos",
      "rewrite-proofread",
      "translate",
    ]) {
      expect(Object.keys(enUS.aiAssistant.actions)).toContain(action);
    }
    expect(androidAssistantSource).toContain("getMobileCatalog(resolvedLocale).aiAssistant.actions");

    for (const action of [
      "case summarize",
      'case extractKeyPoints = "extract-key-points"',
      'case extractTodos = "extract-todos"',
      'case rewriteProofread = "rewrite-proofread"',
      "case translate",
    ]) {
      expect(readSource("../apps/ios/EdgeEver/Data/Models/Models.swift")).toContain(action);
    }
  });

  test("streams AI output from the shared workspace configuration on both clients", () => {
    expect(androidAssistantSource).toContain("resolveAiAssistantOpenAction");
    expect(androidAssistantSource).toContain("readMobileAiAssistantLastAction");
    expect(androidEditorSource).toContain("readStoredAiAssistantLastActionPreference");
    expect(androidEditorSource).toContain("resolveAiAssistantOpenAction");
    expect(iosAssistantSource).toContain("lastAiAssistantAction");
    expect(iosAssistantSource).toContain("applyStoredOrDefaultAction");
    expect(readSource("../apps/ios/EdgeEver/Data/Preferences/PreferencesStore.swift")).toContain("edgeever.aiAssistant.lastAction");

    expect(androidAssistantSource).toContain("client!.listAiPrompts(resolvedLocale)");
    expect(androidAssistantSource).toContain("client.streamAiGeneration(");
    expect(androidAssistantSource).toContain("promptId: selectedPrompt.id");
    expect(androidWorkspaceSource).toContain("aiPromptsJson={aiPromptsJson}");
    expect(androidEditorSource).toContain("...(promptId ? { promptId } : {})");
    expect(androidSessionSource).toContain("fetch: expoFetch as typeof fetch");
    expect(androidSessionSource).toContain("directAiGeneration: true");
    expect(iosAssistantSource).toContain("env.session.client.listAiPrompts(locale: locale)");
    expect(iosAssistantSource).toContain("client.streamAiGeneration(input)");
    expect(iosAssistantSource).toContain("promptId: selectedPrompt?.id");
    expect(iosApiSource).toContain('path: "/api/v1/ai/generate/prepare"');
    expect(iosApiSource).toContain("streamDirectProvider");
    expect(iosApiSource).not.toContain('makeURL(path: "/api/v1/ai/generate")');
    expect(iosApiSource).toContain("for try await line in bytes.lines");
  });

  test("keeps AI output as a draft until append or replace is confirmed", () => {
    expect(androidAssistantSource).toContain('apply("append")');
    expect(androidAssistantSource).toContain('apply("replace")');
    expect(androidWorkspaceSource).toContain("localUpdateMemoMutateAsync");
    expect(androidWorkspaceSource).toContain("contentJson: markdownToDoc(contentMarkdown)");

    expect(iosAssistantSource).toContain("apply(.append)");
    expect(iosAssistantSource).toContain("apply(.replace)");
    expect(iosDetailSource).toContain("createMemoEditSession(memoId: sourceMemo.id)");
    expect(iosDetailSource).toContain("expectedRevision: sourceMemo.revision");
    expect(iosDetailSource).toContain("expectedContentHash: sourceMemo.contentHash");
  });

  test("keeps the assistant reachable from each native note action menu", () => {
    expect(androidDetailSource).toContain("label={getMobileCatalog(resolvedLocale).aiAssistant.title}");
    expect(androidDetailSource).toContain("setAiAssistantOpen(true)");
    expect(androidDetailSource).toContain("<MobileAiAssistantModal");
    expect(iosDetailSource).toContain('env.preferences.t("AI 笔记助手", en: "AI note assistant"');
    expect(iosDetailSource).toContain("AiAssistantSheet(memo: memo)");
  });

  test("suggests tags from native drafts and merges them without duplicates", () => {
    expect(androidWorkspaceSource).toContain("client.suggestAiTags({");
    expect(androidWorkspaceSource).toContain("contentMarkdown,");
    expect(androidWorkspaceSource).toContain("currentTags: selectedTags");
    expect(androidWorkspaceSource).toContain("onChange(Array.from(new Set([...selectedTags, ...additions])).slice(0, 24))");

    expect(iosApiSource).toContain('path: "/api/v1/ai/tag-suggestions/prepare"');
    expect(iosEditorSource).toContain("env.session.client.suggestAiTags(input)");
    expect(iosEditorSource).toContain("contentMarkdown: contentMarkdown");
    expect(iosEditorSource).toContain("currentTags: currentTags");
    expect(iosEditorSource).toContain("tagsText = (currentTags + additions).joined(separator: \", \")");
  });

  test("only a cleanly finished draft can replace; text before a dropped stream stays append-only (#652)", () => {
    // Android assistant: the shared completion rule decides, and a thrown request marks the draft.
    expect(androidAssistantSource).toContain("setCompletion((current) => trackAiDraftEvent(current, event))");
    expect(androidAssistantSource).toContain("setCompletion(failAiDraftCompletion)");
    expect(androidAssistantSource).toContain("Boolean(incomplete)");
    // Android selection panel: a request starts as interrupted until a clean finish, and an error keeps it.
    expect(androidEditorSource).toContain('incomplete: "interrupted",');
    expect(androidEditorSource).toContain('error: payload.event.code === "ai_stream_interrupted" ? null : payload.event.message');
    expect(androidEditorSource).toContain("Boolean(panel.incomplete)");
    // iOS assistant: thrown requests fail the draft, and replace stays disabled for any incomplete reason.
    expect(iosAssistantSource).toContain("if generationID == requestID { completion.fail() }");
    expect(iosAssistantSource).toContain("disabled: incomplete != nil");
  });

  test("long runs replace the draft, show the part in progress and name parts that kept their source (#652 PR B)", () => {
    expect(androidAssistantSource).toContain('if (event.type === "text-reset") setOutput(event.text);');
    expect(androidAssistantSource).toContain('if (event.type === "progress") setProgress({ part: event.part, parts: event.parts });');
    expect(androidAssistantSource).toContain("mobile.ai.incompleteParts");
    expect(androidAssistantSource).toContain("formatAiPartList(completion.incompleteParts, resolvedLocale)");
    expect(androidEditorSource).toContain('if (payload.event.type === "text-reset") {');
    expect(androidEditorSource).toContain("incomplete: payload.event.truncated || incompleteParts.length ? \"truncated\" : null,");
    expect(androidEditorSource).toContain("ai.incompleteParts.replace(\"{{parts}}\", formatAiPartList(panel.incompleteParts, locale))");
    // iOS assistant: the same events, through the Swift runner.
    expect(iosAssistantSource).toContain('case "text-reset": output = event.text ?? ""');
    expect(iosAssistantSource).toContain("progress = AiRunProgress(part: part, parts: parts)");
    expect(iosAssistantSource).toContain("if reason == .truncated, !completion.incompleteParts.isEmpty {");
  });
});
