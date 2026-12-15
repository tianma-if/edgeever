import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { buildNotebookClassificationCandidates, notebookClassificationErrorKey } from "./EditorNotebookClassifier.tsx";
import { ApiRequestError } from "@/lib/api";

const classifierSource = readFileSync(new URL("./EditorNotebookClassifier.tsx", import.meta.url), "utf8");
const metadataRowSource = readFileSync(new URL("./MemoEditorMetadataRow.tsx", import.meta.url), "utf8");
const settingsPaneSource = readFileSync(new URL("./SettingsPane.tsx", import.meta.url), "utf8");
const jevCardSource = readFileSync(new URL("./settings/JevModelCard.tsx", import.meta.url), "utf8");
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

  test("maps JEV configuration and request errors to translated feedback", () => {
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 409, "jev_not_configured")))
      .toBe("editor.notebookClassifier.configure");
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 401, "jev_credentials_rejected")))
      .toBe("editor.notebookClassifier.credentialsRejected");
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 429, "jev_rate_limited")))
      .toBe("editor.notebookClassifier.rateLimited");
    expect(notebookClassificationErrorKey(new ApiRequestError("x", 502, "jev_invalid_response")))
      .toBe("editor.notebookClassifier.invalidResponse");
    expect(notebookClassificationErrorKey(new Error("other"))).toBeNull();
  });

  test("is wired into the shared editor metadata row and JEV settings card is reachable", () => {
    expect(classifierSource).toContain("api.classifyNotebookWithJev");
    expect(classifierSource).toContain("const canClassify = buildNotebookClassificationCandidates(notebookOptions).length > 0");
    expect(classifierSource).toContain("isInboxNotebookOption");
    expect(classifierSource).not.toMatch(/<[a-z][^>]*\btitle=/);
    expect(metadataRowSource).toContain("<EditorNotebookClassifier");
    expect(metadataRowSource).toContain("onNotebookChange={onNotebookChange}");
    expect(settingsPaneSource).toContain("<JevModelCard />");
    expect(jevCardSource).toContain("api.getJevSettings");
    expect(jevCardSource).toContain("api.updateJevSettings");
    expect(jevCardSource).toContain("api.testJevSettings");
    expect(zhCN).toContain("notebookClassifier:");
    expect(zhCN).toContain("jevTitle:");
  });
});
