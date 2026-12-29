import { afterAll, afterEach, beforeEach, expect, mock, spyOn, test } from "bun:test";
import { fileURLToPath } from "node:url";
import type { Notebook } from "@edgeever/shared";
import type { ReactNode, Ref } from "react";
import type { ViewStyle } from "react-native";

const TEST_NAMES = [
  "move search stays expanded with zero or one match and handles the first tap",
  "empty notebook search starts at the results and cancel keeps the draft collapsed",
  "tag search keeps selected chips visible for continuous creation until cancel",
] as const;

// Isolate react-native/local-mirror module mocks in a fresh Bun process so
// `mobile-memo-delete.test.ts` and other mobile tests never collide on module cache.
if (process.env.EDGEEVER_PICKER_SEARCH_ISOLATED !== "1") {
  const testFile = fileURLToPath(import.meta.url);
  for (const name of TEST_NAMES) {
    test(name, () => {
      const result = Bun.spawnSync(
        [process.execPath, "test", testFile, "-t", `^${name}$`],
        {
          env: { ...process.env, EDGEEVER_PICKER_SEARCH_ISOLATED: "1" },
          stdout: "pipe",
          stderr: "pipe",
        },
      );
      const output = `${result.stdout.toString()}\n${result.stderr.toString()}`.trim();
      expect(result.exitCode, output).toBe(0);
      expect(output).toContain("1 pass");
    });
  }
} else {
  const { QueryClient, QueryClientProvider } = await import("@tanstack/react-query");
  const { parseHTML } = await import("linkedom");
  const { act, createElement, useImperativeHandle, useState } = await import("react");

  const { window } = parseHTML("<html><body></body></html>");
  const globals = {
    window,
    document: window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    requestAnimationFrame: (callback: FrameRequestCallback) => window.setTimeout(callback, 0),
    cancelAnimationFrame: clearTimeout,
  };
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, globals);
  afterAll(() => {
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  const { createRoot } = await import("react-dom/client");
  const scrollTo = mock(() => undefined);
  const dismiss = mock(() => undefined);

  type NativeProps = {
    accessibilityLabel?: string;
    behavior?: string;
    children?: ReactNode;
    keyboardShouldPersistTaps?: string;
    onBlur?: () => void;
    onChangeText?: (value: string) => void;
    onFocus?: () => void;
    onPress?: () => void;
    onSubmitEditing?: () => void;
    placeholder?: string;
    ref?: Ref<unknown>;
    style?: ViewStyle | ViewStyle[];
    value?: string;
  };

  const props = new WeakMap<Element, NativeProps>();
  const host = (name: string) => ({ ref, ...attributes }: NativeProps) => {
    useImperativeHandle(ref, () => ({ scrollTo }));
    return createElement("div", {
      "data-host": name,
      "data-label": attributes.accessibilityLabel ?? attributes.placeholder,
      ref: (node: Element | null) => {
        if (node) props.set(node, attributes);
      },
    }, attributes.children);
  };

  mock.module("react-native", () => ({
    ActivityIndicator: host("ActivityIndicator"),
    Alert: { alert: mock(() => undefined) },
    Keyboard: { dismiss },
    KeyboardAvoidingView: host("KeyboardAvoidingView"),
    Modal: host("Modal"),
    Pressable: host("Pressable"),
    ScrollView: host("ScrollView"),
    StyleSheet: { create: (styles: object) => styles },
    Text: host("Text"),
    TextInput: host("TextInput"),
    View: host("View"),
  }));
  mock.module("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 44, bottom: 16 }) }));
  mock.module("react-native-svg", () => ({ default: () => null, Path: () => null }));
  mock.module("@expo/vector-icons/Feather", () => ({ default: () => null }));
  mock.module("../../lib/mobile-theme", () => ({
    useMobileTheme: () => ({ resolvedTheme: "light" }),
    resolveMobileThemeColor: (color: string) => color,
    resolveMobileThemeStyles: <T,>(styles: T) => styles,
  }));
  mock.module("../../lib/local-mirror", () => ({ listLocalTags: async () => ({ tags: [] }) }));
  const locale = await import("../../lib/mobile-locale");
  const translate = spyOn(locale, "translateCurrentMobileText").mockImplementation((text) => text);
  afterAll(() => translate.mockRestore());

  const { MoveSelectionModal, NotebookPickerModal, TagPickerModal } = await import("../WorkspacePickers");
  const container = window.document.body;
  let root: ReturnType<typeof createRoot>;
  beforeEach(() => {
    root = createRoot(container);
    scrollTo.mockClear();
    dismiss.mockClear();
  });
  afterEach(() => act(() => root.unmount()));

  const notebooks: Notebook[] = ["Inbox", "Projects"].map((name, sortOrder) => ({
    id: name,
    name,
    sortOrder,
    parentId: null,
    memoCount: 1,
    slug: null,
    color: null,
    icon: null,
    lastMemoUpdatedAt: null,
    createdAt: "2026-08-01",
    updatedAt: "2026-08-01",
  }));
  const shared = { visible: true, onClose: () => undefined };
  const find = (label: string) => container.querySelector(`[data-label="${label}"]`);
  const field = (label: string) => props.get(find(label)!)!;
  const press = (label: string) => act(() => field(label).onPress!());
  const style = (element: Element): ViewStyle => Object.assign({}, ...[props.get(element)?.style].flat(Infinity));

  const focusSearch = (label: string) => {
    const input = find(label)!;
    const results = container.querySelector('[data-host="ScrollView"]')!;
    const sheet = results.parentElement!;
    expect(style(sheet).flex).toBeUndefined();
    expect(results.contains(input)).toBe(false);
    const avoiding = results.closest('[data-host="KeyboardAvoidingView"]');
    expect(avoiding?.contains(input)).toBe(true);
    expect(props.get(avoiding!)?.behavior).toBe("padding");
    expect(props.get(results)?.keyboardShouldPersistTaps).toBe("handled");
    act(() => field(label).onFocus!());
    expect(style(sheet).flex).toBe(1);
    expect(style(sheet).maxHeight).toBe("100%");
    expect(style(results).flex).toBe(1);
    expect(scrollTo).toHaveBeenCalledWith({ animated: false, y: 0 });
    return { results, sheet };
  };

  test(TEST_NAMES[0], () => {
    const onMove = mock(() => undefined);
    const renderMove = (visible: boolean) => act(() => root.render(createElement(MoveSelectionModal, {
      ...shared,
      notebooks,
      visible,
      selectedCount: 1,
      selectedNotebookId: "Inbox",
      isMoving: false,
      onMove,
    })));
    renderMove(true);
    const { results, sheet } = focusSearch("搜索笔记本");
    act(() => field("搜索笔记本").onChangeText!("missing"));
    expect(results.textContent).toContain("没有匹配的笔记本");
    expect(style(sheet).flex).toBe(1);
    act(() => field("搜索笔记本").onChangeText!("proj"));
    expect(results.textContent).toBe("Projects");
    expect(style(sheet).flex).toBe(1);
    const row = results.querySelector('[data-host="Pressable"]')!;
    act(() => props.get(row)!.onPress!());
    expect(onMove).toHaveBeenCalledWith("Projects");
    renderMove(false);
    renderMove(true);
    expect(field("搜索笔记本").value).toBe("");
    expect(style(sheet).flex).toBeUndefined();
    expect(results.textContent).toContain("Inbox");
  });

  test(TEST_NAMES[1], () => {
    act(() => root.render(createElement(NotebookPickerModal, {
      ...shared,
      notebooks,
      activeNotebookId: "Inbox",
      onCreate: async () => "new",
      onSelect: () => undefined,
    })));
    press("新建笔记本");
    act(() => field("笔记本名称").onChangeText!("Draft"));
    const { results, sheet } = focusSearch("搜索笔记本");
    expect(find("新建笔记本")).toBeNull();
    expect(find("切换到全部笔记")).toBeNull();
    expect(results.textContent).toStartWith("Inbox");
    // Blurring an empty search input should keep the expanded search sheet open until Cancel
    act(() => field("搜索笔记本").onBlur?.());
    expect(style(sheet).flex).toBe(1);
    act(() => field("搜索笔记本").onChangeText!("proj"));
    expect(results.textContent).toBe("Projects");
    act(() => field("搜索笔记本").onChangeText!(""));
    expect(results.textContent).toStartWith("Inbox");
    expect(find("新建笔记本")).toBeNull();
    press("取消");
    expect(find("笔记本名称")).toBeNull();
    press("新建笔记本");
    expect(field("笔记本名称").value).toBe("Draft");
  });

  test(TEST_NAMES[2], () => {
    const Picker = () => {
      const [selectedTags, onChange] = useState(["work"]);
      return createElement(TagPickerModal, { ...shared, dataScope: "local", headerContent: "Notebook", selectedTags, onChange });
    };
    const client = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity } } });
    client.setQueryData(["mobile-tags", "local"], { tags: [{ name: "work", memoCount: 3 }] });
    act(() => root.render(createElement(QueryClientProvider, { client }, createElement(Picker))));
    const label = "搜索或输入新标签";
    const { results, sheet } = focusSearch(label);
    expect(results.textContent).not.toContain("Notebook");
    expect(find("移除标签 work")).not.toBeNull();
    act(() => field(label).onChangeText!("fresh"));
    press("新建标签 fresh");
    expect(dismiss).not.toHaveBeenCalled();
    expect(style(sheet).flex).toBe(1);
    expect(field(label).value).toBe("");
    expect(find("移除标签 work")).not.toBeNull();
    expect(find("移除标签 fresh")).not.toBeNull();
    act(() => field(label).onChangeText!("another"));
    act(() => field(label).onSubmitEditing!());
    expect(dismiss).not.toHaveBeenCalled();
    expect(style(sheet).flex).toBe(1);
    expect(field(label).value).toBe("");
    expect(find("移除标签 another")).not.toBeNull();
    press("取消");
    expect(dismiss).toHaveBeenCalled();
    expect(style(sheet).flex).toBeUndefined();
    expect(results.textContent).toContain("Notebook");
    expect(find("移除标签 fresh")).not.toBeNull();
    expect(find("移除标签 another")).not.toBeNull();
  });
}
