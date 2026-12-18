import type { Notebook } from "@edgeever/shared/mobile-native";

export const ALL_NOTES_DIRECTORY_ID = "all";
export const DRAWER_WIDTH_RATIO = 0.84;
export const DRAWER_MIN_WIDTH = 260;
export const DRAWER_MAX_WIDTH = 380;
export const DRAWER_SWIPE_DISTANCE_RATIO = 0.28;
export const DRAWER_SWIPE_VELOCITY_THRESHOLD = 500;
export const DRAWER_SWIPE_MIN_DISTANCE = 20;

export type NotebookDirectoryIndex = {
  byId: Map<string, Notebook>;
  childrenByParentId: Map<string | null, Notebook[]>;
};

const compareDirectoryNotebooks = (left: Notebook, right: Notebook) =>
  left.sortOrder - right.sortOrder || left.name.localeCompare(right.name, "zh-CN") || left.id.localeCompare(right.id);

export const resolveNotebookDrawerWidth = (screenWidth: number): number => {
  if (!Number.isFinite(screenWidth) || screenWidth <= 0) {
    return 320;
  }
  const scaled = Math.round(screenWidth * DRAWER_WIDTH_RATIO);
  if (screenWidth < DRAWER_MIN_WIDTH) {
    return Math.max(200, scaled);
  }
  return Math.min(DRAWER_MAX_WIDTH, Math.max(DRAWER_MIN_WIDTH, scaled));
};

export const shouldOpenDrawerOnSwipeEnd = (
  translationX: number,
  velocityX: number,
  drawerWidth: number,
): boolean =>
  translationX >= drawerWidth * DRAWER_SWIPE_DISTANCE_RATIO
  || (translationX >= DRAWER_SWIPE_MIN_DISTANCE && velocityX >= DRAWER_SWIPE_VELOCITY_THRESHOLD);

export const shouldCloseDrawerOnSwipeEnd = (
  translationX: number,
  velocityX: number,
  drawerWidth: number,
): boolean =>
  translationX <= -(drawerWidth * DRAWER_SWIPE_DISTANCE_RATIO)
  || (translationX <= -DRAWER_SWIPE_MIN_DISTANCE && velocityX <= -DRAWER_SWIPE_VELOCITY_THRESHOLD);

export const buildNotebookDirectoryIndex = (notebooks: ReadonlyArray<Notebook>): NotebookDirectoryIndex => {
  const byId = new Map(notebooks.map((notebook) => [notebook.id, notebook]));
  const childrenByParentId = new Map<string | null, Notebook[]>();

  for (const notebook of notebooks) {
    const parentId = notebook.parentId && notebook.parentId !== notebook.id && byId.has(notebook.parentId)
      ? notebook.parentId
      : null;
    const siblings = childrenByParentId.get(parentId) ?? [];
    siblings.push(notebook);
    childrenByParentId.set(parentId, siblings);
  }

  for (const siblings of childrenByParentId.values()) {
    siblings.sort(compareDirectoryNotebooks);
  }

  return { byId, childrenByParentId };
};

export const getDirectoryChildren = (
  index: NotebookDirectoryIndex,
  parentId: string | null,
): Notebook[] => index.childrenByParentId.get(parentId) ?? [];

export const getNotebookDirectChildCount = (
  index: NotebookDirectoryIndex,
  notebookId: string,
): number => (index.childrenByParentId.get(notebookId)?.length ?? 0);

export const resolveInitialDirectoryParentId = (
  notebooks: ReadonlyArray<Notebook>,
  activeNotebookId: string,
): string | null => {
  if (!activeNotebookId || activeNotebookId === ALL_NOTES_DIRECTORY_ID) {
    return null;
  }
  const index = buildNotebookDirectoryIndex(notebooks);
  const active = index.byId.get(activeNotebookId);
  if (!active) {
    return null;
  }
  if (getNotebookDirectChildCount(index, active.id) > 0) {
    return active.id;
  }
  return active.parentId && active.parentId !== active.id && index.byId.has(active.parentId)
    ? active.parentId
    : null;
};

export const getDirectoryParentIdUp = (
  notebooks: ReadonlyArray<Notebook>,
  currentParentId: string | null,
): string | null => {
  if (!currentParentId) {
    return null;
  }
  const index = buildNotebookDirectoryIndex(notebooks);
  const current = index.byId.get(currentParentId);
  if (!current || !current.parentId || current.parentId === current.id || !index.byId.has(current.parentId)) {
    return null;
  }
  return current.parentId;
};

export const getDirectoryBreadcrumbs = (
  notebooks: ReadonlyArray<Notebook>,
  currentParentId: string | null,
): Notebook[] => {
  if (!currentParentId) {
    return [];
  }
  const index = buildNotebookDirectoryIndex(notebooks);
  const trail: Notebook[] = [];
  const visited = new Set<string>();
  let cursorId: string | null = currentParentId;

  while (cursorId && !visited.has(cursorId)) {
    const node = index.byId.get(cursorId);
    if (!node) {
      break;
    }
    visited.add(cursorId);
    trail.push(node);
    cursorId = node.parentId && index.byId.has(node.parentId) ? node.parentId : null;
  }

  trail.reverse();
  return trail;
};

export const getNotebookAncestorPathLabel = (
  notebooks: ReadonlyArray<Notebook>,
  notebookId: string,
): string => {
  const index = buildNotebookDirectoryIndex(notebooks);
  const target = index.byId.get(notebookId);
  if (!target?.parentId) {
    return "";
  }
  return getDirectoryBreadcrumbs(notebooks, target.parentId)
    .map((ancestor) => ancestor.name)
    .join(" / ");
};

export const folderContainsNotebook = (
  notebooks: ReadonlyArray<Notebook>,
  folderId: string,
  targetNotebookId: string,
): boolean => {
  if (!targetNotebookId || targetNotebookId === ALL_NOTES_DIRECTORY_ID || folderId === targetNotebookId) {
    return false;
  }
  const index = buildNotebookDirectoryIndex(notebooks);
  const visited = new Set<string>();
  let cursorId: string | null = index.byId.get(targetNotebookId)?.parentId ?? null;

  while (cursorId && !visited.has(cursorId)) {
    if (cursorId === folderId) {
      return true;
    }
    visited.add(cursorId);
    cursorId = index.byId.get(cursorId)?.parentId ?? null;
  }

  return false;
};
