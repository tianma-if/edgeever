import { createContext } from "react";

export type AllCodeBlocksCollapse = { collapsed: boolean };

// Only the share page mounts a provider; without one every block keeps its own state.
// The value is a fresh object per press, so blocks react to the press and not to a value.
export const AllCodeBlocksCollapseContext = createContext<AllCodeBlocksCollapse | null>(null);
