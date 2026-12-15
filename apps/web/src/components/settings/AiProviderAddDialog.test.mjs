import { expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n/en-US";
import { AiProviderAddConnectionStep, AiProviderAddModelsStep } from "./AiProviderAddDialog";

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

test("connection step hides custom headers by default and validates them when supported", async () => {
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const hidden = renderStep(createElement(AiProviderAddConnectionStep, connectionProps()));
  expect(hidden).not.toContain(enUS.aiModel.customHeaders);
  expect(parseHTML(hidden).document.querySelector("textarea")).toBeNull();

  const supported = renderStep(createElement(AiProviderAddConnectionStep, connectionProps({
    customHeadersSupported: true,
    customHeadersText: "x-opencode-session: ses_example",
  })));
  const supportedDocument = parseHTML(supported).document;
  const textarea = supportedDocument.querySelector("textarea");
  expect(textarea).toBeTruthy();
  expect(textarea.getAttribute("placeholder")).toBe(enUS.aiModel.customHeadersPlaceholder);
  expect(stepText(supported)).toContain(enUS.aiModel.customHeaders);
  expect(stepText(supported)).toContain(enUS.aiModel.customHeadersCreateHint);
  expect(buttonByText(supportedDocument, enUS.aiModel.createProvider).hasAttribute("disabled")).toBe(false);
  expect(supportedDocument.querySelector('[role="alert"]')).toBeNull();

  const formatInvalid = renderStep(createElement(AiProviderAddConnectionStep, connectionProps({
    customHeadersSupported: true,
    customHeadersText: "missing-colon",
  })));
  expect(stepText(formatInvalid)).toContain(enUS.aiModel.customHeadersInvalidFormat);
  expect(parseHTML(formatInvalid).document.querySelector('[role="alert"]')).toBeTruthy();
  expect(buttonByText(parseHTML(formatInvalid).document, enUS.aiModel.createProvider).hasAttribute("disabled")).toBe(true);

  const forbidden = renderStep(createElement(AiProviderAddConnectionStep, connectionProps({
    customHeadersSupported: true,
    customHeadersText: "authorization: Bearer secret",
  })));
  const forbiddenDocument = parseHTML(forbidden).document;
  expect(stepText(forbidden)).toContain(enUS.aiModel.customHeadersForbidden.replace("{{name}}", "authorization"));
  expect(forbiddenDocument.querySelector('[role="alert"]').textContent).not.toContain("Bearer secret");
  expect(buttonByText(forbiddenDocument, enUS.aiModel.createProvider).hasAttribute("disabled")).toBe(true);

  const duplicate = renderStep(createElement(AiProviderAddConnectionStep, connectionProps({
    customHeadersSupported: true,
    customHeadersText: "X-Test: one\nx-test: two",
  })));
  expect(stepText(duplicate)).toContain(enUS.aiModel.customHeadersDuplicate.replace("{{name}}", "x-test"));
  expect(buttonByText(parseHTML(duplicate).document, enUS.aiModel.createProvider).hasAttribute("disabled")).toBe(true);

  const tooMany = renderStep(createElement(AiProviderAddConnectionStep, connectionProps({
    customHeadersSupported: true,
    customHeadersText: Array.from({ length: 21 }, (_, index) => `x-header-${index}: value`).join("\n"),
  })));
  expect(stepText(tooMany)).toContain(enUS.aiModel.customHeadersTooMany.replace("{{count}}", "20"));
  expect(buttonByText(parseHTML(tooMany).document, enUS.aiModel.createProvider).hasAttribute("disabled")).toBe(true);

  const tooLarge = renderStep(createElement(AiProviderAddConnectionStep, connectionProps({
    customHeadersSupported: true,
    customHeadersText: Array.from({ length: 5 }, (_, index) => `x-header-${index}: ${"v".repeat(4000)}`).join("\n"),
  })));
  const tooLargeDocument = parseHTML(tooLarge).document;
  const tooLargeAlert = tooLargeDocument.querySelector('[role="alert"]');
  expect(tooLargeAlert.textContent).toContain(enUS.aiModel.customHeadersTooLarge);
  expect(tooLargeAlert.textContent).not.toContain("vvvv");
  expect(buttonByText(tooLargeDocument, enUS.aiModel.createProvider).hasAttribute("disabled")).toBe(true);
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

test("stateful add wizard open transitions and finish retry deduplication pass in an isolated subprocess", () => {
  const result = spawnSync(
    process.execPath,
    [fileURLToPath(new URL("./AiProviderAddDialog.fixture.mjs", import.meta.url))],
    {
      cwd: fileURLToPath(new URL("../../../../../", import.meta.url)),
      encoding: "utf8",
    },
  );
  expect(result.stderr).toBe("");
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("AiProviderAddDialog stateful wizard scenarios passed");
});
