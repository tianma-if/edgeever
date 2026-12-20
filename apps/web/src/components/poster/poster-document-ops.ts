import type { PosterDocument, PosterElement } from "@edgeever/shared";
import { createClientUuid } from "@/lib/client-id";
import { posterCopy } from "@/lib/poster-design/templates";
import type { PosterAlign } from "./PosterInspector";

export type PosterTextPreset = "heading" | "subtitle" | "body" | "badge";

export function syncPosterCopyFromTextPatch(
  previous: PosterDocument,
  next: PosterDocument,
  ids: string[],
  allowLocked: boolean,
): PosterDocument {
  const copy = { ...posterCopy(next) };
  for (const role of ["title", "subtitle", "badge"] as const) {
    if (
      previous.elements.some(
        (element) =>
          ids.includes(element.id) &&
          element.role === role &&
          (!element.locked || allowLocked),
      )
    ) {
      copy[role] = next.elements
        .filter((element) => element.type === "text" && element.role === role)
        .map((element) =>
          element.type === "text" ? (element.sourceText ?? element.text) : "",
        )
        .join("\n");
    }
  }
  return { ...next, copy };
}

export function syncPosterCopyFromElements(
  previous: PosterDocument,
  elements: PosterElement[],
): PosterDocument["copy"] {
  const copy = { ...posterCopy({ ...previous, elements }) };
  for (const role of ["title", "subtitle", "badge"] as const) {
    if (
      elements.some(
        (element, index) =>
          element.type === "text" &&
          element.role === role &&
          previous.elements[index]?.type === "text" &&
          element.text !==
            (
              previous.elements[index] as Extract<
                PosterElement,
                { type: "text" }
              >
            ).text,
      )
    ) {
      copy[role] = elements
        .filter((element) => element.type === "text" && element.role === role)
        .map((element) =>
          element.type === "text" ? (element.sourceText ?? element.text) : "",
        )
        .join("\n");
    }
  }
  return copy;
}

export function patchPosterElements(
  value: PosterDocument,
  ids: string[],
  patch: Partial<PosterElement>,
  allowLocked = false,
): PosterDocument {
  const next: PosterDocument = {
    ...value,
    elements: value.elements.map((element) =>
      ids.includes(element.id) && (!element.locked || allowLocked)
        ? ({
            ...element,
            ...patch,
            ...("text" in patch && patch.text !== undefined
              ? { sourceText: patch.text }
              : {}),
          } as PosterElement)
        : element,
    ),
  };
  if ("text" in patch) {
    return syncPosterCopyFromTextPatch(value, next, ids, allowLocked);
  }
  return next;
}

export function duplicatePosterElements(
  value: PosterDocument,
  selectedIds: string[],
): { document: PosterDocument; copiedIds: string[] } {
  const groupIds = new Map<string, string>();
  const copies = value.elements
    .filter((element) => selectedIds.includes(element.id) && !element.locked)
    .map((element) => {
      if (element.groupId && !groupIds.has(element.groupId)) {
        groupIds.set(element.groupId, createClientUuid());
      }
      return {
        ...element,
        id: createClientUuid(),
        x: element.x + 24,
        y: element.y + 24,
        groupId: element.groupId ? groupIds.get(element.groupId) : undefined,
      };
    });
  return {
    document: { ...value, elements: [...value.elements, ...copies] },
    copiedIds: copies.map((element) => element.id),
  };
}

export function createPosterTextElement(
  value: PosterDocument,
  style: PosterTextPreset,
  label: string,
  zh: boolean,
): PosterElement {
  const size =
    style === "heading"
      ? Math.min(value.width * 0.13, value.height * 0.18)
      : style === "subtitle"
        ? 48
        : 32;
  return {
    id: createClientUuid(),
    name: label,
    type: "text",
    text: label,
    x: value.width * 0.12,
    y: value.height * 0.35,
    width: value.width * 0.76,
    height: size * 1.5,
    rotation: 0,
    opacity: 1,
    locked: false,
    fill: style === "badge" ? "#ffffff" : "#07130b",
    fontSize: Math.round(size),
    fontFamily: zh
      ? style === "heading"
        ? "思源黑体 Heavy"
        : "思源黑体"
      : "Inter",
    fontWeight: "normal",
    textAlign: "left",
    ...(style === "badge"
      ? {
          badge: {
            background: "#16a06e",
            padX: 0.6,
            padY: 0.35,
            radius: 0.5,
          },
        }
      : {}),
  };
}

export function createPosterShapeElement(
  value: PosterDocument,
  shape: string,
  label: string,
): PosterElement {
  const width = value.width * 0.3;
  const height = value.height * 0.15;
  const base = {
    id: createClientUuid(),
    name: label,
    x: value.width * 0.35,
    y: value.height * 0.4,
    width,
    height,
    rotation: 0,
    opacity: 1,
    locked: false,
    fill: "#16a06e",
  };
  if (["rect", "pill", "ellipse"].includes(shape)) {
    return {
      ...base,
      type: shape === "ellipse" ? "ellipse" : "rect",
      radius: shape === "pill" ? height / 2 : 0,
    };
  }
  const paths: Record<string, string> = {
    line: "M 0 0 L 200 0",
    arrow: "M 0 120 L 150 0 M 85 0 L 150 0 L 150 65",
    star: "M 100 0 L 124 70 L 200 72 L 140 118 L 160 192 L 100 148 L 40 192 L 60 118 L 0 72 L 76 70 Z",
    sparkle:
      "M 100 0 Q 100 100 200 100 Q 100 100 100 200 Q 100 100 0 100 Q 100 100 100 0 Z",
  };
  return {
    ...base,
    type: "path",
    path: paths[shape] ?? paths.star,
    height: shape === "line" ? 1 : width,
    ...(shape === "line" || shape === "arrow"
      ? { fill: "rgba(0,0,0,0)", stroke: "#16a06e", strokeWidth: 8 }
      : {}),
  };
}

export function alignPosterElements(
  value: PosterDocument,
  selectedIds: string[],
  direction: PosterAlign,
): PosterDocument | null {
  const chosen = value.elements.filter(
    (element) => selectedIds.includes(element.id) && !element.locked,
  );
  if (!chosen.length) return null;
  const bounds =
    chosen.length === 1
      ? { left: 0, right: value.width, top: 0, bottom: value.height }
      : {
          left: Math.min(...chosen.map((element) => element.x)),
          right: Math.max(...chosen.map((element) => element.x + element.width)),
          top: Math.min(...chosen.map((element) => element.y)),
          bottom: Math.max(
            ...chosen.map((element) => element.y + element.height),
          ),
        };
  return {
    ...value,
    elements: value.elements.map((element) =>
      !chosen.includes(element)
        ? element
        : {
            ...element,
            ...(direction === "left"
              ? { x: bounds.left }
              : direction === "right"
                ? { x: bounds.right - element.width }
                : direction === "center"
                  ? { x: (bounds.left + bounds.right - element.width) / 2 }
                  : direction === "top"
                    ? { y: bounds.top }
                    : direction === "bottom"
                      ? { y: bounds.bottom - element.height }
                      : {
                          y: (bounds.top + bounds.bottom - element.height) / 2,
                        }),
          },
    ),
  };
}

export function movePosterElementsLayer(
  value: PosterDocument,
  selectedIds: string[],
  front: boolean,
  oneStep = false,
): PosterDocument | null {
  const selectedElements = value.elements.filter(
    (element) => selectedIds.includes(element.id) && !element.locked,
  );
  const rest = value.elements.filter(
    (element) => !selectedElements.includes(element),
  );
  if (!selectedElements.length) return null;
  if (oneStep && selectedElements.length === 1) {
    const index = value.elements.indexOf(selectedElements[0]);
    rest.splice(
      Math.max(0, Math.min(rest.length, index + (front ? 1 : -1))),
      0,
      selectedElements[0],
    );
  } else if (front) {
    rest.push(...selectedElements);
  } else {
    rest.unshift(...selectedElements);
  }
  return { ...value, elements: rest };
}

export function nudgePosterElements(
  value: PosterDocument,
  selectedIds: string[],
  dx: number,
  dy: number,
): PosterDocument {
  return {
    ...value,
    elements: value.elements.map((element) =>
      !selectedIds.includes(element.id) || element.locked
        ? element
        : {
            ...element,
            x: element.x + dx,
            y: element.y + dy,
          },
    ),
  };
}
