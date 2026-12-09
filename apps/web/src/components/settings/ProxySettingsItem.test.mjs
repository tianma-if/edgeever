import { afterEach, describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { parseHTML } from "linkedom";
import { createInstance } from "i18next";
import { I18nextProvider } from "react-i18next";
import { enUS } from "@edgeever/shared/i18n";
import { restoreTestGlobal } from "../../lib/restore-test-global.mjs";

// Snapshot the true pre-file globals BEFORE this module installs its bootstrap
// stubs, so afterEach restores the process to exactly the state it found —
// never to the bootstrap linkedom objects (a leftover document is what breaks
// the no-DOM tests in a full `bun test` process).
const statefulGlobals = [
  "window",
  "document",
  "Event",
  "CustomEvent",
  "Node",
  "HTMLElement",
  "Element",
  "IS_REACT_ACT_ENVIRONMENT",
];
const originals = new Map(statefulGlobals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
let root;

// Bulk-safety rules (same pattern as the AiProviderAddDialog.test.mjs fix in
// 6270094b): react-dom captures `isInputEventSupported` once at first import
// (`"oninput" in document`), and Radix picks `useLayoutEffect` from the
// globalThis.document seen at first import. Whichever test file loads
// react-dom first in a full `bun test` process decides those constants for
// every later file, so this file must not depend on the real Radix Select
// chain nor on react-dom's module-load-time `document.oninput` detection:
//
// - The Radix Select chain is replaced via
//   `mock.module("@/components/ui/select")` with a portal-free stub (a
//   selected-value span plus one option button per item), so mode changes are
//   plain clicks without Radix's portal/FocusScope/layout-effect machinery.
// - Input events are driven along BOTH react-dom change paths: the "input"
//   event when `isInputEventSupported` was captured as true, and the IE-era
//   focusin/keydown value-tracker polyfill when an earlier test file captured
//   it as false. Extra events are no-ops on the other path, so the draft
//   assertions hold in single-file runs and in the full process alike.
mock.module("@/components/ui/select", () => {
  function StubSelectItem() {
    return null;
  }
  const Select = ({ value, onValueChange, children }) => {
    const options = [];
    let ariaLabel;
    const walk = (node) => {
      if (!node) return;
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node !== "object" || !node.props) return;
      if (node.type === StubSelectItem) {
        options.push(node.props);
        return;
      }
      if (ariaLabel === undefined && node.props["aria-label"]) ariaLabel = node.props["aria-label"];
      walk(node.props.children);
    };
    walk(children);
    const selected = options.find((item) => item.value === value);
    return createElement(
      "div",
      { "data-testid": "proxy-mode-select" },
      createElement(
        "span",
        { "aria-label": ariaLabel, "data-testid": "proxy-mode-value" },
        selected ? selected.children : "",
      ),
      options.map((item) =>
        createElement(
          "button",
          {
            key: item.value,
            type: "button",
            "data-testid": "proxy-mode-option",
            "data-value": item.value,
            "aria-pressed": item.value === value ? "true" : "false",
            onClick: () => onValueChange(item.value),
          },
          item.children,
        ),
      ),
    );
  };
  return {
    Select,
    SelectTrigger: ({ children }) => children ?? null,
    SelectValue: ({ children }) => children ?? null,
    SelectContent: ({ children }) => children ?? null,
    SelectItem: StubSelectItem,
    SelectGroup: ({ children }) => children ?? null,
    SelectLabel: ({ children }) => children ?? null,
    SelectSeparator: () => null,
    SelectScrollUpButton: () => null,
    SelectScrollDownButton: () => null,
  };
});

// Radix is gone (see the mock above), but react-dom still captures DOM
// capabilities once at first import. In a single-file run this file loads
// react-dom, so install the linkedom globals first and predefine `oninput`
// (`"oninput" in document` decides isInputEventSupported). In a full `bun
// test` process somebody else may load react-dom first — the dual-path
// event driving in `type()` keeps the behavior tests correct either way.
const bootstrap = parseHTML("<!DOCTYPE html><html><body></body></html>");
globalThis.window = bootstrap.window;
globalThis.document = bootstrap.window.document;
globalThis.Event = bootstrap.window.Event;
globalThis.CustomEvent = bootstrap.window.CustomEvent;
globalThis.Node = bootstrap.window.Node;
globalThis.HTMLElement = bootstrap.window.HTMLElement;
globalThis.Element = bootstrap.window.Element;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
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

afterEach(async () => {
  if (root) await act(async () => root.unmount());
  root = undefined;
  for (const [key, descriptor] of originals) {
    // restore-test-global keeps a safe `window` stub for later editor tests
    // instead of deleting the binding (see the helper's docs).
    restoreTestGlobal(key, descriptor?.value);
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
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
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
  const modeValue = () => container.querySelector('[data-testid="proxy-mode-value"]');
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
    // Drive BOTH react-dom change paths (see the bulk-safety note at the
    // top): the "input" event serves isInputEventSupported=true; focusin
    // arms the IE-era value watcher on this input and keydown makes React
    // compare the tracker against the new value when the flag is false.
    // linkedom ships no attachEvent, so provide a minimal stand-in for the
    // watcher registration; the keydown dispatch is what actually drives
    // the change dispatch on that path. The prototypes are per-window, so
    // nothing leaks across tests.
    if (!window.HTMLInputElement.prototype.attachEvent) {
      window.HTMLInputElement.prototype.attachEvent = function attachEvent(_type, handler) {
        this._propertyChangeHandler = handler;
      };
      window.HTMLInputElement.prototype.detachEvent = function detachEvent() {
        this._propertyChangeHandler = null;
      };
    }
    return act(async () => {
      input.dispatchEvent(new window.Event("input", { bubbles: true }));
      input.dispatchEvent(new window.Event("focusin", { bubbles: true }));
      input.dispatchEvent(new window.Event("keydown", { bubbles: true, cancelable: true }));
      await tick();
    });
  };
  // The stubbed Select renders one option button per item; choosing a mode
  // is a plain click, with no portal, keyboard dance, or layout effects.
  const chooseMode = async (mode) => {
    const option = container.querySelector(`button[data-testid="proxy-mode-option"][data-value="${mode}"]`);
    if (!option) throw new Error(`mode option ${mode} not rendered`);
    await act(async () => {
      option.click();
      await tick();
    });
  };
  return { container, saves, statusEl, modeValue, addressInput, bypassInput, saveButton, type, chooseMode };
};

describe("proxy settings item behavior", () => {
  test("choosing the custom mode expands the address fields without committing", async () => {
    const ui = await mountProxy({ initialState: { mode: "system", address: "", bypassRules: "" } });

    expect(ui.addressInput()).toBeNull();
    expect(ui.saveButton()?.disabled).toBe(true);

    await ui.chooseMode("custom");

    expect(ui.addressInput()).not.toBeNull();
    expect(ui.bypassInput()).not.toBeNull();
    expect(ui.modeValue()?.textContent).toContain(enUS.settings.proxy.modeCustom);
    expect(ui.saves).toHaveLength(0);
    expect(ui.saveButton()?.disabled).toBe(false);
    expect(ui.statusEl()).toBeNull();
  });

  test("saving commits the latest drafts and syncs state on success", async () => {
    const ui = await mountProxy({ initialState: { mode: "system", address: "", bypassRules: "" } });

    await ui.chooseMode("custom");
    await ui.type(ui.addressInput(), "127.0.0.1:7890");
    await ui.type(ui.bypassInput(), "localhost");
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
    await ui.type(ui.addressInput(), "not-a-proxy");
    await act(async () => {
      ui.saveButton().click();
      await tick();
    });

    // The failed save must not collapse the form or overwrite the drafts.
    expect(ui.saves).toHaveLength(1);
    expect(ui.statusEl()?.textContent).toBe(enUS.settings.proxy.invalidAddress);
    expect(ui.modeValue()?.textContent).toContain(enUS.settings.proxy.modeCustom);
    expect(ui.addressInput()).not.toBeNull();
    expect(ui.addressInput()?.value).toBe("not-a-proxy");
    expect(ui.saveButton()?.disabled).toBe(false);

    // Fixing the address on the kept draft and saving again succeeds.
    await ui.type(ui.addressInput(), "127.0.0.1:7890");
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

    await ui.type(ui.addressInput(), "10.0.0.1:7890");
    await act(async () => {
      ui.saveButton().click();
      await tick();
    });

    expect(ui.saves).toHaveLength(1);
    expect(ui.statusEl()?.textContent).toBe(enUS.settings.proxy.saveFailed);
    expect(ui.modeValue()?.textContent).toContain(enUS.settings.proxy.modeCustom);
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
    expect(ui.modeValue()?.textContent).toContain(enUS.settings.proxy.modeCustom);
  });
});
