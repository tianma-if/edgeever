import { createContext } from "react";

// Nested media viewers must stay inside the owning dialog's focus boundary.
// Outside a dialog each viewer uses its normal document.body portal.
export const PreviewPortalContext = createContext<HTMLElement | null>(null);
