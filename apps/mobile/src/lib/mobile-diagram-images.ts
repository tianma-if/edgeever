import { defaultDiagramResourceUrl, type DiagramDocument } from "@edgeever/shared";

// SVG <image> in the local WebView cannot send a bearer header. Keep the image
// slot (and its tap target) while native loads the attachment, even on failure.
const placeholder = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#94a3b8"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 17l6-6 4 4 3-3 5 5"/></svg>',
)}`;

export const createMobileDiagramImageBridge = (
  loadResource: (source: string) => Promise<string | null>,
  onPreview?: (payloadJson: string) => void,
) => ({
  resolveResourceUrl: () => placeholder,
  preview: onPreview && ((resourceId: string, alt: string) => {
    // Native preview resolves the original resource, never a canvas snapshot.
    const item = { source: defaultDiagramResourceUrl(resourceId), alt };
    onPreview(JSON.stringify({ ...item, images: [item], index: 0, diagramImage: true }));
  }),
  async hydrate(
    diagram: DiagramDocument,
    setImage: (nodeId: string, dataUrl: string) => void,
    signal: AbortSignal,
  ) {
    if (diagram.kind !== "mind-map") return;
    const targets = new Map<string, string[]>();
    for (const { id, imageResourceId } of diagram.nodes) {
      if (!imageResourceId) continue;
      const ids = targets.get(imageResourceId) ?? [];
      ids.push(id);
      targets.set(imageResourceId, ids);
    }
    // Limit simultaneous full-size transfers across the native/DOM bridge.
    const pending = targets.entries();
    const loadNext = async () => {
      for (const [resourceId, ids] of pending) {
        if (signal.aborted) return;
        const dataUrl = await loadResource(defaultDiagramResourceUrl(resourceId)).catch(() => null);
        if (signal.aborted) return;
        if (dataUrl) ids.forEach((id) => setImage(id, dataUrl));
      }
    };
    await Promise.all([loadNext(), loadNext()]);
  },
});
