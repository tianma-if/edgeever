import { describe, expect, test } from "bun:test";
import {
  getApiTokensUrl,
  isSelfHostedInstanceUrl,
  OFFICIAL_INSTANCE_URL,
  resolveEffectiveInstanceUrl,
  resolveNotebookIdOnConnectionChange,
} from "./src/options-state.ts";

describe("extension options connection state", () => {
  test("defaults to official hosted and enables self-hosted toggle only for custom URLs", () => {
    expect(isSelfHostedInstanceUrl("")).toBe(false);
    expect(isSelfHostedInstanceUrl("   ")).toBe(false);
    expect(isSelfHostedInstanceUrl("https://app.edgeever.app")).toBe(false);
    expect(isSelfHostedInstanceUrl("https://app.edgeever.app/")).toBe(false);
    expect(isSelfHostedInstanceUrl("https://tianma.edgeever.org")).toBe(true);
    expect(isSelfHostedInstanceUrl("http://localhost:3000")).toBe(true);
  });

  test("resolves the effective instance URL based on the self-hosted toggle", () => {
    expect(resolveEffectiveInstanceUrl({ useSelfHosted: false, customInstanceUrl: "" })).toBe(OFFICIAL_INSTANCE_URL);
    expect(resolveEffectiveInstanceUrl({ useSelfHosted: false, customInstanceUrl: "https://tianma.edgeever.org" })).toBe(OFFICIAL_INSTANCE_URL);
    expect(resolveEffectiveInstanceUrl({ useSelfHosted: true, customInstanceUrl: "  https://tianma.edgeever.org  " })).toBe("https://tianma.edgeever.org");
  });

  test("resolves the API tokens settings URL from the current draft or official instance", () => {
    expect(getApiTokensUrl("")).toBe(`${OFFICIAL_INSTANCE_URL}/settings?tab=mcp`);
    expect(getApiTokensUrl("   ")).toBe(`${OFFICIAL_INSTANCE_URL}/settings?tab=mcp`);
    expect(getApiTokensUrl("https://app.edgeever.app/")).toBe("https://app.edgeever.app/settings?tab=mcp");
    expect(getApiTokensUrl("https://tianma.edgeever.org/")).toBe("https://tianma.edgeever.org/settings?tab=mcp");
    expect(getApiTokensUrl("notes.example.com")).toBe("https://notes.example.com/settings?tab=mcp");
    expect(getApiTokensUrl("javascript:alert(1)")).toBe(`${OFFICIAL_INSTANCE_URL}/settings?tab=mcp`);
  });

  test("resets notebookId when switching instances unless chosen from tested notebooks for the new instance", () => {
    expect(
      resolveNotebookIdOnConnectionChange({
        currentInstanceUrl: "https://tianma.edgeever.org",
        nextInstanceUrl: "https://tianma.edgeever.org/",
        currentNotebookId: "nb_1",
        loadedNotebooksInstanceUrl: "",
        loadedNotebooks: [],
      }),
    ).toBe("nb_1");

    expect(
      resolveNotebookIdOnConnectionChange({
        currentInstanceUrl: "https://app.edgeever.app",
        nextInstanceUrl: "https://tianma.edgeever.org",
        currentNotebookId: "nb_official",
        loadedNotebooksInstanceUrl: "https://app.edgeever.app",
        loadedNotebooks: [{ id: "nb_official" }],
      }),
    ).toBe("");

    expect(
      resolveNotebookIdOnConnectionChange({
        currentInstanceUrl: "",
        nextInstanceUrl: "https://tianma.edgeever.org",
        currentNotebookId: "nb_self",
        loadedNotebooksInstanceUrl: "https://tianma.edgeever.org",
        loadedNotebooks: [{ id: "nb_self" }],
      }),
    ).toBe("nb_self");
  });
});
