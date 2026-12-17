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
  getConfiguredDesktopApiBaseUrl: () => "http://localhost",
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

mock.module("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }) => (open ? createElement("div", null, children) : null),
  DialogContent: ({ children }) => createElement("div", null, children),
  DialogDescription: ({ children }) => createElement("div", null, children),
  DialogFooter: ({ children }) => createElement("div", null, children),
  DialogHeader: ({ children }) => createElement("div", null, children),
  DialogTitle: ({ children }) => createElement("div", null, children),
}));

mock.module("@/components/ui/tooltip", () => ({
  Tooltip: ({ children }) => createElement("div", null, children),
  TooltipContent: ({ children }) => createElement("div", null, children),
  TooltipProvider: ({ children }) => createElement("div", null, children),
  TooltipTrigger: ({ children }) => (Array.isArray(children) ? createElement("span", null, ...children) : createElement("span", null, children)),
}));

mock.module("@/components/ui/dropdown-menu", () => ({
  DropdownMenu: ({ children }) => createElement("div", null, children),
  DropdownMenuContent: ({ children }) => createElement("div", null, children),
  DropdownMenuItem: ({ children, disabled, onSelect }) =>
    createElement("button", { type: "button", disabled, onClick: () => onSelect?.() }, children),
  DropdownMenuSeparator: () => null,
  DropdownMenuTrigger: ({ children }) => children,
}));

mock.module("@/components/ui/switch", () => ({
  Switch: ({ checked, disabled, onCheckedChange, ...props }) =>
    createElement("button", {
      type: "button",
      role: "switch",
      "aria-checked": String(Boolean(checked)),
      disabled,
      onClick: () => onCheckedChange?.(!checked),
      ...props,
    }),
}));

const { AiProviderCard } = await import("./AiProviderCard");

const provider = {
  id: "prov-1",
  provider: "openai-compatible",
  displayName: "Gateway",
  baseUrl: "https://gw.example/v1",
  isEnabled: true,
  hasApiKey: true,
  models: [{ id: "model-1", providerConfigId: "prov-1", modelId: "gpt-test", displayName: "GPT Test" }],
  customHeaderNames: ["x-opencode-session", "cf-aig-authorization"],
};

let root;

const cleanup = async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  for (const key of Object.keys(apiHandlers)) delete apiHandlers[key];
};

const mountCard = async ({ customHeadersSupported = false, providerOverride = {} } = {}) => {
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
  const updates = [];
  const tests = [];
  const changedCalls = [];
  apiHandlers.discoverAiProviderModels = async () => ({ models: [] });
  apiHandlers.updateAiProvider = async (providerId, payload) => {
    updates.push({ providerId, payload });
    return { providers: [], defaultModelId: null, encryptionConfigured: true, readOnly: false, customRequestHeadersSupported: true };
  };
  apiHandlers.testAiProvider = async (providerId, payload) => {
    tests.push({ providerId, payload });
    return { ok: true, response: "OK" };
  };
  let props = {
    provider: { ...provider, ...providerOverride },
    defaultDisplayName: "Gateway",
    defaultModelId: "model-1",
    readOnly: false,
    onChanged: async () => { changedCalls.push(true); },
    customHeadersSupported,
  };
  root = createRoot(window.document.getElementById("root"));
  const Harness = () =>
    createElement(
      QueryClientProvider,
      { client: queryClient },
      createElement(I18nextProvider, { i18n: scopedI18n }, createElement(AiProviderCard, props)),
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
  const findButtons = (label) =>
    [...window.document.querySelectorAll("button")].filter((button) => button.textContent.includes(label));
  const findButton = (label) => findButtons(label)[0];
  const submit = async () => {
    await act(async () => {
      window.document.querySelector("form").dispatchEvent(
        new window.Event("submit", { bubbles: true, cancelable: true }),
      );
    });
  };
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
  return { window, document: window.document, text, render, flushUntil, click, submit, setValue, findButton, findButtons, updates, tests, changedCalls };
};

let passed = false;
try {
// Case 1: legacy servers without support flag or saved header names hide the custom header UI
try {
  const h = await mountCard({
    customHeadersSupported: false,
    providerOverride: { customHeaderNames: undefined },
  });
  await h.click(h.findButton(enUS.aiModel.editConnection));
  assert.ok(h.document.querySelector("form"));
  assert.equal(h.document.querySelector("textarea"), null);
  assert.ok(!h.text().includes(enUS.aiModel.customHeaders));
  assert.ok(!h.text().includes(enUS.aiModel.customHeadersSavedHint.replace("{{count}}", "2")));
  assert.ok(!h.text().includes("x-opencode-session"));
} finally {
  await cleanup();
}

// Case 2: supported servers display saved names, replace/test/save drafts, clear/undo, and preserve on toggle
try {
  const h = await mountCard({ customHeadersSupported: true });
  await h.click(h.findButton(enUS.aiModel.editConnection));
  const savedHint = enUS.aiModel.customHeadersSavedHint.replace("{{count}}", "2");
  assert.ok(h.text().includes(enUS.aiModel.customHeaders));
  assert.ok(h.text().includes(savedHint));
  assert.ok(h.text().includes(enUS.aiModel.customHeadersClear));
  assert.ok(h.text().includes("x-opencode-session"));
  assert.ok(h.text().includes("cf-aig-authorization"));
  assert.equal(h.findButton(enUS.common.save).hasAttribute("disabled"), true);

  await h.setValue(h.document.querySelector("textarea"), "missing-colon");
  assert.ok(h.text().includes(enUS.aiModel.customHeadersInvalidFormat));
  assert.equal(h.findButton(enUS.common.save).hasAttribute("disabled"), true);
  assert.equal(h.findButton(enUS.aiModel.test).hasAttribute("disabled"), true);

  await h.setValue(h.document.querySelector("textarea"), "X-New-Header: new-value");
  assert.ok(!h.text().includes(enUS.aiModel.customHeadersInvalidFormat));
  assert.equal(h.findButton(enUS.common.save).hasAttribute("disabled"), false);
  await h.click(h.findButton(enUS.aiModel.test));
  assert.equal(await h.flushUntil(() => h.tests.length === 1), true);
  assert.deepEqual(h.tests[0].payload.customHeaders, { "x-new-header": "new-value" });
  assert.equal("apiKey" in h.tests[0].payload, false);

  await h.submit();
  assert.equal(await h.flushUntil(() => h.updates.length === 1), true);
  assert.deepEqual(h.updates[0].payload.customHeaders, { "x-new-header": "new-value" });
  assert.equal("apiKey" in h.updates[0].payload, false);
  assert.equal(h.changedCalls.length, 1);

  // Reopen: draft text resets; clearing saved headers sends {} and can be undone before saving.
  await h.click(h.findButton(enUS.aiModel.editConnection));
  assert.equal(h.document.querySelector("textarea").value, "");
  await h.click(h.findButton(enUS.aiModel.customHeadersClear));
  assert.equal(h.findButton(enUS.common.save).hasAttribute("disabled"), false);
  await h.submit();
  assert.equal(await h.flushUntil(() => h.updates.length === 2), true);
  assert.deepEqual(h.updates[1].payload.customHeaders, {});

  await h.click(h.findButton(enUS.aiModel.editConnection));
  await h.click(h.findButton(enUS.aiModel.customHeadersClear));
  const cancelButtons = h.findButtons(enUS.common.cancel);
  assert.ok(cancelButtons.length >= 2);
  await h.click(cancelButtons[0]);
  assert.equal(h.findButton(enUS.common.save).hasAttribute("disabled"), true);

  // Test with clear sends {}; blank input omits the field so saved headers are used.
  await h.click(h.findButton(enUS.aiModel.customHeadersClear));
  await h.click(h.findButton(enUS.aiModel.test));
  assert.equal(await h.flushUntil(() => h.tests.length === 2), true);
  assert.deepEqual(h.tests[1].payload.customHeaders, {});
  await h.click(cancelButtons[0]);
  await h.click(h.findButton(enUS.aiModel.test));
  assert.equal(await h.flushUntil(() => h.tests.length === 3), true);
  assert.equal("customHeaders" in h.tests[2].payload, false);

  // Closing the dialog resets draft state.
  await h.setValue(h.document.querySelector("textarea"), "X-Temp: value");
  await h.click(h.findButtons(enUS.common.cancel).at(-1));
  await h.click(h.findButton(enUS.aiModel.editConnection));
  assert.equal(h.document.querySelector("textarea").value, "");

  // Toggle enable/disable keeps saved headers by omitting customHeaders.
  const toggle = h.document.querySelector('button[role="switch"]');
  await h.click(toggle);
  assert.equal(await h.flushUntil(() => h.updates.length === 3), true);
  assert.equal(h.updates[2].payload.isEnabled, false);
  assert.equal("customHeaders" in h.updates[2].payload, false);
} finally {
  await cleanup();
}
  passed = true;
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}

if (passed) console.log("AiProviderCard custom header scenarios passed");
process.exit(process.exitCode ?? 0);
