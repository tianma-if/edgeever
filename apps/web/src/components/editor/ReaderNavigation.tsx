import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import type { Editor } from "@tiptap/react";
import { List, Undo2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { OutlineItem } from "@/lib/editor-outline";
import type { ReaderPosition } from "@/lib/reader-memory";
import { IconTooltip } from "./EditorPaneChrome";
import { captureReaderPosition, restoreReaderPosition } from "./reader-position";
import { ReaderToolbar } from "./ReaderToolbar";
import { getOutlineItems, scrollToOutlineHeading, useOutlineScrollTracking } from "./useEditorOutlineState";

type Props = {
  editor: Editor | null;
  container: HTMLDivElement | null;
  title: string;
  open: boolean;
  pinned: boolean;
  setOpen: (open: boolean) => void;
  onClose: () => void;
  children: ReactNode;
};

// The margin is one Tab stop, even for notes containing hundreds of headings.
function moveChapterFocus(event: KeyboardEvent<HTMLElement>) {
  if (!(event.target instanceof HTMLButtonElement)) return;
  const button = event.target;
  const list = event.currentTarget;
  let next: Element | null;
  switch (event.key) {
    case "ArrowDown": next = button.nextElementSibling; break;
    case "ArrowUp": next = button.previousElementSibling; break;
    case "Home": next = list.firstElementChild; break;
    case "End": next = list.lastElementChild; break;
    default: return;
  }
  event.preventDefault();
  if (next instanceof HTMLButtonElement) next.focus();
}

export function ReaderNavigation({ editor, container, title, open, pinned, setOpen, onClose, children }: Props) {
  const { t } = useTranslation();
  const items = useMemo(() => editor ? getOutlineItems(editor).filter((item) => item.text) : [], [editor]);
  const firstLevel = useMemo(() => Math.min(...items.map((item) => item.level)), [items]);
  const endTarget = useRef<OutlineItem | null>(null);
  const { activePos, setActivePos } = useOutlineScrollTracking({
    editor, items, scrollContainer: container, fallbackToFirstOnScroll: true, endTarget,
  });
  const margin = useRef<HTMLElement>(null);
  const [focusedPos, setFocusedPos] = useState<number | null>(null);
  const clickedOutside = useRef(false);
  const label = t("editor.readerOutline");

  // Scroll the index independently. scrollIntoView here could also move the document.
  const revealChapter = () => {
    const nav = margin.current;
    if (!nav?.clientHeight || nav.matches(":focus-within")) return;
    const active = nav.querySelector<HTMLElement>('[aria-current="location"]');
    if (active && (active.offsetTop < nav.scrollTop || active.offsetTop + active.offsetHeight > nav.scrollTop + nav.clientHeight)) {
      nav.scrollTop = active.offsetTop - (nav.clientHeight - active.offsetHeight) / 2;
    }
  };
  useLayoutEffect(() => {
    if (!margin.current?.matches(":hover")) revealChapter();
  }, [activePos, pinned, focusedPos]);

  const [origin, setOrigin] = useState<{ top: number; position: ReaderPosition } | null>(null);
  const [arrived, setArrived] = useState(false);
  const returnButton = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    if (!origin || !container) return;
    let landing: number | undefined;
    let timer: number;
    const dismiss = () => {
      if (returnButton.current?.matches(":hover, :focus-visible")) {
        timer = window.setTimeout(dismiss, 2000);
        return;
      }
      setOrigin(null);
    };
    const arrive = () => {
      landing = container.scrollTop;
      // Adjacent short sections may already share the same last screen.
      if (Math.abs(landing - origin.top) < 32) return setOrigin(null);
      setArrived(true);
      timer = window.setTimeout(dismiss, 8000);
    };
    const track = () => {
      if (landing === undefined) {
        // Wait for native smooth scrolling to stop, including on browsers without scrollend.
        window.clearTimeout(timer);
        timer = window.setTimeout(arrive, 140);
      } else if (Math.abs(container.scrollTop - landing) > container.clientHeight / 2) {
        setOrigin(null);
      }
    };
    track();
    container.addEventListener("scroll", track, { passive: true });
    return () => {
      window.clearTimeout(timer);
      container.removeEventListener("scroll", track);
    };
  }, [container, origin]);

  const returnToPlace = () => {
    if (!container || !editor || !origin) return;
    endTarget.current = null;
    container.focus({ preventScroll: true });
    restoreReaderPosition(editor, container, origin.position);
    setOrigin(null);
  };

  const jump = (item: OutlineItem) => {
    if (!editor || !container) return;
    setArrived(false);
    setOrigin({ top: container.scrollTop, position: captureReaderPosition(editor, container) });
    endTarget.current = item;
    setActivePos(item.pos);
    setOpen(false);
    container.focus({ preventScroll: true });
    scrollToOutlineHeading(editor, item, { focus: false });
  };

  const chapters = (compact: boolean) => items.map((item) => {
    const depth = Math.min(3, item.level - firstLevel);
    return (
      <button type="button" key={item.pos} aria-current={item.pos === activePos ? "location" : undefined}
        tabIndex={compact && item.pos !== (focusedPos ?? activePos) ? -1 : undefined}
        onFocus={compact ? () => setFocusedPos(item.pos) : undefined}
        onClick={() => jump(item)}
        style={compact ? undefined : { paddingInlineStart: 16 + depth * 14 }}>
        {compact && <i aria-hidden="true" style={{ width: 22 - depth * 4 }} />}
        <span>{item.text}</span>
      </button>
    );
  });

  return (
    <>
      <ReaderToolbar container={container} title={title} pinned={pinned} onClose={onClose}>
        {items.length > 0 && (
          <Popover open={open} onOpenChange={setOpen}>
            <IconTooltip label={label} contentClassName={open ? "hidden" : undefined}>
              <PopoverTrigger asChild>
                <Button size="icon" variant="ghost" aria-label={label}><List className="size-[19px]" /></Button>
              </PopoverTrigger>
            </IconTooltip>
            {/* Share the right edge with the type panel, one 40px button and a 4px gap away. */}
            <PopoverContent portalled={false} align="end" alignOffset={-44} sideOffset={8} aria-label={label}
              onOpenAutoFocus={(event) => {
                clickedOutside.current = false;
                const current = (event.target as HTMLElement).querySelector<HTMLElement>('[aria-current="location"]');
                if (!current) return;
                event.preventDefault();
                current.focus({ preventScroll: true });
                current.scrollIntoView({ block: "nearest" });
              }}
              onInteractOutside={() => { clickedOutside.current = true; }}
              onCloseAutoFocus={(event) => {
                if (clickedOutside.current) return;
                event.preventDefault();
                container?.focus({ preventScroll: true });
              }}
              className="reader-panel flex max-h-[min(65dvh,var(--radix-popover-content-available-height))] w-80 max-w-[calc(100vw-1.5rem)] flex-col overflow-hidden p-2">
              <div className="flex items-center justify-between px-3 py-2.5 text-sm font-semibold">
                {label}<span className="text-xs font-normal text-muted-foreground tabular-nums">{items.length}</span>
              </div>
              <nav className="reader-chapters overflow-auto overscroll-contain" onKeyDown={moveChapterFocus} aria-label={label}>{chapters(false)}</nav>
            </PopoverContent>
          </Popover>
        )}
        {children}
      </ReaderToolbar>
      {origin && arrived && !pinned && (
        <Button type="button" ref={returnButton} variant="ghost" size="sm" className="reader-return" onClick={returnToPlace}>
          <Undo2 className="size-4" />{t("editor.readerReturnToPlace")}
        </Button>
      )}
      {items.length > 1 && !pinned && (
        <nav className="reader-margin" aria-label={label} ref={margin} onKeyDown={moveChapterFocus}
          onPointerLeave={revealChapter}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) setFocusedPos(null);
          }}>
          {chapters(true)}
        </nav>
      )}
    </>
  );
}
