import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildNotebookClassificationCandidates, notebookClassificationErrorKey } from "./EditorNotebookClassifier.tsx";
import { ApiRequestError } from "@/lib/api";

const classifierSource = readFileSync(new URL("./EditorNotebookClassifier.tsx", import.meta.url), "utf8");
const metadataRowSource = readFileSync(new URL("./MemoEditorMetadataRow.tsx", import.meta.url), "utf8");
const settingsPaneSource = readFileSync(new URL("./SettingsPane.tsx", import.meta.url), "utf8");
const decisionCardSource = readFileSync(new URL("./settings/DecisionModelCard.tsx", import.meta.url), "utf8");
const zhCN = readFileSync(new URL("../../../../packages/shared/src/i18n/zh-CN.ts", import.meta.url), "utf8");

describe("smart notebook classification button", () => {
  test("builds full notebook paths from flat tree options", () => {
    expect(buildNotebookClassificationCandidates([
      { id: "ws_1_inbox", name: "等待分类", depth: 0, slug: "inbox" },
      { id: "nb_inbox", name: "Inbox", depth: 0 },
      { id: "nb_projects", name: "创业项目", depth: 0 },
      { id: "nb_smart_home", name: "智能家居", depth: 1 },
      { id: "nb_hardware", name: "硬件", depth: 2 },
      { id: "nb_tech", name: "技术", depth: 0 },
      { id: "", name: "Pending", depth: 1 },
    ])).toEqual([
      { id: "nb_projects", name: "创业项目", path: "创业项目" },
      { id: "nb_smart_home", name: "智能家居", path: "创业项目 / 智能家居" },
      { id: "nb_hardware", name: "硬件", path: "创业项目 / 智能家居 / 硬件" },
      { id: "nb_tech", name: "技术", path: "技术" },
    ]);
  });

  test("maps decision model configuration and request errors to translated feedback", () => {
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 409, "decision_model_not_configured")))
      .toBe("editor.notebookClassifier.configure");
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 401, "decision_model_credentials_rejected")))
      .toBe("editor.notebookClassifier.credentialsRejected");
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 429, "decision_model_rate_limited")))
      .toBe("editor.notebookClassifier.rateLimited");
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 502, "decision_model_invalid_response")))
      .toBe("editor.notebookClassifier.invalidResponse");
    expect(notebookClassificationErrorKey(new Error("other"))).toBeNull();
  });

  test("is wired into the shared editor metadata row and decision model settings card is reachable", () => {
    expect(classifierSource).toContain("api.classifyNotebookWithDecisionModel");
    expect(classifierSource).toContain("const canClassify = buildNotebookClassificationCandidates(notebookOptions).length > 0");
    expect(classifierSource).toContain("isInboxNotebookOption");
    expect(classifierSource).toContain("<FolderInput");
    expect(classifierSource).not.toContain("Sparkles");
    expect(classifierSource).not.toMatch(/<[a-z][^>]*\btitle=/);
    expect(metadataRowSource).toContain("<EditorNotebookClassifier");
    expect(metadataRowSource).toContain("onNotebookChange={onNotebookChange}");
    expect(settingsPaneSource).toContain("<DecisionModelCard demoMode={demoMode} />");
    expect(decisionCardSource).toContain("demoMode");
    expect(decisionCardSource).toContain("api.getDecisionModelSettings");
    expect(decisionCardSource).toContain("api.updateDecisionModelSettings");
    expect(decisionCardSource).toContain("api.testDecisionModelSettings");
    expect(zhCN).toContain("notebookClassifier:");
    expect(zhCN).toContain("decisionTitle:");
  });
});
