import { useEffect, useRef, useState, type DragEvent } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { ArrowDown, ArrowUp, CopyPlus, GripVertical, Trash2 } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { EDITOR_HEADING_LEVELS } from "@/lib/app-helpers";
import { blockAtElement, editBlock, moveBlock } from "./block-reorder";

const actionClass = "flex w-full items-center gap-2 rounded px-2 py-1 text-sm hover:bg-accent disabled:opacity-40";

type Hit = NonNullable<ReturnType<typeof blockAtElement>>;
type Handle = Hit & { left: number; top: number };

export function EditorBlockHandle({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  const [handle, setHandle] = useState<Handle | null>(null);
  const [open, setOpen] = useState(false);
  const pressed = useRef(false);
  const dragging = useRef(false);
  const button = useRef<HTMLButtonElement>(null);
  const marker = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (editor.isDestroyed) return;
    const view = editor.view;
    const doc = view.dom.ownerDocument;
    const reset = () => {
      pressed.current = false;
      dragging.current = false;
      setOpen(false);
      setHandle(null);
    };
    const hide = () => {
      if (!dragging.current) reset();
    };
    const hover = (event: PointerEvent) => {
      // Browsers emit a pressed pointermove before dragstart. Keep the grip mounted until then.
      if (pressed.current && event.buttons) return;
      pressed.current = false;
      if (open || dragging.current || button.current?.contains(event.target as Node)) return;
      if (event.pointerType !== "mouse" || event.buttons || !(event.target instanceof Element)) return hide();
      // Keep the handle reachable across the gap beside a list marker.
      if (handle && event.clientX >= handle.left && event.clientX < handle.block.getBoundingClientRect().left
        && event.clientY >= handle.top && event.clientY <= handle.top + 24) return;
      const hit = blockAtElement(view, event.target);
      if (!hit) return hide();
      if (handle?.block === hit.block) return;
      const rect = hit.block.getBoundingClientRect();
      const left = rect.left - (hit.start.nodeAfter?.type.name === "listItem" ? 48 : 24);
      setHandle({ ...hit, left, top: rect.top });
    };
    const changed = () => {
      if (!view.editable || !view.state.selection.empty || handle?.start.doc !== view.state.doc) reset();
    };

    // Own only drags that started at this external grip. Native selection,
    // image and uploaded-file drops must still reach their existing handlers.
    const drop = (event: globalThis.DragEvent) => {
      if (!dragging.current || !handle || !marker.current) return;
      event.stopPropagation();
      event.preventDefault();
      marker.current.hidden = true;
      const hit = event.target instanceof Element && blockAtElement(view, event.target, handle.start);
      const commit = event.type === "drop";
      if (commit) reset();
      if (!hit || hit.start.doc !== handle.start.doc || hit.start.pos === handle.start.pos) return;
      const rect = hit.block.getBoundingClientRect();
      const after = event.clientY > rect.top + rect.height / 2;
      const target = hit.start.pos + (after ? hit.start.nodeAfter!.nodeSize : 0);
      if (target === handle.start.pos || target === handle.start.pos + handle.start.nodeAfter!.nodeSize) return;
      if (commit) {
        const tr = moveBlock(view.state, handle.start.pos, target);
        if (tr) view.dispatch(tr);
        return;
      }
      if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
      Object.assign(marker.current.style, {
        left: `${rect.left}px`, width: `${rect.width}px`, top: `${after ? rect.bottom : rect.top}px`,
      });
      marker.current.hidden = false;
    };

    editor.on("transaction", changed);
    doc.addEventListener("pointermove", hover);
    doc.addEventListener("scroll", hide, true);
    doc.addEventListener("dragover", drop, true);
    doc.addEventListener("drop", drop, true);
    window.addEventListener("blur", reset);
    window.addEventListener("resize", reset);
    return () => {
      editor.off("transaction", changed);
      doc.removeEventListener("pointermove", hover);
      doc.removeEventListener("scroll", hide, true);
      doc.removeEventListener("dragover", drop, true);
      doc.removeEventListener("drop", drop, true);
      window.removeEventListener("blur", reset);
      window.removeEventListener("resize", reset);
    };
  }, [editor, handle, open]);

  if (!handle || editor.isDestroyed) return null;
  const { start } = handle;
  const end = start.pos + start.nodeAfter!.nodeSize;
  const next = start.doc.resolve(end).nodeAfter;
  const apply = (target: number | "duplicate" | "delete") => {
    if (!editor.isEditable || editor.state.doc !== start.doc) return;
    const tr = typeof target === "number" ? moveBlock(editor.state, start.pos, target) : editBlock(editor.state, start.pos, target);
    if (tr) {
      editor.view.dispatch(tr);
      editor.view.focus();
    }
    setOpen(false);
    setHandle(null);
  };
  const format = (level: typeof EDITOR_HEADING_LEVELS[number] | 0) => {
    if (!editor.isEditable || editor.state.doc !== start.doc || start.depth !== 0) return;
    const chain = editor.chain().focus().setTextSelection(start.pos + 1);
    if (level) chain.setHeading({ level }).run();
    else chain.setParagraph().run();
    setOpen(false);
    setHandle(null);
  };
  const onDragStart = (event: DragEvent<HTMLButtonElement>) => {
    pressed.current = false;
    dragging.current = true;
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-edgeever-block", "move");
  };

  return createPortal(<>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          ref={button}
          type="button"
          aria-label={t("editorToolbar.blockActions")}
          className="fixed z-40 flex size-6 cursor-grab items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground active:cursor-grabbing"
          style={{ top: handle.top, left: handle.left }}
          data-editor-block-handle
          draggable={start.parent.childCount > 1}
          onPointerDown={event => { pressed.current = event.button === 0; }}
          onPointerUp={() => { pressed.current = false; }}
          onPointerCancel={() => { pressed.current = false; }}
          onDragStart={onDragStart}
          onDragEnd={() => { dragging.current = false; setHandle(null); }}
        >
          <GripVertical className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent className="p-1" onCloseAutoFocus={(event) => event.preventDefault()}>
        <button type="button" className={actionClass}
          disabled={!start.nodeBefore} onClick={() => apply(start.pos - start.nodeBefore!.nodeSize)}>
          <ArrowUp className="size-4" />{t("structuredTable.views.moveUp")}
        </button>
        <button type="button" className={actionClass}
          disabled={!next} onClick={() => apply(end + next!.nodeSize)}>
          <ArrowDown className="size-4" />{t("structuredTable.views.moveDown")}
        </button>
        <button type="button" className={actionClass} onClick={() => apply("duplicate")}>
          <CopyPlus className="size-4" />{t("editorToolbar.duplicateBlock")}
        </button>
        <button type="button" className={actionClass} disabled={start.parent.childCount < 2} onClick={() => apply("delete")}>
          <Trash2 className="size-4" />{t("common.delete")}
        </button>
        {start.depth === 0 && (
          <div className="mt-1 border-t pt-1" role="group" aria-label={t("editorToolbar.blockStyle")}>
            <button type="button" className={actionClass} onClick={() => format(0)}>{t("editorToolbar.paragraph")}</button>
            {EDITOR_HEADING_LEVELS.map(level => (
              <button key={level} type="button" className={actionClass} onClick={() => format(level)}>
                {t(`editorToolbar.heading${level}`)}
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
    <div ref={marker} hidden className="pointer-events-none fixed z-50 h-0.5 rounded bg-foreground" />
  </>, handle.block.ownerDocument.body);
}
