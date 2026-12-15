import { describe, expect, test } from "bun:test";
import { createEdgeEverClient } from "./index.ts";
import {
  buildJevNotebookClassificationRequest,
  classifyNotebookDirect,
  parsePreparedJev,
  testJevConnection,
} from "./jev-direct.ts";

const prepared = {
  provider: "typesafe",
  baseUrl: "https://api.typesafe.ai/v1/",
  apiKey: "ts-key",
  modelId: "jev-latest",
};

const notebooks = [
  { id: "nb_projects", path: "创业项目" },
  { id: "nb_smart_home", path: "创业项目 / 智能家居" },
  { id: "nb_tech", path: "技术" },
];

describe("JEV direct classification", () => {
  test("parses prepared credentials and builds one Choice over every notebook", () => {
    expect(parsePreparedJev(prepared)).toEqual({
      provider: "typesafe",
      baseUrl: "https://api.typesafe.ai/v1",
      apiKey: "ts-key",
      modelId: "jev-latest",
    });
    expect(parsePreparedJev({ ...prepared, provider: "openai-compatible" })).toBeNull();
    expect(parsePreparedJev({ ...prepared, apiKey: "" })).toBeNull();

    const { request, notebookByOption } = buildJevNotebookClassificationRequest(prepared, {
      title: "HomeSense 智能家居发布",
      contentMarkdown: "基于 Home Assistant 的 3D 智能家居应用。",
      tags: ["产品", "智能家居"],
      currentNotebookId: "nb_tech",
      notebooks,
    });
    expect(request.model).toBe("jev-latest");
    expect(request.state).toEqual({
      note: {
        title: "HomeSense 智能家居发布",
        tags: ["产品", "智能家居"],
        content: "基于 Home Assistant 的 3D 智能家居应用。",
      },
    });
    expect(request.questions.notebook.instructions).toContain("current notebook is irrelevant");
    expect(request.questions.notebook.type).toBe("choice");
    expect(request.questions.notebook.instructions).toContain("Choose exactly one existing notebook");
    expect(request.questions.notebook.instructions).toContain("Never return more than one notebook");
    expect(Object.values(request.questions.notebook.criteria)).toEqual([
      "创业项目",
      "创业项目 / 智能家居",
      "技术",
    ]);
    expect([...notebookByOption.values()]).toEqual(["nb_projects", "nb_smart_home", "nb_tech"]);
  });

  test("calls JEV directly with the prepared credential and maps the chosen option back to one notebook", async () => {
    const calls = [];
    const result = await classifyNotebookDirect(prepared, {
      title: "HomeSense",
      contentMarkdown: "智能家居",
      currentNotebookId: "nb_tech",
      notebooks,
    }, {
      fetch: async (url, init) => {
        calls.push({ url: String(url), init });
        return Response.json({
          model: "jev-1.14.0",
          answers: {
            notebook: {
              type: "choice",
              choice: "notebook_1",
              confidence: 0.91,
              probabilities: { notebook_0: 0.05, notebook_1: 0.91, notebook_2: 0.04 },
            },
          },
        });
      },
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe("https://api.typesafe.ai/v1/systemone");
    expect(calls[0].init.method).toBe("POST");
    expect(new Headers(calls[0].init.headers).get("Authorization")).toBe("Bearer ts-key");
    const body = JSON.parse(calls[0].init.body);
    expect(body.questions.notebook.criteria.notebook_1).toBe("创业项目 / 智能家居");
    expect(result).toEqual({
      notebookId: "nb_smart_home",
      model: "jev-1.14.0",
      confidence: 0.91,
      probabilities: { nb_projects: 0.05, nb_smart_home: 0.91, nb_tech: 0.04 },
    });
  });

  test("rejects missing or excessive candidates and maps upstream failures", async () => {
    expect(() => buildJevNotebookClassificationRequest(prepared, {
      title: "T", contentMarkdown: "B", notebooks: [],
    })).toThrow("No notebooks");
    const tooMany = Array.from({ length: 256 }, (_, index) => ({ id: `nb_${index}`, path: `Notebook ${index}` }));
    expect(() => buildJevNotebookClassificationRequest(prepared, {
      title: "T", contentMarkdown: "B", notebooks: tooMany,
    })).toThrow("too many notebooks");

    for (const [status, code] of [[401, "jev_credentials_rejected"], [429, "jev_rate_limited"], [529, "jev_rate_limited"]]) {
      await expect(classifyNotebookDirect(prepared, {
        title: "T", contentMarkdown: "B", notebooks,
      }, {
        fetch: async () => Response.json({ detail: "upstream failure" }, { status }),
      })).rejects.toMatchObject({ status, code });
    }
    await expect(classifyNotebookDirect(prepared, {
      title: "T", contentMarkdown: "B", notebooks,
    }, {
      fetch: async () => Response.json({ answers: { notebook: { type: "choice", choice: "unknown" } } }),
    })).rejects.toMatchObject({ code: "jev_invalid_response" });
  });

  test("client prepares credentials through the instance and fetches JEV directly", async () => {
    const preparedCalls = [];
    const providerCalls = [];
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      token: "user-token",
      fetch: async (url, init) => {
        preparedCalls.push({ url: String(url), method: init?.method });
        return Response.json(prepared);
      },
      providerFetch: async (url, init) => {
        providerCalls.push({ url: String(url), init });
        return Response.json({
          model: "jev-latest",
          answers: { notebook: { type: "choice", choice: "notebook_0", confidence: 0.8 } },
        });
      },
    });
    const result = await client.classifyNotebookWithJev({
      title: "T", contentMarkdown: "B", notebooks: [{ id: "nb_0", path: "Notebook" }],
    });
    expect(result.notebookId).toBe("nb_0");
    expect(preparedCalls).toEqual([{ url: "https://notes.example/api/v1/ai/jev/prepare", method: "POST" }]);
    expect(providerCalls[0].url).toBe("https://api.typesafe.ai/v1/systemone");

    await expect(testJevConnection(parsePreparedJev(prepared), {
      fetch: async (url, init) => {
        expect(String(url)).toBe("https://api.typesafe.ai/v1/models");
        expect(new Headers(init.headers).get("Authorization")).toBe("Bearer ts-key");
        return Response.json({ models: [] });
      },
    })).resolves.toEqual({ ok: true });
  });
});
