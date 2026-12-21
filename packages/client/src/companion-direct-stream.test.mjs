import { describe, expect, test, spyOn } from "bun:test";
import { createEdgeEverClient } from "./index.ts";
import { parsePreparedCompanion } from "./companion-direct-stream.ts";

const preparedTurn = {
  turn: {
    id: "11111111-1111-1111-1111-111111111111",
    threadId: "22222222-2222-2222-2222-222222222222",
    message: "hi",
    response: "",
    process: "",
    status: "running",
    sources: [],
    tools: [],
    todos: [],
    questions: [],
    mentions: [],
    model: "direct-model",
    inputTokens: null,
    outputTokens: null,
    createdAt: "2026-01-01T00:00:00.000Z",
  },
  provider: "openai-compatible",
  baseUrl: "https://openrouter.ai/api/v1",
  apiKey: "or-key",
  modelId: "openai/gpt-4o-mini",
  instructions: "You are EdgeEver.",
  messages: [{ role: "user", content: "hi" }],
  tools: [],
  maxSteps: 8,
  maxOutputTokens: 2048,
};

describe("companion prepare payload", () => {
  test("rejects a payload that would send the API key as a target probe", () => {
    expect(parsePreparedCompanion({ ...preparedTurn, apiKey: undefined })).toBeNull();
    expect(parsePreparedCompanion(preparedTurn)?.modelId).toBe("openai/gpt-4o-mini");
    expect(parsePreparedCompanion(preparedTurn)?.messages).toEqual([{ role: "user", content: "hi" }]);
  });

  test("copies validated requestHeaders and ignores forbidden headers", () => {
    expect(parsePreparedCompanion({
      ...preparedTurn,
      requestHeaders: { "X-OpenCode-Session": " ses_companion " },
    })?.requestHeaders).toEqual({ "x-opencode-session": "ses_companion" });
    const withoutHeaders = parsePreparedCompanion(preparedTurn);
    expect(withoutHeaders && "requestHeaders" in withoutHeaders).toBe(false);
    expect(parsePreparedCompanion({
      ...preparedTurn,
      requestHeaders: { "x-opencode-session": "ses_companion", cookie: "a=b" },
    })?.requestHeaders).toBeUndefined();
  });

  test("keeps user attachment parts and rejects a malformed message", () => {
    const parts = [
      { type: "text", text: "hi" },
      { type: "image", image: "aaaa", mediaType: "image/png" },
      { type: "file", data: "bbbb", mediaType: "application/pdf", filename: "a.pdf" },
    ];
    expect(parsePreparedCompanion({
      ...preparedTurn,
      messages: [{ role: "user", content: parts }, { role: "assistant", content: "ok" }],
    })?.messages).toEqual([
      { role: "user", content: parts },
      { role: "assistant", content: "ok" },
    ]);
    expect(parsePreparedCompanion({
      ...preparedTurn,
      messages: [{ role: "assistant", content: [{ type: "text", text: "no" }] }],
    })).toBeNull();
    expect(parsePreparedCompanion({
      ...preparedTurn,
      messages: [{ role: "user", content: "hi" }, { role: "user", content: [{ type: "image" }] }],
    })).toBeNull();
  });
});

describe("direct companion client", () => {
  test("prepares on the instance then streams from the model provider", async () => {
    const urls = [];
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      token: "user-token",
      directAiGeneration: true,
      fetch: async (url, init) => {
        urls.push({ url: String(url), method: init?.method ?? "GET" });
        if (String(url).endsWith("/prepare")) {
          return new Response(JSON.stringify(preparedTurn), { headers: { "content-type": "application/json" } });
        }
        if (String(url).endsWith("/checkpoint") || String(url).endsWith("/complete")) {
          return new Response(JSON.stringify({
            ok: true,
            turn: { ...preparedTurn.turn, status: "completed", response: "Hello" },
          }), { headers: { "content-type": "application/json" } });
        }
        throw new Error(`unexpected instance ${url}`);
      },
      providerFetch: async (url) => {
        urls.push({ url: String(url), method: "POST" });
        return new Response([
          `data: {"choices":[{"delta":{"content":"Hello"}}]}`,
          `data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1}}`,
          "data: [DONE]",
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
    });
    const events = [];
    await client.streamCompanion(
      { id: preparedTurn.turn.id, threadId: preparedTurn.turn.threadId, message: "hi" },
      { onEvent: (event) => events.push(event) },
    );
    expect(urls[0]).toEqual({ url: "https://notes.example/api/v1/companion/turns/prepare", method: "POST" });
    expect(urls.some((call) => call.url.includes("openrouter.ai"))).toBe(true);
    expect(urls.some((call) => call.url.endsWith("/complete"))).toBe(true);
    expect(urls.some((call) => call.url.endsWith("/api/v1/companion/turns") && call.method === "POST" && !call.url.endsWith("/prepare"))).toBe(false);
    expect(events.some((event) => event.type === "start")).toBe(true);
  });

  test("direct companion stream sends prepared requestHeaders", async () => {
    let providerHeaders;
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      directAiGeneration: true,
      fetch: async (url) => {
        if (String(url).endsWith("/prepare")) {
          return Response.json({
            ...preparedTurn,
            provider: "openai-compatible",
            baseUrl: "https://opencode.ai/inference/go/openai/v1",
            requestHeaders: { "X-OpenCode-Session": "ses_companion_123" },
          });
        }
        if (String(url).endsWith("/complete")) {
          return Response.json({ ok: true, turn: { ...preparedTurn.turn, status: "completed", response: "Hello" } });
        }
        throw new Error(`unexpected instance ${url}`);
      },
      providerFetch: async (_url, init) => {
        providerHeaders = new Headers(init.headers);
        return new Response([
          `data: {"choices":[{"delta":{"content":"Hello"}}]}`,
          `data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":1}}`,
          "data: [DONE]",
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
    });
    const events = [];
    await client.streamCompanion(
      { id: preparedTurn.turn.id, threadId: preparedTurn.turn.threadId, message: "hi" },
      { onEvent: (event) => events.push(event) },
    );
    expect(providerHeaders.get("x-opencode-session")).toBe("ses_companion_123");
    expect(providerHeaders.get("authorization")).toBe("Bearer or-key");
    expect(providerHeaders.get("content-type")).toBe("application/json");
    expect(events.at(-1)).toMatchObject({ type: "done", turn: { status: "completed" } });
  });

  test("browser companion reports network failure without instance fallback", async () => {
    const paths = [];
    const completions = [];
    const events = [];
    let calls = 0;
    const client = createEdgeEverClient({
      fetch: async (url, init) => {
        paths.push(String(url));
        if (String(url).endsWith("/prepare")) return Response.json(preparedTurn);
        if (String(url).endsWith("/complete")) {
          const completion = JSON.parse(init.body);
          completions.push(completion);
          return Response.json({ turn: { ...preparedTurn.turn, ...completion } });
        }
        throw new Error(`Unexpected instance request: ${url}`);
      },
      providerFetch: async () => {
        calls++;
        throw new TypeError("Failed to fetch");
      },
    });
    await client.streamCompanion(
      { id: preparedTurn.turn.id, message: "hi" },
      { onEvent: event => events.push(event) },
    );
    expect(paths).toEqual([
      "/api/v1/companion/turns/prepare",
      `/api/v1/companion/turns/${preparedTurn.turn.id}/complete`,
    ]);
    expect(calls).toBe(1);
    expect(completions).toHaveLength(1);
    expect(completions[0].status).toBe("failed");
    expect(events.at(-1)).toEqual({
      type: "error",
      code: "companion_generation_failed",
      diagnostics: { reason: "network" },
    });
  });
});

test("direct provider rejection includes safe diagnostics and completes the failed turn once", async () => {
  const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
  const events = [];
  const completed = [];
  const log = spyOn(console, "error").mockImplementation(() => {});
  try {
    await streamDirectCompanion(preparedTurn, {
      fetch: async () => new Response(JSON.stringify({ error: { message: "invalid api key Bearer sk-live-abc123456789 provided for model private-note", type: "invalid_request_error" } }), { status: 404, headers: { "content-type": "application/json" } }),
      onEvent: event => events.push(event),
      executeTool: async () => { throw new Error("must not execute tools"); },
      checkpoint: async () => { throw new Error("must not checkpoint"); },
      complete: async body => { completed.push(body); return { turn: { ...preparedTurn.turn, ...body } }; },
    });
    expect(completed).toHaveLength(1);
    expect(completed[0].status).toBe("failed");
    expect(events.at(-1)).toEqual({ type: "error", code: "companion_generation_failed", diagnostics: { reason: "http", status: 404, gatewayMessage: "invalid api key Bearer [redacted] provided for model private-note" } });
    expect(JSON.stringify(events)).not.toContain("sk-live-abc123456789");
    expect(JSON.stringify(events)).not.toContain("invalid_request_error");
    expect(log).not.toHaveBeenCalled();
  } finally { log.mockRestore(); }
});

test("browser fallback continues the same prepared turn and completes the streamed reply", async () => {
  const paths = []; const events = []; let providerCalls = 0;
  const client = createEdgeEverClient({
    allowAiServerFallback: true,
    fetch: async (url, init) => {
      const path = String(url); paths.push(path);
      if (path.endsWith("/prepare")) return Response.json(preparedTurn);
      if (path.endsWith("/provider-relay")) {
        expect(new Headers(init.headers).get("x-edgeever-ai-target")).toBe(preparedTurn.baseUrl + "/chat/completions");
        return new Response('data: {"choices":[{"delta":{"content":"Relayed reply"}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });
      }
      if (path.endsWith("/complete")) {
        const body = JSON.parse(init.body);
        expect(body.status).toBe("completed"); expect(body.response).toBe("Relayed reply");
        return Response.json({ turn: { ...preparedTurn.turn, ...body } });
      }
      throw Error("Unexpected instance request");
    },
    providerFetch: async () => { providerCalls++; throw new TypeError("Failed to fetch"); },
  });
  await client.streamCompanion({ id: preparedTurn.turn.id, message: "hi" }, { onEvent: event => events.push(event) });
  expect(paths).toEqual(["/api/v1/companion/turns/prepare", "/api/v1/ai/provider-relay", `/api/v1/companion/turns/${preparedTurn.turn.id}/complete`]);
  expect(providerCalls).toBe(1);
  expect(events).toContainEqual({ type: "text-delta", text: "Relayed reply" });
  expect(events.at(-1)).toMatchObject({ type: "done", turn: { id: preparedTurn.turn.id, status: "completed" } });
});

test("a resumed turn with answered questions completes after the reply (#637)", async () => {
  const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
  const answered = [{ id: "language", prompt: "Which language?", inputType: "single_select", options: [{ id: "en", label: "English" }] }];
  const completed = [];
  await streamDirectCompanion({ ...preparedTurn, turn: { ...preparedTurn.turn, questions: answered } }, {
    fetch: async () => new Response('data: {"choices":[{"delta":{"content":"Translated note."}}]}\n\ndata: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } }),
    onEvent: () => {},
    executeTool: async () => { throw new Error("must not execute tools"); },
    checkpoint: async () => {},
    complete: async body => { completed.push(body); return { turn: { ...preparedTurn.turn, ...body } }; },
  });
  expect(completed).toHaveLength(1);
  expect(completed[0]).toMatchObject({ status: "completed", response: "Translated note." });
});

test("a reply longer than the per-turn limit is saved up to the limit and the turn closes (#652)", async () => {
  const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
  const { CompanionTurnCheckpointSchema, CompanionTurnCompleteSchema, COMPANION_RESPONSE_MAX_CHARS } = await import("@edgeever/shared");
  // 170 chunks x 100 chars = 17,000 characters with a 9,000-token budget.
  const chunks = Array.from({ length: 170 }, (_, index) => `${String(index).padStart(3, "0")}${"x".repeat(97)}`);
  let providerSignal;
  const sse = new ReadableStream({
    start(controller) {
      const encoder = new TextEncoder();
      for (const text of chunks) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`));
      controller.enqueue(encoder.encode('data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'));
      controller.close();
    },
  });
  const events = [];
  const checkpoints = [];
  const completed = [];
  await streamDirectCompanion({ ...preparedTurn, maxOutputTokens: 9000 }, {
    fetch: async (_url, init) => { providerSignal = init.signal; return new Response(sse, { headers: { "content-type": "text/event-stream" } }); },
    onEvent: event => events.push(event),
    executeTool: async () => { throw new Error("must not execute tools"); },
    // The instance validates these bodies with the shared schemas; mirror that here.
    checkpoint: async body => { checkpoints.push(CompanionTurnCheckpointSchema.parse(body)); },
    complete: async body => { completed.push(CompanionTurnCompleteSchema.parse(body)); return { turn: { ...preparedTurn.turn, ...body } }; },
  });
  expect(COMPANION_RESPONSE_MAX_CHARS).toBe(16000);
  expect(completed).toHaveLength(1);
  expect(completed[0].status).toBe("failed");
  expect(completed[0].response).toBe(chunks.join("").slice(0, 16000));
  expect(checkpoints.every(body => body.response.length <= 16000)).toBe(true);
  expect(events.filter(event => event.type === "text-delta").map(event => event.text).join("")).toBe(completed[0].response);
  expect(events.at(-1)).toMatchObject({ type: "error", code: "companion_response_too_long" });
  expect(providerSignal?.aborted).toBe(true);
});

test("process text sealed before tool calls stays within the instance limit (#652)", async () => {
  const { clipCompanionProcess, COMPANION_PROCESS_MAX_CHARS, sealCompanionProcess } = await import("@edgeever/shared");
  const sealed = sealCompanionProcess("p".repeat(30000), "r".repeat(9000));
  const clipped = clipCompanionProcess(sealed.process);
  expect(clipped.length).toBeLessThanOrEqual(COMPANION_PROCESS_MAX_CHARS);
  expect(clipped.endsWith("r".repeat(9000))).toBe(true);
  expect(clipCompanionProcess("short")).toBe("short");
});

test("tool execution generates UUIDs without crypto.randomUUID on plain HTTP (#961)", async () => {
  const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
  const originalCrypto = globalThis.crypto;
  Object.defineProperty(globalThis, "crypto", {
    configurable: true,
    value: {
      getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto),
    },
  });
  let step = 0;
  const executedTools = [];
  const events = [];
  const completed = [];
  try {
    await streamDirectCompanion({
      ...preparedTurn,
      tools: [{
        name: "create_table_memo",
        description: "Create a table note",
        inputSchema: { type: "object", properties: { title: { type: "string" } } },
      }],
    }, {
      fetch: async () => {
        step += 1;
        if (step === 1) {
          return new Response([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"create_table_memo","arguments":"{\\"title\\":\\"Dates\\"}"}}]}}]}`,
            `data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
            "data: [DONE]",
            "",
          ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
        }
        return new Response([
          `data: {"choices":[{"delta":{"content":"Created table."}}]}`,
          `data: {"choices":[{"delta":{},"finish_reason":"stop"}]}`,
          "data: [DONE]",
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
      onEvent: (event) => events.push(event),
      executeTool: async (body) => {
        executedTools.push(body);
        return {
          result: { ok: true },
          tools: [{ id: "tool-1", name: body.name, status: "done", effects: [] }],
          todos: [],
          questions: [],
        };
      },
      checkpoint: async () => {},
      complete: async (body) => {
        completed.push(body);
        return { turn: { ...preparedTurn.turn, ...body } };
      },
    });
  } finally {
    Object.defineProperty(globalThis, "crypto", {
      configurable: true,
      value: originalCrypto,
    });
  }
  expect(executedTools).toHaveLength(1);
  expect(executedTools[0].name).toBe("create_table_memo");
  const runningToolsEvent = events.find((event) => event.type === "tools" && event.tools.some((item) => item.status === "running"));
  expect(runningToolsEvent?.tools[0]?.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(completed).toHaveLength(1);
  expect(completed[0]).toMatchObject({ status: "completed", response: "Created table." });
});

describe("direct companion multimodal tool outputs", () => {
  const readResourceTool = {
    name: "read_resource",
    description: "Read a memo resource",
    inputSchema: { type: "object", required: ["resourceId"], properties: { resourceId: { type: "string" } } },
  };
  const imageToolResult = {
    available: true,
    mode: "image",
    resource: { id: "res_1", memoId: "memo_1", filename: "bug.png", mimeType: "image/png", byteSize: 3 },
    image: { data: "AQID", mimeType: "image/png" },
  };

  test("openai-compatible delivers tool images via a synthetic user image_url message without raw base64 in role=tool", async () => {
    const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
    const requestBodies = [];
    let step = 0;
    const completed = [];

    await streamDirectCompanion({
      ...preparedTurn,
      provider: "openai-compatible",
      tools: [readResourceTool],
    }, {
      fetch: async (_url, init) => {
        requestBodies.push(JSON.parse(String(init?.body)));
        step += 1;
        if (step === 1) {
          return new Response([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_img","type":"function","function":{"name":"read_resource","arguments":"{\\"resourceId\\":\\"res_1\\"}"}}]}}]}`,
            `data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
            "data: [DONE]",
            "",
          ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
        }
        return new Response([
          `data: {"choices":[{"delta":{"content":"OpenAI saw the bug screenshot."}}]}`,
          `data: {"choices":[{"delta":{},"finish_reason":"stop"}]}`,
          "data: [DONE]",
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
      onEvent: () => {},
      executeTool: async (body) => ({
        result: imageToolResult,
        tools: [{ id: "t1", name: body.name, status: "done", effects: [] }],
        todos: [],
        questions: [],
        pause: false,
      }),
      checkpoint: async () => {},
      complete: async (body) => {
        completed.push(body);
        return { turn: { ...preparedTurn.turn, ...body } };
      },
    });

    expect(requestBodies).toHaveLength(2);
    const secondStepMessages = requestBodies[1].messages;
    const toolMessage = secondStepMessages.find((msg) => msg.role === "tool");
    expect(toolMessage).toBeDefined();
    expect(typeof toolMessage.content).toBe("string");
    expect(toolMessage.content).not.toContain("AQID");
    expect(toolMessage.content).toContain("imageAttachedInNextMessage");

    const imageUserMessage = secondStepMessages.at(-1);
    expect(imageUserMessage.role).toBe("user");
    expect(imageUserMessage.content).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: "image_url",
        image_url: { url: "data:image/png;base64,AQID" },
      }),
    ]));
    expect(completed[0]).toMatchObject({ status: "completed", response: "OpenAI saw the bug screenshot." });
  });

  test("openai-compatible does not inject a synthetic user message for text resources", async () => {
    const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
    const requestBodies = [];
    let step = 0;

    await streamDirectCompanion({
      ...preparedTurn,
      provider: "openai-compatible",
      tools: [readResourceTool],
    }, {
      fetch: async (_url, init) => {
        requestBodies.push(JSON.parse(String(init?.body)));
        step += 1;
        if (step === 1) {
          return new Response([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_txt","type":"function","function":{"name":"read_resource","arguments":"{\\"resourceId\\":\\"res_2\\"}"}}]}}]}`,
            `data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
            "data: [DONE]",
            "",
          ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
        }
        return new Response([
          `data: {"choices":[{"delta":{"content":"Read the log."}}]}`,
          `data: {"choices":[{"delta":{},"finish_reason":"stop"}]}`,
          "data: [DONE]",
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
      onEvent: () => {},
      executeTool: async (body) => ({
        result: { available: true, mode: "text", resource: { id: "res_2", filename: "app.log" }, text: "ERROR: timeout" },
        tools: [{ id: "t1", name: body.name, status: "done", effects: [] }],
        todos: [],
        questions: [],
        pause: false,
      }),
      checkpoint: async () => {},
      complete: async (body) => ({ turn: { ...preparedTurn.turn, ...body } }),
    });

    expect(requestBodies[1].messages.at(-1)?.role).toBe("tool");
    expect(requestBodies[1].messages.at(-1)?.content).toContain("ERROR: timeout");
  });

  test("anthropic sends native base64 image blocks inside tool_result", async () => {
    const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
    const requestBodies = [];
    let step = 0;
    const completed = [];

    await streamDirectCompanion({
      ...preparedTurn,
      provider: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      modelId: "claude-sonnet-4-5",
      tools: [readResourceTool],
    }, {
      fetch: async (_url, init) => {
        requestBodies.push(JSON.parse(String(init?.body)));
        step += 1;
        if (step === 1) {
          return new Response([
            `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","stop_reason":null,"usage":{"input_tokens":10,"output_tokens":1}}}`,
            `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_1","name":"read_resource","input":{}}}`,
            `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"resourceId\\":\\"res_1\\"}"}}`,
            `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}`,
            `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":10}}`,
            `event: message_stop\ndata: {"type":"message_stop"}`,
            "",
          ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
        }
        return new Response([
          `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_2","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","stop_reason":null,"usage":{"input_tokens":20,"output_tokens":1}}}`,
          `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
          `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Anthropic saw the image."}}`,
          `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}`,
          `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":10}}`,
          `event: message_stop\ndata: {"type":"message_stop"}`,
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
      onEvent: () => {},
      executeTool: async (body) => ({
        result: imageToolResult,
        tools: [{ id: "t1", name: body.name, status: "done", effects: [] }],
        todos: [],
        questions: [],
        pause: false,
      }),
      checkpoint: async () => {},
      complete: async (body) => {
        completed.push(body);
        return { turn: { ...preparedTurn.turn, ...body } };
      },
    });

    expect(requestBodies).toHaveLength(2);
    const toolResultMessage = requestBodies[1].messages.at(-1);
    const toolResultBlock = toolResultMessage.content.find((item) => item.type === "tool_result");
    expect(toolResultBlock.content).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: "image",
        source: { type: "base64", media_type: "image/png", data: "AQID" },
      }),
    ]));
    expect(toolResultBlock.content[0].text).not.toContain("AQID");
    expect(completed[0]).toMatchObject({ status: "completed", response: "Anthropic saw the image." });
  });

  test("google sends native inlineData image parts for tool results", async () => {
    const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
    const requestBodies = [];
    let step = 0;
    const completed = [];

    await streamDirectCompanion({
      ...preparedTurn,
      provider: "google",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      modelId: "gemini-2.5-flash",
      tools: [readResourceTool],
    }, {
      fetch: async (_url, init) => {
        requestBodies.push(JSON.parse(String(init?.body)));
        step += 1;
        if (step === 1) {
          return new Response(
            `data: {"candidates":[{"content":{"role":"model","parts":[{"functionCall":{"name":"read_resource","args":{"resourceId":"res_1"}}}]},"finishReason":"STOP"}]}\n\n`,
            { headers: { "content-type": "text/event-stream" } },
          );
        }
        return new Response(
          `data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Gemini saw the image."}]},"finishReason":"STOP"}]}\n\n`,
          { headers: { "content-type": "text/event-stream" } },
        );
      },
      onEvent: () => {},
      executeTool: async (body) => ({
        result: imageToolResult,
        tools: [{ id: "t1", name: body.name, status: "done", effects: [] }],
        todos: [],
        questions: [],
        pause: false,
      }),
      checkpoint: async () => {},
      complete: async (body) => {
        completed.push(body);
        return { turn: { ...preparedTurn.turn, ...body } };
      },
    });

    expect(requestBodies).toHaveLength(2);
    const serializedStep2 = JSON.stringify(requestBodies[1].contents);
    expect(serializedStep2).toContain('"inlineData":{"mimeType":"image/png","data":"AQID"}');
    expect(completed[0]).toMatchObject({ status: "completed", response: "Gemini saw the image." });
  });

  test("anthropic sends native file document blocks when read_resource returns mode=file PDF", async () => {
    const { streamDirectCompanion } = await import("./companion-direct-stream.ts");
    const requestBodies = [];
    let step = 0;

    await streamDirectCompanion({
      ...preparedTurn,
      provider: "anthropic",
      baseUrl: "https://api.anthropic.com/v1",
      modelId: "claude-sonnet-4-5",
      tools: [readResourceTool],
    }, {
      fetch: async (_url, init) => {
        requestBodies.push(JSON.parse(String(init?.body)));
        step += 1;
        if (step === 1) {
          return new Response([
            `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_1","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","stop_reason":null,"usage":{"input_tokens":10,"output_tokens":1}}}`,
            `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"tool_use","id":"toolu_pdf","name":"read_resource","input":{}}}`,
            `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"input_json_delta","partial_json":"{\\"resourceId\\":\\"res_pdf\\"}"}}`,
            `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}`,
            `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"tool_use"},"usage":{"output_tokens":10}}`,
            `event: message_stop\ndata: {"type":"message_stop"}`,
            "",
          ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
        }
        return new Response([
          `event: message_start\ndata: {"type":"message_start","message":{"id":"msg_2","type":"message","role":"assistant","content":[],"model":"claude-sonnet-4-5","stop_reason":null,"usage":{"input_tokens":20,"output_tokens":1}}}`,
          `event: content_block_start\ndata: {"type":"content_block_start","index":0,"content_block":{"type":"text","text":""}}`,
          `event: content_block_delta\ndata: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"Read the PDF."}}`,
          `event: content_block_stop\ndata: {"type":"content_block_stop","index":0}`,
          `event: message_delta\ndata: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":10}}`,
          `event: message_stop\ndata: {"type":"message_stop"}`,
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
      onEvent: () => {},
      executeTool: async (body) => ({
        result: {
          available: true,
          mode: "file",
          resource: { id: "res_pdf", memoId: "memo_1", filename: "spec.pdf", mimeType: "application/pdf", byteSize: 4 },
          file: { data: "JVBERi0=", mediaType: "application/pdf", filename: "spec.pdf" },
        },
        tools: [{ id: "t1", name: body.name, status: "done", effects: [] }],
        todos: [],
        questions: [],
        pause: false,
      }),
      checkpoint: async () => {},
      complete: async (body) => ({ turn: { ...preparedTurn.turn, ...body } }),
    });

    const toolResultBlock = requestBodies[1].messages.at(-1).content.find((item) => item.type === "tool_result");
    expect(toolResultBlock.content).toEqual(expect.arrayContaining([
      expect.objectContaining({
        type: "document",
        source: { type: "base64", media_type: "application/pdf", data: "JVBERi0=" },
      }),
    ]));
    expect(toolResultBlock.content[0].text).not.toContain("JVBERi0=");
  });

  test("client companionAttachmentTools intercepts delegated transcribe_resource and unsupported read_resource", async () => {
    let providerStep = 0;
    const executedLocally = [];
    const client = createEdgeEverClient({
      baseUrl: "https://notes.example",
      token: "user-token",
      directAiGeneration: true,
      companionAttachmentTools: {
        readResource: async ({ resource, provider }) => {
          executedLocally.push({ op: "read", id: resource.id, provider });
          return { available: true, mode: "text", resource, text: "Extracted PDF text" };
        },
        transcribeResource: async ({ resource }) => {
          executedLocally.push({ op: "transcribe", id: resource.id });
          return { available: true, resource, transcript: "Spoken meeting notes", truncated: false };
        },
      },
      fetch: async (url, init) => {
        if (String(url).endsWith("/prepare")) {
          return Response.json({
            ...preparedTurn,
            tools: [
              readResourceTool,
              { name: "transcribe_resource", description: "Transcribe", inputSchema: { type: "object", properties: { resourceId: { type: "string" } }, required: ["resourceId"] } },
            ],
          });
        }
        if (String(url).endsWith("/tools")) {
          const body = JSON.parse(String(init?.body));
          if (body.name === "read_resource") {
            return Response.json({
              result: { available: false, mode: "unavailable", reason: "unsupported_media_type", resource: { id: "res_pdf", memoId: "m1", filename: "doc.pdf", mimeType: "application/pdf", byteSize: 120 }, canDownload: false },
              tools: [{ id: "t1", name: "read_resource", status: "done", effects: [] }],
              todos: [],
              questions: [],
              pause: false,
            });
          }
          return Response.json({
            result: { delegateToClient: true, resource: { id: "res_aud", memoId: "m1", filename: "call.webm", mimeType: "audio/webm", byteSize: 400 } },
            tools: [{ id: "t2", name: "transcribe_resource", status: "done", effects: [] }],
            todos: [],
            questions: [],
            pause: false,
          });
        }
        if (String(url).endsWith("/complete")) {
          return Response.json({ ok: true, turn: { ...preparedTurn.turn, status: "completed", response: "Summary ready." } });
        }
        throw new Error(`unexpected instance ${url}`);
      },
      providerFetch: async (_url, init) => {
        providerStep += 1;
        const body = JSON.parse(String(init?.body));
        if (providerStep === 1) {
          return new Response([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","type":"function","function":{"name":"read_resource","arguments":"{\\"resourceId\\":\\"res_pdf\\"}"}}]}}]}`,
            `data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
            "data: [DONE]",
            "",
          ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
        }
        if (providerStep === 2) {
          expect(body.messages.at(-1)?.content).toContain("Extracted PDF text");
          return new Response([
            `data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c2","type":"function","function":{"name":"transcribe_resource","arguments":"{\\"resourceId\\":\\"res_aud\\"}"}}]}}]}`,
            `data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}`,
            "data: [DONE]",
            "",
          ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
        }
        expect(body.messages.at(-1)?.content).toContain("Spoken meeting notes");
        return new Response([
          `data: {"choices":[{"delta":{"content":"Summary ready."}}]}`,
          `data: {"choices":[{"delta":{},"finish_reason":"stop"}]}`,
          "data: [DONE]",
          "",
        ].join("\n\n"), { headers: { "content-type": "text/event-stream" } });
      },
    });

    await client.streamCompanion(
      { id: preparedTurn.turn.id, threadId: preparedTurn.turn.threadId, message: "Summarize" },
      { onEvent: () => {} },
    );
    expect(executedLocally).toEqual([
      { op: "read", id: "res_pdf", provider: "openai-compatible" },
      { op: "transcribe", id: "res_aud" },
    ]);
  });
});
