import { afterEach, expect, mock, test } from "bun:test";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";
import { restoreTestGlobal } from "../../lib/restore-test-global.mjs";

const apiHandlers = {};
const realApiModule = await import("@/lib/api");
mock.module("@/lib/api", () => ({
  ...realApiModule,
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

// linkedom cannot mount the Radix dialog portal/focus machinery; the stateful
// tests exercise the wizard's own state logic, so the dialog shell renders its
// children conditionally on `open` without Radix.
mock.module("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }) => (open ? createElement("div", null, children) : null),
  DialogContent: ({ children }) => createElement("div", null, children),
  DialogFooter: ({ children }) => createElement("div", null, children),
  DialogHeader: ({ children }) => createElement("div", null, children),
  DialogTitle: ({ children }) => createElement("div", null, children),
}));

const { AiProviderAddConnectionStep, AiProviderAddModelsStep, AiProviderAddDialog } = await import(
  "./AiProviderAddDialog"
);

const i18n = createInstance();

const renderStep = (element) => renderToStaticMarkup(createElement(I18nextProvider, { i18n }, element));

const stepText = (html) => parseHTML(html).document.documentElement.textContent;

const buttonByText = (document, label) =>
  [...document.querySelectorAll("button")].find((button) => button.textContent.includes(label));

const connectionProps = (overrides = {}) => ({
  provider: "openai-compatible",
  displayName: "J99 Gateway",
  baseUrl: "https://gw.example/v1",
  apiKey: "",
  encryptionConfigured: true,
  canAddProvider: true,
  pending: false,
  submitDisabled: false,
  createError: null,
  onProviderChange() {},
  onDisplayNameChange() {},
  onBaseUrlChange() {},
  onApiKeyChange() {},
  onSubmit() {},
  onCancel() {},
  ...overrides,
});

const modelsProps = (overrides = {}) => ({
  discoveryState: "complete",
  discoveryMessage: null,
  models: [
    { modelId: "glm-5.3-flash", displayName: "GLM Flash" },
    { modelId: "deepseek-v4", displayName: "DeepSeek" },
  ],
  selectedIds: ["glm-5.3-flash", "deepseek-v4"],
  mainModelId: "glm-5.3-flash",
  testResults: {},
  testing: false,
  finishing: false,
  finishError: null,
  refreshing: false,
  onToggleModel() {},
  onMainModelChange() {},
  onRefresh() {},
  onRunTests() {},
  onSkip() {},
  onFinish() {},
  ...overrides,
});

test("connection step keeps the five fields and drops the inline initial model id", async () => {
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const html = renderStep(createElement(AiProviderAddConnectionStep, connectionProps()));
  const text = stepText(html);
  expect(text).toContain(enUS.aiModel.displayName);
  expect(text).toContain(enUS.aiModel.baseUrl);
  expect(text).toContain(enUS.aiModel.apiKey);
  expect(text).toContain(enUS.aiModel.createProvider);
  expect(html).not.toContain("Initial model ID");
  expect(html).not.toContain(enUS.aiModel.addDisabledReason);
  expect(html).not.toContain(enUS.aiModel.encryptionKeyMissing);

  const gated = renderStep(
    createElement(AiProviderAddConnectionStep, connectionProps({ encryptionConfigured: false, canAddProvider: false, submitDisabled: true })),
  );
  expect(gated).toContain(enUS.aiModel.encryptionKeyMissing);
  const gatedDocument = parseHTML(gated).document;
  expect(gatedDocument.querySelector('button[type="submit"]').hasAttribute("disabled")).toBe(true);
  expect(gatedDocument.querySelector('span[data-state="closed"][tabindex="0"]')).toBeTruthy();

  const failed = renderStep(
    createElement(AiProviderAddConnectionStep, connectionProps({ createError: new Error("HTTP 503: no channel") })),
  );
  expect(stepText(failed)).toContain("HTTP 503: no channel");
  expect(parseHTML(failed).document.querySelector('[role="alert"]')).toBeTruthy();
});

test("models step shows discovery state, selection, main-model radios, and per-model test states", async () => {
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const html = renderStep(createElement(AiProviderAddModelsStep, modelsProps()));
  const document = parseHTML(html).document;
  const text = document.documentElement.textContent;
  expect(text).toContain(enUS.aiModel.wizardModelsDescription);
  expect(text).toContain(enUS.aiModel.discoveryComplete.replace("{{count}}", "2"));
  expect(text).toContain("GLM Flash");
  expect(text).toContain("deepseek-v4");
  expect(text).toContain("Add 2 models");
  expect(text).toContain(enUS.aiModel.wizardSkipHint);
  expect(html).toContain("divide-y");

  const checkboxes = document.querySelectorAll("button[role='checkbox']");
  expect(checkboxes.length).toBe(2);
  expect(checkboxes[0].getAttribute("data-state")).toBe("checked");
  expect(checkboxes[1].getAttribute("data-state")).toBe("checked");
  const radios = document.querySelectorAll("input[type='radio']");
  expect(radios.length).toBe(2);
  expect(radios[0].hasAttribute("checked")).toBe(true);
  expect(radios[1].hasAttribute("checked")).toBe(false);

  const partiallySelected = renderStep(
    createElement(AiProviderAddModelsStep, modelsProps({ selectedIds: ["glm-5.3-flash"] })),
  );
  const partiallySelectedDocument = parseHTML(partiallySelected).document;
  const checkboxes2 = partiallySelectedDocument.querySelectorAll("button[role='checkbox']");
  expect(checkboxes2[0].getAttribute("data-state")).toBe("checked");
  expect(checkboxes2[1].getAttribute("data-state")).toBe("unchecked");
  const radios2 = partiallySelectedDocument.querySelectorAll("input[type='radio']");
  expect(radios2[1].hasAttribute("disabled")).toBe(true);
  expect(partiallySelected).toContain("Add 1 models");

  const testing = renderStep(
    createElement(AiProviderAddModelsStep, modelsProps({ testResults: { "glm-5.3-flash": { state: "testing" } } })),
  );
  expect(testing).toContain(enUS.aiModel.wizardTestRunning);
  const passed = renderStep(
    createElement(AiProviderAddModelsStep, modelsProps({ testResults: { "glm-5.3-flash": { state: "pass" } } })),
  );
  expect(passed).toContain(enUS.aiModel.wizardTestPassed);
  const failed = renderStep(
    createElement(AiProviderAddModelsStep, modelsProps({
      testResults: { "deepseek-v4": { state: "fail", error: new Error("HTTP 503: no channel") } },
    })),
  );
  const failedText = stepText(failed);
  expect(failedText).toContain(enUS.aiModel.wizardTestFailed);
  expect(failedText).toContain("HTTP 503: no channel");
  expect(parseHTML(failed).document.querySelector('[role="alert"]')).toBeTruthy();
});

test("models step covers discovery states without rendering an empty bordered list", async () => {
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const loading = renderStep(
    createElement(AiProviderAddModelsStep, modelsProps({ discoveryState: "loading", models: [], selectedIds: [], mainModelId: null })),
  );
  expect(stepText(loading)).toContain(enUS.aiModel.discoveryLoading);
  expect(stepText(loading)).not.toContain(enUS.aiModel.wizardEmptyModels);
  expect(loading).not.toContain("divide-y");

  const failedDiscovery = renderStep(
    createElement(AiProviderAddModelsStep, modelsProps({ discoveryState: "error", discoveryMessage: "gateway offline" })),
  );
  const failedDiscoveryText = stepText(failedDiscovery);
  expect(failedDiscoveryText).toContain(enUS.aiModel.discoveryFailed);
  expect(failedDiscoveryText).toContain("gateway offline");
  expect(failedDiscovery).not.toContain("divide-y");

  const empty = renderStep(createElement(AiProviderAddModelsStep, modelsProps({ models: [], selectedIds: [], mainModelId: null })));
  const emptyText = stepText(empty);
  expect(emptyText).toContain(enUS.aiModel.wizardEmptyModels);
  expect(emptyText).not.toContain("GLM Flash");
  expect(empty).not.toContain("divide-y");
});

test("models step locks model rows and discovery controls while testing runs", async () => {
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const html = renderStep(createElement(AiProviderAddModelsStep, modelsProps({ testing: true })));
  const document = parseHTML(html).document;
  for (const checkbox of document.querySelectorAll("button[role='checkbox']")) {
    expect(checkbox.hasAttribute("disabled")).toBe(true);
  }
  for (const radio of document.querySelectorAll("input[type='radio']")) {
    expect(radio.hasAttribute("disabled")).toBe(true);
  }
  expect(buttonByText(document, enUS.aiModel.refreshModels).hasAttribute("disabled")).toBe(true);
  expect(buttonByText(document, enUS.aiModel.wizardTestSelected).hasAttribute("disabled")).toBe(true);
  expect(buttonByText(document, enUS.aiModel.wizardFinish.replace("{{count}}", "2")).hasAttribute("disabled")).toBe(true);
  expect(buttonByText(document, enUS.aiModel.wizardSkip).hasAttribute("disabled")).toBe(false);

  const refreshing = renderStep(createElement(AiProviderAddModelsStep, modelsProps({ refreshing: true })));
  expect(buttonByText(parseHTML(refreshing).document, enUS.aiModel.refreshModels).hasAttribute("disabled")).toBe(true);
});

test("models step covers finishing and finish errors", async () => {
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const finishing = renderStep(createElement(AiProviderAddModelsStep, modelsProps({ finishing: true })));
  const finishingText = stepText(finishing);
  expect(finishingText).toContain(enUS.aiModel.wizardFinishing);
  const finishingDocument = parseHTML(finishing).document;
  for (const button of finishingDocument.querySelectorAll("button")) {
    if (button.textContent.includes(enUS.aiModel.wizardFinishing) || button.textContent.includes(enUS.aiModel.wizardSkip)) {
      expect(button.hasAttribute("disabled")).toBe(true);
    }
  }

  const finishFailed = renderStep(createElement(AiProviderAddModelsStep, modelsProps({ finishError: "HTTP 401: invalid key" })));
  expect(stepText(finishFailed)).toContain("HTTP 401: invalid key");
});

const statefulGlobals = [
  "window",
  "document",
  "Event",
  "Node",
  "HTMLElement",
  "HTMLFormElement",
  "DocumentFragment",
  "getComputedStyle",
  "IS_REACT_ACT_ENVIRONMENT",
];
const originals = new Map(
  statefulGlobals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]),
);
let root;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  for (const key of Object.keys(apiHandlers)) delete apiHandlers[key];
  for (const [key, descriptor] of originals) {
    // restore-test-global keeps a safe `window` stub for later editor tests
    // instead of deleting the binding (see the helper's docs).
    restoreTestGlobal(key, descriptor?.value);
  }
});

const mountDialog = async ({ existingProviderIds = ["prov-1"], suggestedDisplayName = "Gateway 1" } = {}) => {
  const { window } = parseHTML("<!DOCTYPE html><html><body><div id='root'></div></body></html>");
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.Event = window.Event;
  globalThis.Node = window.Node;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.HTMLFormElement = window.HTMLFormElement;
  // linkedom forbids `new DocumentFragment()` (illegal-constructor facade), but
  // radix-select calls it inside a real useLayoutEffect as soon as any earlier
  // bulk test leaked `document`. Expose a constructible wrapper whose instances
  // are genuine linkedom fragments so the portal container keeps working.
  globalThis.DocumentFragment = function DocumentFragment() {
    return window.document.createDocumentFragment();
  };
  // react-presence reads animation styles off mounted nodes; linkedom ships no
  // getComputedStyle, and an empty style object (animationName undefined)
  // keeps its animation state machine on the deterministic no-animation path.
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
  await render();
  return { window, document: window.document, text, render, flushUntil, click, submit, findButton, openChanges, settingsChangedCalls };
};

const discoveredModelsPayload = {
  models: [
    { modelId: "m-1", displayName: "Model One" },
    { modelId: "m-2", displayName: "Model Two" },
  ],
};

test("add wizard keeps step 2 across onSettingsChanged and suggestedDisplayName updates", async () => {
  const settingsAfterCreate = {
    providers: [
      { id: "prov-1", name: "Gateway 1", models: [] },
      { id: "prov-2", name: "Gateway 1", models: [] },
    ],
  };
  apiHandlers.createAiProvider = async () => settingsAfterCreate;
  apiHandlers.discoverAiProviderModels = async () => discoveredModelsPayload;

  const h = await mountDialog({ suggestedDisplayName: "Gateway 1" });
  expect(h.text()).toContain(enUS.aiModel.createProvider);
  await h.submit();
  expect(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected))).toBe(true);
  expect(h.text()).toContain("Gateway 1");
  expect(h.text()).not.toContain(enUS.aiModel.createProvider);
  expect(h.settingsChangedCalls.length).toBe(1);

  // AiModelCard refetches settings after the provider is created, so the
  // suggested display name shifts to the next ordinal while the dialog is
  // still open. The wizard must stay on step 2.
  await h.render({ suggestedDisplayName: "Gateway 2" });
  expect(h.text()).toContain(enUS.aiModel.wizardTestSelected);
  expect(h.text()).not.toContain(enUS.aiModel.createProvider);

  // Reopening the dialog resets the wizard back to step 1.
  await h.render({ open: false });
  expect(h.text()).not.toContain(enUS.aiModel.wizardTestSelected);
  await h.render({ open: true });
  expect(h.text()).toContain(enUS.aiModel.createProvider);
  expect(h.text()).not.toContain(enUS.aiModel.wizardTestSelected);
});

test("finish retries skip models already added by the failed attempt", async () => {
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
  expect(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected))).toBe(true);
  expect(
    await h.flushUntil(() => h.text().includes(enUS.aiModel.discoveryComplete.replace("{{count}}", "2"))),
  ).toBe(true);
  for (const checkbox of h.document.querySelectorAll("button[role='checkbox']")) {
    await h.click(checkbox);
  }
  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  expect(await h.flushUntil(() => h.text().includes("HTTP 500: transient"))).toBe(true);
  expect(addedModels).toEqual(["m-1", "m-2"]);
  expect(h.openChanges).toEqual([]);

  // Retrying must not re-add the model that already succeeded server-side.
  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  expect(await h.flushUntil(() => h.openChanges.includes(false))).toBe(true);
  expect(addedModels).toEqual(["m-1", "m-2", "m-2"]);
  expect(updatedDefaults).toEqual(["aim-1"]);
  expect(h.settingsChangedCalls.length).toBe(2);
  expect(h.text()).not.toContain("HTTP 500: transient");
});

test("finish retry still promotes the default model when no new models need adding", async () => {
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
  expect(await h.flushUntil(() => h.text().includes(enUS.aiModel.wizardTestSelected))).toBe(true);
  expect(
    await h.flushUntil(() => h.text().includes(enUS.aiModel.discoveryComplete.replace("{{count}}", "2"))),
  ).toBe(true);
  for (const checkbox of h.document.querySelectorAll("button[role='checkbox']")) {
    await h.click(checkbox);
  }
  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  expect(await h.flushUntil(() => h.text().includes("HTTP 500: default failed"))).toBe(true);
  expect(addedModels).toEqual(["m-1", "m-2"]);
  expect(updatedDefaults).toEqual(["aim-1"]);
  expect(h.openChanges).toEqual([]);

  // Every selected model was already inserted, but the retry must still find
  // the main model config from the earlier attempt and promote the default.
  await h.click(h.findButton(enUS.aiModel.wizardFinish.replace("{{count}}", "2")));
  expect(await h.flushUntil(() => h.openChanges.includes(false))).toBe(true);
  expect(addedModels).toEqual(["m-1", "m-2"]);
  expect(updatedDefaults).toEqual(["aim-1", "aim-1"]);
  expect(h.settingsChangedCalls.length).toBe(2);
  expect(h.text()).not.toContain("HTTP 500: default failed");
});
