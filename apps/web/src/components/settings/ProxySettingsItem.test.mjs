import { afterEach, describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n";

// Radix packages pick their useLayoutEffect once, when the module is first
// imported (`Boolean(globalThis?.document) ? React.useLayoutEffect : noop`),
// and react-dom captures `isInputEventSupported` the same way — so the
// linkedom globals must exist BEFORE react-dom and the component (which
// pulls the Radix Select chain) are imported. Otherwise every Radix layout
// effect is a noop and React's ChangeEventPlugin is permanently disabled.
const bootstrap = parseHTML("<!DOCTYPE html><html><body></body></html>");
globalThis.window = bootstrap.window;
globalThis.document = bootstrap.window.document;
globalThis.Event = bootstrap.window.Event;
globalThis.CustomEvent = bootstrap.window.CustomEvent;
globalThis.Node = bootstrap.window.Node;
globalThis.HTMLElement = bootstrap.window.HTMLElement;
globalThis.Element = bootstrap.window.Element;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
// React feature-detects input events once, when react-dom loads
// (`"oninput" in document`); linkedom documents define no on* properties, so
// predefine one before the dynamic imports or React permanently falls back
// to its legacy change-event polyfill and onChange never fires.
Object.defineProperty(globalThis.document, "oninput", { value: null, configurable: true });

const { act, createElement } = await import("react");
const { createRoot } = await import("react-dom/client");
const { ProxySettingsItem } = await import("./ProxySettingsItem.tsx");

describe("proxy settings item", () => {
  test("uses shared settings item classes and the desktop proxy bridge", () => {
    const source = readFileSync(new URL("./ProxySettingsItem.tsx", import.meta.url), "utf8");
    const preferences = readFileSync(new URL("./PreferenceCard.tsx", import.meta.url), "utf8");

    expect(source).toContain('t("settings.proxy.title")');
    expect(source).toContain('t("settings.proxy.description")');
    expect(source).toContain('t("settings.proxy.tunNotice")');
    expect(source).toContain('t("settings.proxy.modeSystem")');
    expect(source).toContain('t("settings.proxy.modeCustom")');
    expect(source).toContain('t("settings.proxy.modeDirect")');
    expect(source).toContain('t("settings.proxy.modeAria")');
    expect(source).toContain('t("settings.proxy.addressLabel")');
    expect(source).toContain('t("settings.proxy.addressPlaceholder")');
    expect(source).toContain('t("settings.proxy.addressAria")');
    expect(source).toContain('t("settings.proxy.bypassLabel")');
    expect(source).toContain('t("settings.proxy.bypassPlaceholder")');
    expect(source).toContain('t("settings.proxy.bypassAria")');
    expect(source).toContain('t("settings.proxy.invalidAddress")');
    expect(source).toContain('t("settings.proxy.saveFailed")');
    expect(source).toContain('t("settings.proxy.save")');
    expect(source).toContain("window.edgeeverDesktop?.proxyPreference");
    expect(source).toContain("bridge.setProxyPreference({ mode: nextMode, address: addressDraft, bypassRules: bypassDraft })");
    // A failed save keeps the drafts the user is still editing instead of
    // overwriting them with the persisted state.
    expect(source).toContain("if (next && !next.error) syncFromState(next);");
    // Mode changes and typing stay in drafts; only the save button commits,
    // so a half-typed address is never sent when the mode changes or an
    // input loses focus.
    expect(source).toContain("disabled={busy || !dirty}");
    expect(source).toContain("if (next === \"system\" || next === \"custom\" || next === \"direct\") setModeDraft(next)");
    expect(source).not.toContain("onBlur");
    expect(source).not.toContain("void commit(mode); });");
    expect(source).toContain('role="status"');
    expect(source).toContain("SETTINGS_ITEM_ICON_CLASSNAME");
    expect(source).toContain("SETTINGS_ITEM_TITLE_CLASSNAME");
    expect(source).toContain("SETTINGS_ITEM_DESCRIPTION_CLASSNAME");
    expect(preferences).toContain("<ProxySettingsItem />");
    expect(preferences).toContain('import { ProxySettingsItem } from "./ProxySettingsItem"');
  });

  test("every locale ships the proxy strings the settings item renders", () => {
    const locales = ["de", "en-US", "es", "fr", "ja", "pl", "ru", "zh-CN", "zh-TW"];
    const keys = [
      "title",
      "description",
      "tunNotice",
      "modeSystem",
      "modeCustom",
      "modeDirect",
      "modeAria",
      "addressLabel",
      "addressPlaceholder",
      "addressAria",
      "bypassLabel",
      "bypassPlaceholder",
      "bypassAria",
      "invalidAddress",
      "saveFailed",
      "save",
    ];
    for (const locale of locales) {
      const source = readFileSync(new URL(`../../../../../packages/shared/src/i18n/${locale}.ts`, import.meta.url), "utf8");
      const proxyBlock = source.match(/proxy: \{([\s\S]*?)\n    \},/) ?? source.match(/"proxy": \{([\s\S]*?)\n    \},/);
      expect(proxyBlock, `settings.proxy block missing in ${locale}.ts`).not.toBeNull();
      for (const key of keys) {
        expect(proxyBlock[1].includes(`${key}:`) || proxyBlock[1].includes(`"${key}":`), `${locale}.ts missing settings.proxy.${key}`).toBe(true);
      }
    }
  });
});

const globals = [
  "window",
  "document",
  "Event",
  "CustomEvent",
  "Node",
  "HTMLElement",
  "Element",
  "HTMLFormElement",
  "KeyboardEvent",
  "ResizeObserver",
  "MutationObserver",
  "DocumentFragment",
  "IS_REACT_ACT_ENVIRONMENT",
  "getComputedStyle",
  "requestAnimationFrame",
  "cancelAnimationFrame",
];
const originals = new Map(globals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
let root;

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
});

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const mountProxy = async ({ initialState, setProxyPreference } = {}) => {
  const { window } = parseHTML("<!DOCTYPE html><html><body><div id='root'></div></body></html>");
  const state = initialState ?? { mode: "system", address: "", bypassRules: "" };
  const saves = [];
  window.edgeeverDesktop = {
    isAvailable: true,
    proxyPreference: async () => state,
    setProxyPreference: async (input) => {
      saves.push(input);
      return setProxyPreference ? setProxyPreference(input) : { mode: input.mode, address: input.address, bypassRules: input.bypassRules };
    },
  };
  globalThis.window = window;
  globalThis.document = window.document;
  globalThis.Event = window.Event;
  globalThis.CustomEvent = window.CustomEvent;
  globalThis.Node = window.Node;
  globalThis.HTMLElement = window.HTMLElement;
  globalThis.Element = window.Element;
  // Radix Select does `instanceof HTMLFormElement` on its trigger; linkedom
  // exposes the class on its window, fall back to a stand-in when absent.
  globalThis.HTMLFormElement = window.HTMLFormElement ?? class HTMLFormElement {};
  globalThis.KeyboardEvent = window.KeyboardEvent;
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
  // Radix FocusScope tracks focus-inside state with a MutationObserver.
  globalThis.MutationObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // Radix Select scrolls the highlighted option into view; linkedom elements
  // have no viewport implementation.
  window.Element.prototype.scrollIntoView = () => {};
  // React's ChangeEventPlugin classifies inputs with
  // `supportedInputTypes[elem.type]`; linkedom returns null for a missing
  // type attribute, which reads as unsupported and drops onChange. Default
  // it to "text" like a real browser does.
  const inputTypeGetter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "type")?.get;
  if (inputTypeGetter) {
    Object.defineProperty(window.HTMLInputElement.prototype, "type", {
      configurable: true,
      get() { return inputTypeGetter.call(this) || "text"; },
    });
  }
  // Radix SelectContent builds a DocumentFragment inside a layout effect and
  // later portals content into it; linkedom exposes a facade class that
  // throws on `new`, so hand React a real fragment (with ownerDocument so
  // react-dom can create elements inside it) from a stand-in constructor.
  globalThis.DocumentFragment = class DocumentFragment {
    constructor() {
      const fragment = window.document.createDocumentFragment();
      if (!fragment.ownerDocument) {
        Object.defineProperty(fragment, "ownerDocument", { value: window.document, configurable: true });
      }
      return fragment;
    }
  };
  globalThis.getComputedStyle = () => ({
    animationName: "none",
    animationDuration: "0s",
    animationFillMode: "none",
    animationPlayState: "running",
    animationIterationCount: "0",
    display: "block",
    opacity: "1",
    getPropertyValue: () => "",
  });
  globalThis.requestAnimationFrame = (callback) => setTimeout(() => callback(Date.now()), 16);
  globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;

  const i18n = createInstance();
  await i18n.init({ lng: "en-US", resources: { "en-US": { translation: enUS } } });
  const container = window.document.getElementById("root");
  root = createRoot(container);
  await act(async () => {
    root.render(createElement(I18nextProvider, { i18n }, createElement(ProxySettingsItem)));
  });
  await act(async () => {
    await tick();
  });

  const statusEl = () => container.querySelector('[role="status"]');
  const modeTrigger = () => container.querySelector(`button[aria-label="${enUS.settings.proxy.modeAria}"]`);
  const addressInput = () => container.querySelector(`input[aria-label="${enUS.settings.proxy.addressAria}"]`);
  const bypassInput = () => container.querySelector(`input[aria-label="${enUS.settings.proxy.bypassAria}"]`);
  const saveButton = () => [...container.querySelectorAll("button")].find((button) => button.textContent?.trim() === enUS.settings.proxy.save);
  const type = (input, value) => {
    // React wraps the value property with an internal tracker and only
    // dispatches onChange when the tracker sees the value move. Writing
    // through the raw prototype setter mimics a real keystroke (the browser
    // sets the value natively, the wrapper stays unaware) so the tracker
    // reports a change; plain assignment would be recorded by the wrapper
    // and look like "no change".
    const nativeSetter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value")?.set;
    if (nativeSetter) nativeSetter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  // linkedom ships no KeyboardEvent constructor; Radix Select only reads
  // `event.key`, so a plain Event with `key` attached drives it.
  const keydown = (element, key) => {
    const event = new window.Event("keydown", { bubbles: true, cancelable: true });
    event.key = key;
    element.dispatchEvent(event);
  };
  // Radix Select in linkedom: open with ArrowDown on the trigger (the
  // highlighted option starts at the selected one), walk the highlight to the
  // wanted option, then commit it with Enter.
  const chooseMode = async (mode) => {
    const order = ["system", "custom", "direct"];
    const trigger = modeTrigger();
    if (!trigger) throw new Error("mode trigger not rendered");
    await act(async () => {
      keydown(trigger, "ArrowDown");
      await tick();
    });
    const options = [...globalThis.document.querySelectorAll('[role="option"]')];
    if (options.length === 0) {
      throw new Error(`select did not open; body=${globalThis.document.body.innerHTML.slice(0, 300)}`);
    }
    const labels = { system: enUS.settings.proxy.modeSystem, custom: enUS.settings.proxy.modeCustom, direct: enUS.settings.proxy.modeDirect };
    const target = options.find((option) => option.textContent?.trim() === labels[mode]);
    if (!target) throw new Error(`option ${mode} not rendered`);
    await act(async () => {
      for (let step = 0; step < order.indexOf(mode); step += 1) {
        keydown(target, "ArrowDown");
        await tick();
      }
      keydown(target, "Enter");
      await tick();
    });
  };
  return { container, saves, statusEl, modeTrigger, addressInput, bypassInput, saveButton, type, chooseMode };
};

describe("proxy settings item behavior", () => {
  test("choosing the custom mode expands the address fields without committing", async () => {
    const ui = await mountProxy({ initialState: { mode: "system", address: "", bypassRules: "" } });

    expect(ui.addressInput()).toBeNull();
    expect(ui.saveButton()?.disabled).toBe(true);

    await ui.chooseMode("custom");

    expect(ui.addressInput()).not.toBeNull();
    expect(ui.bypassInput()).not.toBeNull();
    expect(ui.modeTrigger()?.textContent).toContain(enUS.settings.proxy.modeCustom);
    expect(ui.saves).toHaveLength(0);
    expect(ui.saveButton()?.disabled).toBe(false);
    expect(ui.statusEl()).toBeNull();
  });

  test("saving commits the latest drafts and syncs state on success", async () => {
    const ui = await mountProxy({ initialState: { mode: "system", address: "", bypassRules: "" } });

    await ui.chooseMode("custom");
    ui.type(ui.addressInput(), "127.0.0.1:7890");
    ui.type(ui.bypassInput(), "localhost");
    await act(async () => {
      ui.saveButton().click();
      await tick();
    });

    expect(ui.saves).toEqual([{ mode: "custom", address: "127.0.0.1:7890", bypassRules: "localhost" }]);
    expect(ui.statusEl()).toBeNull();
    expect(ui.addressInput()?.value).toBe("127.0.0.1:7890");
    expect(ui.bypassInput()?.value).toBe("localhost");
    expect(ui.saveButton()?.disabled).toBe(true);
  });

  test("an invalid address keeps the custom drafts open and shows the role=status error until fixed", async () => {
    const ui = await mountProxy({
      initialState: { mode: "system", address: "", bypassRules: "" },
      setProxyPreference: (input) => (
        input.address === "127.0.0.1:7890"
          ? { mode: input.mode, address: input.address, bypassRules: input.bypassRules }
          : { mode: "system", address: "", bypassRules: "", error: "invalid" }
      ),
    });

    await ui.chooseMode("custom");
    ui.type(ui.addressInput(), "not-a-proxy");
    await act(async () => {
      ui.saveButton().click();
      await tick();
    });

    // The failed save must not collapse the form or overwrite the drafts.
    expect(ui.saves).toHaveLength(1);
    expect(ui.statusEl()?.textContent).toBe(enUS.settings.proxy.invalidAddress);
    expect(ui.modeTrigger()?.textContent).toContain(enUS.settings.proxy.modeCustom);
    expect(ui.addressInput()).not.toBeNull();
    expect(ui.addressInput()?.value).toBe("not-a-proxy");
    expect(ui.saveButton()?.disabled).toBe(false);

    // Fixing the address on the kept draft and saving again succeeds.
    ui.type(ui.addressInput(), "127.0.0.1:7890");
    await act(async () => {
      ui.saveButton().click();
      await tick();
    });

    expect(ui.saves).toHaveLength(2);
    expect(ui.statusEl()).toBeNull();
    expect(ui.saveButton()?.disabled).toBe(true);
  });

  test("a save failure or bridge rejection reports saveFailed without touching the drafts", async () => {
    let shouldReject = false;
    const ui = await mountProxy({
      initialState: { mode: "custom", address: "127.0.0.1:7890", bypassRules: "" },
      setProxyPreference: async (input) => {
        if (shouldReject) throw new Error("ipc down");
        return { mode: input.mode, address: input.address, bypassRules: input.bypassRules, error: "saveFailed" };
      },
    });

    ui.type(ui.addressInput(), "10.0.0.1:7890");
    await act(async () => {
      ui.saveButton().click();
      await tick();
    });

    expect(ui.saves).toHaveLength(1);
    expect(ui.statusEl()?.textContent).toBe(enUS.settings.proxy.saveFailed);
    expect(ui.modeTrigger()?.textContent).toContain(enUS.settings.proxy.modeCustom);
    expect(ui.addressInput()?.value).toBe("10.0.0.1:7890");

    // A thrown bridge error reports the same message and keeps the draft.
    shouldReject = true;
    await act(async () => {
      ui.saveButton().click();
      await tick();
    });

    expect(ui.saves).toHaveLength(2);
    expect(ui.statusEl()?.textContent).toBe(enUS.settings.proxy.saveFailed);
    expect(ui.addressInput()?.value).toBe("10.0.0.1:7890");
    expect(ui.modeTrigger()?.textContent).toContain(enUS.settings.proxy.modeCustom);
  });
});
