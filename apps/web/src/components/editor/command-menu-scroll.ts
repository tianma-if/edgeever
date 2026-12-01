import { useEffect, useImperativeHandle, useRef, useState, type ForwardedRef } from "react";
import type { SuggestionKeyDownProps } from "@tiptap/suggestion";

export type CommandSuggestionMenuHandle = {
  onKeyDown: (props: SuggestionKeyDownProps) => boolean;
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
  const listRef = useRef<HTMLDivElement>(null);
  const [prevItems, setPrevItems] = useState(items);
  const [selection, setSelection] = useState({ index: 0, scrollOnCommit: false });

  if (prevItems !== items) {
    setPrevItems(items);
    setSelection({ index: 0, scrollOnCommit: true });
  }

  const clampedIndex = Math.min(selection.index, Math.max(0, items.length - 1));
  const selectedItem = items[clampedIndex];

  useEffect(() => {
    if (!selection.scrollOnCommit) return;
    const frame = requestAnimationFrame(() => {
      scrollSelectedCommandItemIntoView(listRef.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [selection, selectedItem?.id]);

  useImperativeHandle(ref, () => ({
    onKeyDown: ({ event }) => {
      if (!items.length) return false;
      if (event.key === "ArrowUp") {
        setSelection((current) => ({
          index: (Math.min(current.index, items.length - 1) + items.length - 1) % items.length,
          scrollOnCommit: true,
        }));
        return true;
      }
      if (event.key === "ArrowDown") {
        setSelection((current) => ({
          index: (Math.min(current.index, items.length - 1) + 1) % items.length,
          scrollOnCommit: true,
        }));
        return true;
      }
      if (event.key === "Enter") {
        if (selectedItem) command(selectedItem);
        return true;
      }
      return false;
    },
  }), [command, items, selectedItem]);

  const handleValueChange = (value: string) => {
    const index = items.findIndex((item) => item.id === value);
    if (index >= 0) setSelection({ index, scrollOnCommit: false });
  };

  return {
    listRef,
    selectedItem,
    handleValueChange,
  };
};
