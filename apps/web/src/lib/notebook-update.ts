import type { NotebookUpdateInput } from "@edgeever/shared";

export const notebookUpdateFromPayload = (payload: Record<string, unknown>): NotebookUpdateInput => ({
  name: typeof payload.name === "string" ? payload.name : undefined,
  parentId: Object.prototype.hasOwnProperty.call(payload, "parentId") ? (typeof payload.parentId === "string" ? payload.parentId : null) : undefined,
  sortOrder: typeof payload.sortOrder === "number" ? payload.sortOrder : undefined,
  icon: payload.icon === null || typeof payload.icon === "string" ? payload.icon : undefined,
  color: payload.color === null || typeof payload.color === "string" ? payload.color : undefined,
  textColor: payload.textColor === null || typeof payload.textColor === "string" ? payload.textColor : undefined,
  iconInverted: typeof payload.iconInverted === "boolean" ? payload.iconInverted : undefined,
  rowInverted: typeof payload.rowInverted === "boolean" ? payload.rowInverted : undefined,
  hiddenFromAllNotes: typeof payload.hiddenFromAllNotes === "boolean" ? payload.hiddenFromAllNotes : undefined,
  isBold: typeof payload.isBold === "boolean" ? payload.isBold : undefined,
  colorTarget: payload.colorTarget === "icon" || payload.colorTarget === "name" || payload.colorTarget === "both" ? payload.colorTarget : undefined,
});
