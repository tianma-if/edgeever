import { useCallback, useEffect, useRef, useState } from "react";
import type { Dispatch, MutableRefObject, RefObject, SetStateAction } from "react";
import { PencilBrush, Textbox, type FabricObject } from "fabric";
import { withFontDeadline } from "@edgeever/shared/font-loader";
import type { PosterDocument, PosterElement } from "@edgeever/shared";
import { createClientUuid } from "@/lib/client-id";
import type { createFontLoadState } from "@/lib/font-load-state";
import { loadPosterFont } from "@/lib/poster-design/fonts";
import {
  ActiveSelection,
  Canvas,
  makePosterGradient,
  posterElementFromObject,
  posterObject,
  shouldSplitPosterTextByGrapheme,
} from "@/lib/poster-canvas";
import { posterImageSlot, posterPrimitiveFromObject } from "@/lib/poster-design/templates";
import { posterImageReplacementTarget } from "@/lib/poster-image-replacement";
import { syncPosterCopyFromElements } from "./poster-document-ops";

type FontLoadState = ReturnType<typeof createFontLoadState>;
type PosterToolMode = "select" | "hand" | "draw";
type RightTab = "properties" | "layers" | "canvas";

export type PosterCanvasControllerOptions = {
  canvasHost: RefObject<HTMLDivElement | null>;
  viewport: RefObject<HTMLDivElement | null>;
  document: PosterDocument;
  currentRef: MutableRefObject<{ title: string; document: PosterDocument; tagsText: string }>;
  selectedRef: MutableRefObject<string[]>;
  setSelectedIds: Dispatch<SetStateAction<string[]>>;
  actionsRef: MutableRefObject<{
    commit: (next: PosterDocument, redraw?: boolean) => void;
    add: (element: PosterElement) => void;
  }>;
  requestImageUploadRef: MutableRefObject<(id?: string) => void>;
  readResource: (id: string) => Promise<Blob>;
  fontLoadState: FontLoadState;
  canvasRevision: number;
  readOnly: boolean;
  busy: boolean;
  tool: PosterToolMode;
  setTool: Dispatch<SetStateAction<PosterToolMode>>;
  spaceHeld: boolean;
  brushColor: string;
  brushWidth: number;
  snap: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  setRightTab: Dispatch<SetStateAction<RightTab>>;
  setError: Dispatch<SetStateAction<string | null>>;
  canvasAriaLabel: string;
  drawingName: string;
  defaultErrorText: string;
};

export function usePosterCanvasController({
  canvasHost,
  viewport,
  document,
  currentRef,
  selectedRef,
  setSelectedIds,
  actionsRef,
  requestImageUploadRef,
  readResource,
  fontLoadState,
  canvasRevision,
  readOnly,
  busy,
  tool,
  setTool,
  spaceHeld,
  brushColor,
  brushWidth,
  snap,
  leftOpen,
  rightOpen,
  setRightTab,
  setError,
  canvasAriaLabel,
  drawingName,
  defaultErrorText,
}: PosterCanvasControllerOptions) {
  const [canvasReady, setCanvasReady] = useState(false);
  const [zoom, setZoom] = useState(0.4);
  const [fitZoom, setFitZoom] = useState(0.4);
  const [autoFit, setAutoFit] = useState(true);
  const [guides, setGuides] = useState<{ x?: number; y?: number }>({});

  const canvasRef = useRef<Canvas | null>(null);
  const objectsRef = useRef<FabricObject[]>([]);
  const selectionSyncRef = useRef(false);
  const optionsRef = useRef({ zoom, snap, readOnly, busy, tool, spaceHeld });
  optionsRef.current = { zoom, snap, readOnly, busy, tool, spaceHeld };
  const labelsRef = useRef({ canvasAriaLabel, drawingName, defaultErrorText });
  labelsRef.current = { canvasAriaLabel, drawingName, defaultErrorText };

  const syncSelection = useCallback(
    (ids: string[]) => {
      setSelectedIds(ids);
      selectedRef.current = ids;
      const instance = canvasRef.current;
      if (!instance) return;
      selectionSyncRef.current = true;
      instance.discardActiveObject();
      const objects = objectsRef.current.filter((_, index) =>
        ids.includes(currentRef.current.document.elements[index]?.id),
      );
      if (objects.length === 1) instance.setActiveObject(objects[0]);
      else if (objects.length > 1) {
        instance.setActiveObject(new ActiveSelection(objects, { canvas: instance }));
      }
      instance.requestRenderAll();
      setSelectedIds(ids);
      selectedRef.current = ids;
      selectionSyncRef.current = false;
    },
    [currentRef, selectedRef, setSelectedIds],
  );

  const exitActiveTextEditing = useCallback(() => {
    const editing = canvasRef.current?.getActiveObject();
    if (
      editing &&
      "exitEditing" in editing &&
      typeof editing.exitEditing === "function"
    ) {
      editing.exitEditing();
    }
  }, []);

  const isEditingCanvasText = useCallback(() => {
    const activeObj = canvasRef.current?.getActiveObject();
    return activeObj instanceof Textbox && activeObj.isEditing;
  }, []);

  useEffect(() => {
    if (!canvasHost.current) return;
    // Fabric owns this subtree. React must not manage a canvas that Fabric wraps and moves.
    const node = window.document.createElement("canvas");
    node.setAttribute("aria-label", labelsRef.current.canvasAriaLabel);
    canvasHost.current.appendChild(node);
    const instance = new Canvas(node, {
      preserveObjectStacking: true,
      selection: true,
      selectionKey: ["shiftKey", "ctrlKey", "metaKey"],
    });
    canvasRef.current = instance;

    const pick = () => {
      if (selectionSyncRef.current) return;
      const ids = instance
        .getActiveObjects()
        .map(
          (object) =>
            currentRef.current.document.elements[objectsRef.current.indexOf(object)]
              ?.id,
        )
        .filter((id): id is string => Boolean(id));
      if (ids.length === 1) {
        const groupId = currentRef.current.document.elements.find(
          (element) => element.id === ids[0],
        )?.groupId;
        if (groupId) {
          syncSelection(
            currentRef.current.document.elements
              .filter((element) => element.groupId === groupId && !element.locked)
              .map((element) => element.id),
          );
          setRightTab("properties");
          return;
        }
      }
      selectedRef.current = ids;
      setSelectedIds(ids);
      if (ids.length) setRightTab("properties");
    };

    instance.on("mouse:dblclick", (event) => {
      const state = optionsRef.current;
      if (state.readOnly || state.busy || state.tool !== "select" || state.spaceHeld) {
        return;
      }
      const value = currentRef.current.document;
      // Semantic groups use ActiveSelection for moving the card together. Resolve
      // the actual text under the pointer before entering Fabric's editing mode.
      const candidates =
        event.target instanceof ActiveSelection
          ? [...event.target.getObjects()].reverse()
          : event.target
            ? [event.target]
            : [];
      const textObject = candidates.find((object): object is Textbox => {
        const element = value.elements[objectsRef.current.indexOf(object)];
        return (
          object instanceof Textbox &&
          element?.type === "text" &&
          !element.locked &&
          element.visible !== false &&
          object.containsPoint(event.scenePoint)
        );
      });
      if (textObject) {
        if (!textObject.isEditing) {
          const element = value.elements[objectsRef.current.indexOf(textObject)];
          syncSelection([element.id]);
          textObject.enterEditing(event.e);
          const cursor = textObject.getSelectionStartFromPointer(event.e);
          textObject.setSelectionStart(cursor);
          textObject.setSelectionEnd(cursor);
          textObject.hiddenTextarea?.focus();
          instance.requestRenderAll();
        }
        return;
      }
      const targetId = value.elements[objectsRef.current.indexOf(event.target!)]?.id;
      const target = posterImageReplacementTarget(
        value,
        targetId,
        event.scenePoint,
        posterImageSlot(value),
      );
      if (target) requestImageUploadRef.current(target.id);
    });

    instance.on("selection:created", pick);
    instance.on("selection:updated", pick);
    instance.on("selection:cleared", pick);

    const changed = () => {
      if (optionsRef.current.readOnly) return;
      const value = currentRef.current.document;
      const elements = value.elements.map((element, index) =>
        objectsRef.current[index]
          ? posterElementFromObject(element, objectsRef.current[index])
          : element,
      );
      const copy = syncPosterCopyFromElements(value, elements);
      actionsRef.current.commit({ ...value, elements, copy }, false);
    };
    instance.on("object:modified", changed);
    instance.on("text:editing:exited", changed);

    instance.on("text:changed", ({ target }) => {
      if (!(target instanceof Textbox)) return;
      const text = target.text;
      const nextSplitByGrapheme = shouldSplitPosterTextByGrapheme(text);
      if (target.splitByGrapheme !== nextSplitByGrapheme) {
        target.set({ splitByGrapheme: nextSplitByGrapheme });
        target.initDimensions();
        target.setCoords();
        target.dirty = true;
        instance.requestRenderAll();
      }
      const family = target.fontFamily;
      const refresh = () => {
        if (
          canvasRef.current !== instance ||
          target.text !== text ||
          target.fontFamily !== family
        ) {
          return;
        }
        target.initDimensions();
        target.setCoords();
        target.dirty = true;
        instance.requestRenderAll();
      };
      const pending = loadPosterFont(family, text, { deadline: false });
      void fontLoadState
        .run(() => withFontDeadline(pending), { pending, onReady: refresh })
        .then(refresh)
        .catch(() => {
          /* The banner exposes fallback and retry. */
        });
    });

    instance.on("object:moving", ({ target }) => {
      if (!target || !optionsRef.current.snap || target instanceof ActiveSelection) {
        return;
      }
      const value = currentRef.current.document;
      const threshold = 6 / optionsRef.current.zoom;
      const bounds = target.getBoundingRect();
      const axes = {
        x: [0, value.width / 2, value.width],
        y: [0, value.height / 2, value.height],
      };
      for (const object of objectsRef.current) {
        if (object !== target && object.visible) {
          const other = object.getBoundingRect();
          axes.x.push(
            other.left,
            other.left + other.width / 2,
            other.left + other.width,
          );
          axes.y.push(
            other.top,
            other.top + other.height / 2,
            other.top + other.height,
          );
        }
      }
      const found: { x?: number; y?: number } = {};
      for (const axis of ["x", "y"] as const) {
        const start = axis === "x" ? bounds.left : bounds.top;
        const size = axis === "x" ? bounds.width : bounds.height;
        let best = threshold;
        let delta = 0;
        for (const anchor of [start, start + size / 2, start + size]) {
          for (const guide of axes[axis]) {
            if (Math.abs(guide - anchor) < best) {
              best = Math.abs(guide - anchor);
              found[axis] = guide;
              delta = guide - anchor;
            }
          }
        }
        if (found[axis] !== undefined) {
          target.set(
            axis === "x" ? "left" : "top",
            (axis === "x" ? target.left : target.top) + delta,
          );
        }
      }
      setGuides(found);
    });

    instance.on("mouse:up", () => setGuides({}));

    instance.on("path:created", ({ path }) => {
      const element = posterPrimitiveFromObject(path, 0);
      if (!element) return;
      actionsRef.current.add({
        ...element,
        id: createClientUuid(),
        name: labelsRef.current.drawingName,
      });
      setTool("draw");
      syncSelection([]);
    });

    return () => {
      canvasRef.current = null;
      const wrapper = instance.wrapperEl;
      void instance.dispose().then(() => {
        node.remove();
        wrapper.remove();
      });
    };
  }, [
    actionsRef,
    canvasHost,
    currentRef,
    fontLoadState,
    requestImageUploadRef,
    selectedRef,
    setRightTab,
    setSelectedIds,
    setTool,
    syncSelection,
  ]);

  useEffect(() => {
    const instance = canvasRef.current;
    if (!instance) return;
    let cancelled = false;
    setCanvasReady(false);
    const value = currentRef.current.document;
    const ids = [...selectedRef.current];
    const fonts = Promise.all(
      value.elements
        .filter((element) => element.type === "text")
        .map((element) =>
          loadPosterFont(element.fontFamily, element.text, { deadline: false }),
        ),
    );
    void fontLoadState
      .run(() => withFontDeadline(fonts), {
        pending: fonts,
        onReady: () => {
          if (cancelled) return;
          // Restore metrics in place without replacing edits, selection or undo history.
          for (const [index, object] of objectsRef.current.entries()) {
            const element = currentRef.current.document.elements[index];
            if (object instanceof Textbox && element?.type === "text") {
              object.set({ width: element.width });
              object.initDimensions();
              object.setCoords();
              object.dirty = true;
            }
          }
          instance.requestRenderAll();
        },
      })
      .catch(() => {
        /* Keep the fallback visible while the original operation finishes. */
      })
      .then(() =>
        cancelled
          ? []
          : Promise.all(
              value.elements.map((element) =>
                posterObject(element, readResource, true),
              ),
            ),
      )
      .then((objects) => {
        if (cancelled) return;
        instance.discardActiveObject();
        instance.clear();
        instance.backgroundColor = value.backgroundGradient
          ? makePosterGradient(value.backgroundGradient, value.width, value.height)
          : value.background;
        objectsRef.current = objects;
        for (let index = 0; index < objects.length; index++) {
          const element = value.elements[index];
          const object = objects[index];
          object.set({
            selectable: !readOnly && !element.locked && element.visible !== false,
            evented: !readOnly && !element.locked && element.visible !== false,
            hasControls: !readOnly && !element.locked,
            lockMovementX: Boolean(element.locked),
            lockMovementY: Boolean(element.locked),
          });
          if (object instanceof Textbox) {
            object.editable = !readOnly && !element.locked;
          }
          instance.add(object);
        }
        syncSelection(
          ids.filter((id) =>
            value.elements.some((element) => element.id === id && !element.locked),
          ),
        );
        instance.requestRenderAll();
        setCanvasReady(true);
      })
      .catch((caught) => {
        if (!cancelled) {
          setError(
            caught instanceof Error
              ? caught.message
              : labelsRef.current.defaultErrorText,
          );
        }
      });
    return () => {
      cancelled = true;
      fontLoadState.reset();
    };
  }, [
    canvasRevision,
    currentRef,
    fontLoadState,
    readOnly,
    readResource,
    selectedRef,
    setError,
    syncSelection,
  ]);

  useEffect(() => {
    const instance = canvasRef.current;
    if (!instance) return;
    instance.setDimensions({
      width: document.width * zoom,
      height: document.height * zoom,
    });
    instance.setViewportTransform([zoom, 0, 0, zoom, 0, 0]);
    instance.requestRenderAll();
  }, [zoom, document.width, document.height, canvasReady]);

  useEffect(() => {
    const host = viewport.current;
    if (!host) return;
    const fit = () => {
      const next = Math.max(
        0.1,
        Math.min(
          1,
          (host.clientWidth - 112) / document.width,
          (host.clientHeight - 112) / document.height,
        ),
      );
      setFitZoom(next);
      if (autoFit) setZoom(next);
    };
    const observer = new ResizeObserver(fit);
    observer.observe(host);
    fit();
    return () => observer.disconnect();
  }, [document.width, document.height, autoFit, leftOpen, rightOpen, viewport]);

  useEffect(() => {
    const instance = canvasRef.current;
    if (!instance) return;
    const hand = tool === "hand" || spaceHeld;
    instance.isDrawingMode = tool === "draw" && !readOnly && !busy;
    instance.selection = !hand && tool === "select" && !readOnly && !busy;
    instance.skipTargetFind = hand || readOnly || busy;
    instance.defaultCursor = hand ? "grab" : "default";
    instance.hoverCursor = hand ? "grab" : "move";
    if (instance.isDrawingMode) {
      const brush = new PencilBrush(instance);
      brush.color = brushColor;
      brush.width = brushWidth;
      instance.freeDrawingBrush = brush;
    }
  }, [tool, spaceHeld, readOnly, busy, brushColor, brushWidth, canvasReady]);

  useEffect(() => {
    const host = viewport.current;
    if (!host) return;
    const wheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      setAutoFit(false);
      setZoom((value) =>
        Math.max(0.1, Math.min(2, value * Math.exp(-event.deltaY * 0.002))),
      );
    };
    host.addEventListener("wheel", wheel, { passive: false });
    return () => host.removeEventListener("wheel", wheel);
  }, [viewport]);

  return {
    canvasRef,
    canvasReady,
    zoom,
    setZoom,
    fitZoom,
    setAutoFit,
    guides,
    syncSelection,
    exitActiveTextEditing,
    isEditingCanvasText,
  };
}
