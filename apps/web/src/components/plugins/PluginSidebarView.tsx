import { useEffect, useRef } from "react";
import type { PluginSidebarView as View } from "@edgeever/plugin-api";

export function PluginSidebarView({ view, onFailure }: { view: View; onFailure: () => void }) {
  const container = useRef<HTMLDivElement>(null);
  const failure = useRef(onFailure);
  useEffect(() => { failure.current = onFailure; }, [onFailure]);
  useEffect(() => {
    const mount = view.mount;
    if (!mount || !container.current) return;
    // Each mount owns a fresh node so late async work cannot affect its successor.
    const root = document.createElement("div");
    container.current.appendChild(root);
    const controller = new AbortController();
    let cleanup: (() => void) | undefined;
    const release = () => {
      try { cleanup?.(); } catch (error) { console.error("Sidebar cleanup failed", error); }
      cleanup = undefined;
    };
    void (async () => {
      try {
        const dispose = await mount(root, controller.signal);
        if (typeof dispose === "function") cleanup = dispose;
        if (controller.signal.aborted) release();
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Sidebar view failed", error);
        failure.current();
      }
    })();
    return () => {
      controller.abort();
      root.remove();
      release();
    };
  }, [view]);
  return <div ref={container} data-plugin-sidebar-view={view.id} />;
}
