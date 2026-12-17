import { lazyWithRetry } from "./lazy-with-retry";

export const WorkspaceApp = lazyWithRetry(() => import("@/components/WorkspaceApp").then(module => ({ default: module.WorkspaceApp })));
export const EditorPane = lazyWithRetry(() => import("@/components/EditorPane").then(module => ({ default: module.EditorPane })));
export const NotebookPane = lazyWithRetry(() => import("@/components/NotebookPane").then(module => ({ default: module.NotebookPane })));
