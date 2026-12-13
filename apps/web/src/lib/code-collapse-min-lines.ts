import { createContext } from "react";
import { DEFAULT_NOTE_PROSE_CODE_COLLAPSE_MIN_LINES } from "@edgeever/shared";

// How many source lines a code block needs before it offers the collapse control.
// The editor and public share pages mount a provider; without one the account
// default applies, which is what a node view created outside them should get.
export const CodeCollapseMinLinesContext = createContext<number>(
  DEFAULT_NOTE_PROSE_CODE_COLLAPSE_MIN_LINES,
);
