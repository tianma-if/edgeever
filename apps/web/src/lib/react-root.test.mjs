import { describe, expect, test } from "bun:test";
import { beginAppBootstrap, getOrCreateReactRoot, isCurrentAppBootstrap } from "./react-root";

describe("react root HMR reuse", () => {
  test("reuses the existing root for the same container across module reloads", () => {
    const container = /** @type {Element} */ (/** @type {unknown} */ ({ id: "root" }));
    const created = [];
    const fakeCreateRoot = (target, options) => {
      const root = { target, options, render() {}, unmount() {} };
      created.push(root);
      return root;
    };

    const first = getOrCreateReactRoot(container, undefined, fakeCreateRoot);
    const second = getOrCreateReactRoot(container, undefined, fakeCreateRoot);

    expect(first).toBe(second);
    expect(created).toHaveLength(1);
  });

  test("supersedes stale bootstrap generations when HMR re-executes main.tsx", () => {
    const first = beginAppBootstrap();
    expect(isCurrentAppBootstrap(first)).toBe(true);

    const second = beginAppBootstrap();
    expect(isCurrentAppBootstrap(first)).toBe(false);
    expect(isCurrentAppBootstrap(second)).toBe(true);
  });
});
