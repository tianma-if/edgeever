import { describe, expect, test } from "bun:test";
import {
  getActiveConnectionMode,
  getInitialConnectionMode,
  getInitialSelfHostedDraft,
  resolveNotebookIdOnConnectionChange,
} from "./src/options-state.ts";

describe("extension options connection state", () => {
  test("detects unconfigured, cloud, and self-hosted active modes exclusively", () => {
    expect(getActiveConnectionMode({ instanceUrl: "", token: "" })).toBe("none");
    expect(getActiveConnectionMode({ instanceUrl: "https://tianma.edgeever.org", token: "" })).toBe("none");
    expect(
      getActiveConnectionMode({
        instanceUrl: "https://app.edgeever.app",
        token: "eec1.ten_1.tok_abc",
      }),
    ).toBe("cloud");
    expect(
      getActiveConnectionMode({
        instanceUrl: "https://tianma.edgeever.org",
        token: "ee_pat_123",
      }),
    ).toBe("self-hosted");
  });

  test("selects initial tab from saved connection and keeps cloud credentials out of self-hosted draft", () => {
    expect(getInitialConnectionMode({ instanceUrl: "", token: "" })).toBe("cloud");
    expect(getInitialSelfHostedDraft({ instanceUrl: "", token: "" })).toEqual({
      instanceUrl: "",
      token: "",
    });

    const cloudSettings = {
      instanceUrl: "https://app.edgeever.app",
      token: "eec1.secret",
    };
    expect(getInitialConnectionMode(cloudSettings)).toBe("cloud");
    expect(getInitialSelfHostedDraft(cloudSettings)).toEqual({
      instanceUrl: "",
      token: "",
    });

    const selfHostedSettings = {
      instanceUrl: "https://tianma.edgeever.org",
      token: "ee_pat_secret",
    };
    expect(getInitialConnectionMode(selfHostedSettings)).toBe("self-hosted");
    expect(getInitialSelfHostedDraft(selfHostedSettings)).toEqual(selfHostedSettings);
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
        currentNotebookId: "nb_cloud",
        loadedNotebooksInstanceUrl: "https://app.edgeever.app",
        loadedNotebooks: [{ id: "nb_cloud" }],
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
