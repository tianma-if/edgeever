import { expect, test } from "bun:test";
import { AI_DECISION_MODEL_PROVIDER_PRESETS } from "@edgeever/shared";
import { createEdgeEverClient } from "./index.ts";
import { classifyNotebookWithDecisionModelDirect, testDecisionModelConnectionDirect } from "./decision-model-direct.ts";

const input = {
  title: "Project", tags: ["planning"], contentMarkdown: "a".repeat(17000),
  notebooks: [{ id: "ws_inbox", path: "Inbox" }, { id: "b", path: "Work / B" }, { id: "a", path: "Work / A" }],
};

for (const preset of Object.values(AI_DECISION_MODEL_PROVIDER_PRESETS)) {
  test(`System One via ${preset.id}`, async () => {
    const baseUrl = preset.baseUrl || "https://workspace.example/v1";
    const client = createEdgeEverClient({
      baseUrl: "https://instance.test",
      fetch: async url => {
        expect(String(url)).toEndWith("/decision-model/prepare");
        return Response.json({ provider: preset.id, modelId: preset.modelId, protocol: "system-one", apiKey: "dedicated", baseUrl });
      },
      providerFetch: async (url, init) => {
        expect(url).toBe(`${baseUrl}/systemone`);
        const headers = new Headers(init.headers);
        expect(headers.get("authorization")).toBe("Bearer dedicated");
        expect(headers.get("content-type")).toBe("application/json");
        expect(headers.get("ark-beta-systemone-api")).toBe(preset.id === "volcengine-ark" ? "true" : null);
        const body = JSON.parse(init.body);
        expect(body.model).toBe(preset.modelId);
        expect(body.state.content.length).toBeLessThan(17000);
        expect(body.questions.notebook.criteria).toEqual({ b: "Work / B", a: "Work / A" });
        return Response.json({ answers: { notebook: { type: "choice", choice: "b", confidence: 0.9, probabilities: { b: 0.9, other: 0.1 } } } });
      },
    });
    expect(await client.classifyNotebookWithDecisionModel(input)).toMatchObject({ notebookId: "b", confidence: 0.9, probabilities: { b: 0.9 } });
  });
}

test("reject invalid probes, unknown notebooks, oversized lists and rate limits", async () => {
  const prepared = { provider: "typesafe", modelId: "jev-latest", apiKey: "test", baseUrl: "https://example.test/v1" };
  const invalid = { fetch: async () => Response.json({ answers: { notebook: { choice: "unknown" } } }) };
  await expect(testDecisionModelConnectionDirect(prepared, invalid)).rejects.toMatchObject({ code: "decision_model_invalid_response" });
  await expect(classifyNotebookWithDecisionModelDirect(prepared, input, invalid)).rejects.toMatchObject({ code: "decision_model_invalid_response" });
  await expect(classifyNotebookWithDecisionModelDirect(prepared, {
    ...input, notebooks: Array.from({ length: 256 }, (_, i) => ({ id: String(i), path: String(i) })),
  }, invalid)).rejects.toMatchObject({ code: "ai_notebook_classification_too_many_notebooks" });
  await expect(classifyNotebookWithDecisionModelDirect(prepared, input, {
    fetch: async () => new Response(null, { status: 429 }),
  })).rejects.toMatchObject({ code: "decision_model_rate_limited" });
});