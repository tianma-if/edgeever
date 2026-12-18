import { strict as assert } from "node:assert";
import { mock } from "bun:test";
import { act, createElement } from "react";
import { parseHTML } from "linkedom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";

// React DOM probes input-event support at module load; expose a DOM with `oninput`
// before loading it so controlled textarea changes behave like a browser.
const bootstrapWindow = parseHTML("<!DOCTYPE html><html><body></body></html>").window;
bootstrapWindow.document.oninput = null;
globalThis.window = bootstrapWindow;
globalThis.document = bootstrapWindow.document;
const { createRoot } = await import("react-dom/client");

class ApiRequestError extends Error {
  constructor(message, status, code) {
    super(message);
    this.name = "ApiRequestError";
    this.status = status;
    this.code = code;
  }
}

const apiHandlers = {};
mock.module("@/lib/api", () => ({
  ApiRequestError,
  api: new Proxy(
    {},
    {
      get: (_target, name) => {
        const handler = apiHandlers[name];
        if (!handler) throw new Error(`Unexpected api call in test: ${String(name)}`);
        return handler;
      },
    },
  ),
}));

// linkedom cannot mount the Radix dialog portal/focus machinery; this isolated
// fixture subprocess exercises the wizard's own state logic without leaking
// mock.module bindings into the shared bun test runner.
mock.module("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }) => (open ? createElement("div", null, children) : null),
  DialogContent: ({ children }) => createElement("div", null, children),
  DialogFooter: ({ children }) => createElement("div", null, children),
  DialogHeader: ({ children }) => createElement("div", null, children),
  DialogTitle: ({ children }) => createElement("div", null, children),
}));

const { AiProviderAddDialog } = await import("./AiProviderAddDialog");

let root;

const cleanup = async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  for (const key of Object.keys(apiHandlers)) delete apiHandlers[key];
};

const mountDialog = async ({
  existingProviderIds = ["prov-1"],
  suggestedDisplayName = "Gateway 1",
  customHeadersSupported = false,
} = {}) => {
  const { window } = parseHTML("<!DOCTYPE html><html><body><div id='root'></div></body></html>");
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.Event = window.Event;
  globalThis.Node = window.Node;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.HTMLFormElement = window.HTMLFormElement;
  globalThis.HTMLTextAreaElement = window.HTMLTextAreaElement;
  globalThis.HTMLInputElement = window.HTMLInputElement;
  globalThis.DocumentFragment = function DocumentFragment() {
    return window.document.createDocumentFragment();
  };
  globalThis.getComputedStyle = () => ({ getPropertyValue: () => "" });
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const scopedI18n = createInstance();
  await scopedI18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const openChanges = [];
  const settingsChangedCalls = [];
  let props = {
    open: true,
    onOpenChange: (next) => { openChanges.push(next); },
    canAddProvider: true,
    encryptionConfigured: true,
    existingProviderIds,
    suggestedDisplayName,
    customHeadersSupported,
    onSettingsChanged: async () => { settingsChangedCalls.push(true); },
  };
  root = createRoot(window.document.getElementById("root"));
  const Harness = () =>
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(I18nextProvider, { i18n: scopedI18n }, createElement(AiProviderAddDialog, props)),
    );
  const render = async (overrides = {}) => {
    props = { ...props, ...overrides };
    await act(async () => root.render(createElement(Harness, {})));
  };
  const text = () => window.document.body.textContent;
  const flushUntil = async (predicate, tries = 40) => {
    for (let i = 0; i < tries && !predicate(); i += 1) {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }
    return predicate();
  };
  const click = async (element) => {
    await act(async () => {
      element.click();
    });
  };
  const submit = async () => {
    await act(async () => {
      window.document.querySelector("form").dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      );
    });
  };
  const findButton = (label) =>
    [...window.document.querySelectorAll("button")].find((button) => button.textContent.includes(label));
  const setValue = async (element, value) => {
    const prototype = element instanceof window.HTMLTextAreaElement
      ? window.HTMLTextAreaElement.prototype
      : window.HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    await act(async () => {
      setter?.call(element, value);
      element.dispatchEvent(new window.Event("input", { bubbles: true }));
    });
  };
  await render();
  return { window, document: window.document, text, render, flushUntil, click, submit, findButton, setValue, openChanges, settingsChangedCalls };
};

const discoveredModelsPayload = {
  models: [
    { modelId: "m-1", displayName: "Model One" },
    { modelId: "m-2", displayName: "Model Two" },
  ],
};

// Case 1: add wizard keeps step 2 across onSettingsChanged and suggestedDisplayName updates
try {
  const settingsAfterCreate = {
    providers: [
      { id: "prov-1", name: "Gateway 1", models: [] },
      { id: "prov-2", name: "Gateway 1", models: [] },
    ],
  };
  apiHandlers.createAiProvider = async () => settingsAfterCreate;
  apiHandlers.discoverAiProviderModels = async () => discoveredModelsPayload;

  const h = await mountDialog({ suggestedDisplayName: "Gateway 1" });
  assert.ok(h.text().includes(enUS.aiModel.createProvider));
  await h.submit();
  assert.equal(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected)), true);
  assert.ok(h.text().includes("Gateway 1"));
  assert.ok(!h.text().includes(enUS.aiModel.createProvider));
  assert.equal(h.settingsChangedCalls.length, 1);

  await h.render({ suggestedDisplayName: "Gateway 2" });
  assert.ok(h.text().includes(enUS.aiModel.wizardTestSelected));
  assert.ok(!h.text().includes(enUS.aiModel.createProvider));

  await h.render({ open: false });
  assert.ok(!h.text().includes(enUS.aiModel.wizardTestSelected));
  await h.render({ open: true });
  assert.ok(h.text().includes(enUS.aiModel.createProvider));
  assert.ok(!h.text().includes(enUS.aiModel.wizardTestSelected));
} finally {
  await cleanup();
}

// Case 2: finish retries skip models already added by the failed attempt
try {
  const settingsAfterCreate = {
    providers: [
      { id: "prov-1", name: "Gateway 1", models: [] },
      {
        id: "prov-2",
        name: "Gateway 1",
        models: [
          { id: "aim-1", modelId: "m-1" },
          { id: "aim-2", modelId: "m-2" },
        ],
      },
    ],
  };
  apiHandlers.createAiProvider = async () => settingsAfterCreate;
  apiHandlers.discoverAiProviderModels = async () => discoveredModelsPayload;
  const addedModels = [];
  apiHandlers.addAiModel = async (_providerId, add) => {
    addedModels.push(add.modelId);
    if (add.modelId === "m-2" && addedModels.filter((id) => id === "m-2").length === 1) {
      throw new Error("HTTP 500: transient");
    }
    return settingsAfterCreate;
  };
  const updatedDefaults = [];
  apiHandlers.updateDefaultAiModel = async (modelConfigId) => {
    updatedDefaults.push(modelConfigId);
    return settingsAfterCreate;
  };

  const h = await mountDialog({ suggestedDisplayName: "Gateway 1" });
  await h.submit();
  assert.equal(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected)), true);
  assert.equal(
    await h.flushUntil(() => h.text().includes(enUS.aiModel.discoveryComplete.replace("{{count}}", "2"))),
    true,
  );
  for (const checkbox of h.document.querySelectorAll("button[role='checkbox']")) {
    await h.click(checkbox);
  }
  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  assert.equal(await h.flushUntil(() => h.text().includes("HTTP 500: transient")), true);
  assert.deepEqual(addedModels, ["m-1", "m-2"]);
  assert.deepEqual(h.openChanges, []);

  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  assert.equal(await h.flushUntil(() => h.openChanges.includes(false)), true);
  assert.deepEqual(addedModels, ["m-1", "m-2", "m-2"]);
  assert.deepEqual(updatedDefaults, ["aim-1"]);
  assert.equal(h.settingsChangedCalls.length, 2);
  assert.ok(!h.text().includes("HTTP 500: transient"));
} finally {
  await cleanup();
}

// Case 3: finish retry still promotes the default model when no new models need adding
try {
  const settingsAfterCreate = {
    providers: [
      { id: "prov-1", name: "Gateway 1", models: [] },
      {
        id: "prov-2",
        name: "Gateway 1",
        models: [
          { id: "aim-1", modelId: "m-1" },
          { id: "aim-2", modelId: "m-2" },
        ],
      },
    ],
  };
  apiHandlers.createAiProvider = async () => settingsAfterCreate;
  apiHandlers.discoverAiProviderModels = async () => discoveredModelsPayload;
  const addedModels = [];
  apiHandlers.addAiModel = async (_providerId, add) => {
    addedModels.push(add.modelId);
    return settingsAfterCreate;
  };
  const updatedDefaults = [];
  apiHandlers.updateDefaultAiModel = async (modelConfigId) => {
    updatedDefaults.push(modelConfigId);
    if (updatedDefaults.length === 1) throw new Error("HTTP 500: default failed");
    return settingsAfterCreate;
  };

  const h = await mountDialog({ suggestedDisplayName: "Gateway 1" });
  await h.submit();
  assert.equal(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected)), true);
  assert.equal(
    await h.flushUntil(() => h.text().includes(enUS.aiModel.discoveryComplete.replace("{{count}}", "2"))),
    true,
  );
  for (const checkbox of h.document.querySelectorAll("button[role='checkbox']")) {
    await h.click(checkbox);
  }
  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  assert.equal(await h.flushUntil(() => h.text().includes("HTTP 500: default failed")), true);
  assert.deepEqual(addedModels, ["m-1", "m-2"]);
  assert.deepEqual(updatedDefaults, ["aim-1"]);
  assert.deepEqual(h.openChanges, []);

  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  assert.equal(await h.flushUntil(() => h.openChanges.includes(false)), true);
  assert.deepEqual(addedModels, ["m-1", "m-2"]);
  assert.deepEqual(updatedDefaults, ["aim-1", "aim-1"]);
  assert.equal(h.settingsChangedCalls.length, 2);
  assert.ok(!h.text().includes("HTTP 500: default failed"));
} finally {
  await cleanup();
}

// Case 4: custom headers are hidden unless supported, validated, sent on create, and reset on reopen
try {
  const settingsAfterCreate = {
    providers: [
      { id: "prov-1", name: "Gateway 1", models: [] },
      { id: "prov-2", name: "Gateway 1", models: [] },
    ],
  };
  const createdPayloads = [];
  const installHandlers = () => {
    apiHandlers.createAiProvider = async (payload) => {
      createdPayloads.push(payload);
      return settingsAfterCreate;
    };
    apiHandlers.discoverAiProviderModels = async () => discoveredModelsPayload;
  };
  installHandlers();

  const hidden = await mountDialog({ suggestedDisplayName: "Gateway 1" });
  assert.equal(hidden.document.querySelector("textarea"), null);
  assert.ok(!hidden.text().includes(enUS.aiModel.customHeaders));
  await cleanup();

  installHandlers();
  const h = await mountDialog({ suggestedDisplayName: "Gateway 1", customHeadersSupported: true });
  const textarea = h.document.querySelector("textarea");
  assert.ok(textarea);
  assert.ok(h.text().includes(enUS.aiModel.customHeaders));
  assert.ok(h.text().includes(enUS.aiModel.customHeadersCreateHint));

  await h.setValue(textarea, "missing-colon");
  assert.ok(h.text().includes(enUS.aiModel.customHeadersInvalidFormat));
  assert.equal(h.findButton(enUS.aiModel.createProvider).hasAttribute("disabled"), true);
  await h.submit();
  assert.equal(createdPayloads.length, 0);

  const validText = "X-OpenCode-Session: ses_test\nX-Extra: value:with:colons";
  await h.setValue(h.document.querySelector("textarea"), validText);
  assert.ok(!h.text().includes(enUS.aiModel.customHeadersInvalidFormat));
  assert.equal(h.findButton(enUS.aiModel.createProvider).hasAttribute("disabled"), false);
  await h.submit();
  assert.equal(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected)), true);
  assert.deepEqual(createdPayloads[0].customHeaders, {
    "x-opencode-session": "ses_test",
    "x-extra": "value:with:colons",
  });

  await h.render({ open: false });
  await h.render({ open: true });
  assert.equal(h.document.querySelector("textarea").value, "");
  await h.submit();
  assert.equal(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected)), true);
  assert.equal("customHeaders" in createdPayloads[1], false);
} finally {
  await cleanup();
}

console.log("AiProviderAddDialog stateful wizard scenarios passed");
