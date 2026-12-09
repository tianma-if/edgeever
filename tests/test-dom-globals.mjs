// Shared bun-test preload: install a minimal DOM before any test file loads.
//
// react-dom and the Radix packages capture DOM capabilities once, when the
// module first loads (react-dom evaluates `isEventSupported("input")` into a
// module constant, Radix picks
// `Boolean(globalThis?.document) ? React.useLayoutEffect : noop`). Test
// files import react-dom statically, so whichever file bun evaluates first
// decides those constants for the whole `bun test` process; without globals
// React permanently disables its change-event dispatch and every Radix
// layout effect becomes a noop for every later file.
//
// The globals are only installed when absent, so test files that install
// their own window (linkedom or plain-object stubs) keep working unchanged.
import { parseHTML } from "linkedom";

if (globalThis.window === undefined && globalThis.document === undefined) {
  const { window } = parseHTML("<!DOCTYPE html><html><head></head><body></body></html>");
  // React feature-detects `isEventSupported("input")` via
  // `"oninput" in document`; linkedom documents define no on* properties, so
  // predefine one or React still falls back to its legacy change polyfill
  // and controlled-input onChange never fires.
  Object.defineProperty(window.document, "oninput", { value: null, configurable: true });
  globalThis.window = window;
  globalThis.document = window.document;
}
