import { useCallback, useEffect, useImperativeHandle, useRef, useState, type ForwardRefExoticComponent, type ForwardedRef, type PropsWithoutRef, type RefAttributes } from "react";
import { ReactRenderer } from "@tiptap/react";
import type { SuggestionKeyDownProps, SuggestionOptions, SuggestionProps } from "@tiptap/suggestion";

export type CommandSuggestionMenuHandle = {
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
};

type PointerCoords = { x: number; y: number };

const getCommandItemValueFromTarget = (target: EventTarget | null): string | null => {
  if (!target || typeof (target as Element).closest !== "function") return null;
  const item = (target as Element).closest<HTMLElement>("[cmdk-item][data-value]");
  if (!item || item.getAttribute("aria-disabled") === "true") return null;
  return item.getAttribute("data-value");
};

/**
 * Scroll the active cmdk option (and its group heading when first in a group)
 * into view inside the suggestion list without moving unrelated ancestors when
 * already visible.
 */
export const scrollSelectedCommandItemIntoView = (listElement: HTMLElement | null) => {
  const selected = listElement?.querySelector<HTMLElement>('[cmdk-item][aria-selected="true"]');
  if (!selected) return;
  if (selected.parentElement?.firstElementChild === selected) {
    selected.closest("[cmdk-group]")
      ?.querySelector<HTMLElement>("[cmdk-group-heading]")
      ?.scrollIntoView({ block: "nearest" });
  }
  selected.scrollIntoView({ block: "nearest" });
};

/**
 * Shared selection, keyboard navigation, scroll-into-view, and pointer-hover
 * guard state for controlled cmdk command lists.
 */
export const useCommandListMenu = <T extends { id: string }>({
  items,
  onSelect,
  enabled = true,
}: {
  items: readonly T[];
  onSelect: (item: T) => void;
  enabled?: boolean;
}) => {
  const listRef = useRef<HTMLDivElement>(null);
  const [prevItems, setPrevItems] = useState(items);
  const [selection, setSelection] = useState({ index: 0, scrollOnCommit: false });
  const [pointerSelectionDisabled, setPointerSelectionDisabled] = useState(false);
  const pointerLockedRef = useRef(false);
  const lastPointerCoordsRef = useRef<PointerCoords | null>(null);

  if (prevItems !== items) {
    setPrevItems(items);
    setSelection({ index: 0, scrollOnCommit: true });
  }

  const clampedIndex = Math.min(selection.index, Math.max(0, items.length - 1));
  const selectedItem = items[clampedIndex];

  useEffect(() => {
    if (!enabled || !selection.scrollOnCommit) return;
    const frame = requestAnimationFrame(() => {
      scrollSelectedCommandItemIntoView(listRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [enabled, selection, selectedItem?.id]);

  const handleNavigationKey = useCallback((event: Pick<KeyboardEvent, "key">): boolean => {
    if (!enabled || !items.length) return false;
    if (event.key === "ArrowUp") {
      pointerLockedRef.current = true;
      setPointerSelectionDisabled(true);
      setSelection((current) => ({
        index: (Math.min(current.index, items.length - 1) + items.length - 1) % items.length,
        scrollOnCommit: true,
      }));
      return true;
    }
    if (event.key === "ArrowDown") {
      pointerLockedRef.current = true;
      setPointerSelectionDisabled(true);
      setSelection((current) => ({
        index: (Math.min(current.index, items.length - 1) + 1) % items.length,
        scrollOnCommit: true,
      }));
      return true;
    }
    if (event.key === "Enter") {
      if (selectedItem) onSelect(selectedItem);
      return true;
    }
    return false;
  }, [enabled, items.length, onSelect, selectedItem]);

  const selectByValue = useCallback((value: string) => {
    const index = items.findIndex((item) => item.id === value);
    if (index >= 0) setSelection({ index, scrollOnCommit: false });
  }, [items]);

  const handleValueChange = useCallback((value: string) => {
    // Ignore cmdk pointer selection callbacks while keyboard navigation is active
    // so scroll-induced synthetic pointermove events cannot snap selection back.
    if (pointerLockedRef.current) return;
    selectByValue(value);
  }, [selectByValue]);

  const handlePointerMove = useCallback((event: {
    clientX?: number;
    clientY?: number;
    target: EventTarget | null;
  }) => {
    const hasCoords = Number.isFinite(event.clientX) && Number.isFinite(event.clientY);
    if (hasCoords) {
      const nextCoords: PointerCoords = { x: event.clientX as number, y: event.clientY as number };
      const prevCoords = lastPointerCoordsRef.current;
      lastPointerCoordsRef.current = nextCoords;
      if (!pointerLockedRef.current) return;
      if (!prevCoords || (prevCoords.x === nextCoords.x && prevCoords.y === nextCoords.y)) {
        return;
      }
    } else if (!pointerLockedRef.current) {
      return;
    }

    pointerLockedRef.current = false;
    setPointerSelectionDisabled(false);
    const hoveredValue = getCommandItemValueFromTarget(event.target);
    if (hoveredValue) selectByValue(hoveredValue);
  }, [selectByValue]);

  return {
    listRef,
    selectedItem,
    pointerSelectionDisabled,
    handleNavigationKey,
    handleValueChange,
    handlePointerMove,
  };
};

/**
 * Shared selection, keyboard navigation, and scroll-into-view state for
 * TipTap-controlled cmdk suggestion popups (`/` and `@`).
 */
export const useCommandSuggestionMenu = <T extends { id: string }>({
  items,
  command,
  ref,
}: {
  items: T[];
  command: (item: T) => void;
  ref: ForwardedRef<CommandSuggestionMenuHandle>;
}) => {
  const menu = useCommandListMenu({ items, onSelect: command });

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => menu.handleNavigationKey(event),
  }), [menu.handleNavigationKey]);

  return {
    listRef: menu.listRef,
    selectedItem: menu.selectedItem,
    pointerSelectionDisabled: menu.pointerSelectionDisabled,
    handleValueChange: menu.handleValueChange,
    handlePointerMove: menu.handlePointerMove,
  };
};

export const SUGGESTION_POPUP_CLASS_NAME = "z-50";

/**
 * Shared TipTap Suggestion `render` factory for `/` and `@` floating popups,
 * keeping the body-mounted `.react-renderer` wrapper at `z-50` above workspace
 * panels that establish stacking contexts (e.g., via `backdrop-filter`).
 */
export const createSuggestionPopupRenderer = <
  TItem,
  TSelected,
  TExtraProps extends Record<string, unknown>,
>(
  Component: ForwardRefExoticComponent<
    PropsWithoutRef<SuggestionProps<TItem, TSelected> & TExtraProps>
    & RefAttributes<CommandSuggestionMenuHandle>
  >,
  getExtraProps: () => TExtraProps,
): NonNullable<SuggestionOptions<TItem, TSelected>["render"]> => () => {
  let renderer: ReactRenderer<
    CommandSuggestionMenuHandle,
    PropsWithoutRef<SuggestionProps<TItem, TSelected> & TExtraProps>
    & RefAttributes<CommandSuggestionMenuHandle>
  > | null = null;
  let unmount: (() => void) | null = null;

  return {
    onStart: (props) => {
      const nextRenderer = new ReactRenderer(Component, {
        editor: props.editor,
        className: SUGGESTION_POPUP_CLASS_NAME,
        props: { ...props, ...getExtraProps() },
      });
      renderer = nextRenderer;
      unmount = props.mount(nextRenderer.element);
    },
    onUpdate: (props) => renderer?.updateProps({ ...props, ...getExtraProps() }),
    onKeyDown: (props) => renderer?.ref?.onKeyDown(props) ?? false,
    onExit: () => {
      unmount?.();
      renderer?.destroy();
      unmount = null;
      renderer = null;
    },
  };
};
