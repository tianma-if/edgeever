import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Plus } from "lucide-react";
import type { Editor } from "@tiptap/react";
import { useTranslation } from "react-i18next";
import { insertAtTableEdge, tableEdges, type TableEdge } from "@/lib/editor-table-edges";

type Overlay = { table: HTMLTableElement; edges: TableEdge[] };

export function EditorTableEdgeControls({ editor }: { editor: Editor }) {
  const { t } = useTranslation();
  const [overlay, setOverlay] = useState<Overlay | null>(null);

  useEffect(() => {
    if (editor.isDestroyed) return;
    const dom = editor.view.dom;
    const viewport = dom.closest(".edgeever-editor");
    const owner = dom.ownerDocument;
    let active: HTMLTableElement | null = null;
    let frame = 0;

    const hide = () => {
      if (!active) return;
      active = null;
      resize.disconnect();
      setOverlay(null);
    };
    const measure = () => {
      frame = 0;
      if (!active || !dom.contains(active) || editor.isDestroyed || !editor.isEditable) return hide();
      const wrapper = active.closest(".tableWrapper") ?? active;
      const bounds = wrapper.getBoundingClientRect();
      const pane = viewport?.getBoundingClientRect();
      const clip = {
        left: Math.max(0, bounds.left, pane?.left ?? 0),
        right: Math.min(window.innerWidth, bounds.right, pane?.right ?? Infinity),
        top: Math.max(0, bounds.top, pane?.top ?? 0),
        bottom: Math.min(window.innerHeight, bounds.bottom, pane?.bottom ?? Infinity),
      };
      const columns = active.querySelectorAll(":scope > colgroup > col");
      const edges = tableEdges(active.getBoundingClientRect(), clip, active.rows, columns);
      // Keep the controls inside this editor pane when its gutter is narrow.
      const visible = edges.filter(edge => edge.axis === "row"
        ? edge.x >= (pane?.left ?? 0) + 21 && edge.y >= (pane?.top ?? 0) + 9 && edge.y <= (pane?.bottom ?? window.innerHeight) - 9
        : edge.y >= (pane?.top ?? 0) + 21);
      setOverlay({ table: active, edges: visible });
    };
    const schedule = () => {
      if (active && !frame) frame = window.requestAnimationFrame(measure);
    };
    const resize = new ResizeObserver(schedule);
    const move = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || (!active && !dom.contains(event.target))) return;
      if (event.pointerType !== "mouse" || editor.isDestroyed || !editor.isEditable) return hide();
      if (event.target.closest("[data-table-edge]")) return;
      if (event.buttons) return hide();
      const table = event.target.closest("table");
      if (table && dom.contains(table) && table.isContentEditable) {
        if (active !== table) {
          active = table;
          resize.disconnect();
          resize.observe(table);
          if (viewport) resize.observe(viewport);
          schedule();
        }
        return;
      }
      if (!active) return;
      // Keep the controls mounted across the small gap between a cell and its handle.
      const bounds = (active.closest(".tableWrapper") ?? active).getBoundingClientRect();
      if (event.clientX < bounds.left - 24 || event.clientX > bounds.right + 4
        || event.clientY < bounds.top - 24 || event.clientY > bounds.bottom + 4) hide();
    };
    owner.addEventListener("pointermove", move);
    owner.addEventListener("scroll", schedule, true);
    window.addEventListener("resize", schedule);
    window.addEventListener("blur", hide);
    editor.on("update", hide);
    return () => {
      resize.disconnect();
      window.cancelAnimationFrame(frame);
      owner.removeEventListener("pointermove", move);
      owner.removeEventListener("scroll", schedule, true);
      window.removeEventListener("resize", schedule);
      window.removeEventListener("blur", hide);
      editor.off("update", hide);
    };
  }, [editor]);

  if (!overlay) return null;
  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-20 print:hidden">
      {overlay.edges.map(edge => {
        const row = edge.axis === "row";
        const label = row
          ? t(edge.index === 0 ? "structuredTable.rowMenu.insertAbove" : "structuredTable.rowMenu.insertBelow")
          : t(edge.index === 0 ? "structuredTable.columnMenu.insertLeft" : "structuredTable.columnMenu.insertRight");
        return (
          <div className="group absolute" key={`${edge.axis}-${edge.index}`} style={{ left: edge.x, top: edge.y }}>
            <button
              type="button"
              data-table-edge={edge.axis}
              aria-label={label}
              className="pointer-events-auto absolute flex size-[18px] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-background hover:bg-foreground focus-visible:bg-foreground"
              style={row ? { left: -12, top: 0 } : { left: 0, top: -12 }}
              onMouseDown={event => event.preventDefault()}
              onClick={() => {
                if (!editor.isDestroyed && editor.isEditable && insertAtTableEdge(editor.view, overlay.table, edge)) {
                  editor.view.focus();
                }
              }}
            >
              <span className="size-1.5 rounded-full bg-muted-foreground group-hover:hidden group-focus-within:hidden" />
              <Plus className="hidden size-3.5 group-hover:block group-focus-within:block" />
            </button>
            <span
              className="absolute hidden bg-foreground group-hover:block group-focus-within:block"
              style={row ? { width: edge.length, height: 2, top: -1 } : { width: 2, height: edge.length, left: -1 }}
            />
          </div>
        );
      })}
    </div>,
    overlay.table.ownerDocument.body,
  );
}
