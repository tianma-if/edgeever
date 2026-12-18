import { useEffect, useState, type ReactNode } from "react";
import type { PosterDocument } from "@edgeever/shared";

const posterResourceUrl = (resourceBasePath: string | undefined, id: string) =>
  `${resourceBasePath?.replace(/\/+$/, "") || "/api/v1/resources"}/${encodeURIComponent(id)}/blob`;

/**
 * Read-only poster surface for shares and previews. The stored preview image is the same render the
 * editor uploads on save; posters without one are rendered from the canvas document in the browser.
 */
export const ReadOnlyPoster = ({
  poster,
  alt,
  resourceBasePath,
  fallback,
}: {
  poster: PosterDocument;
  alt: string;
  resourceBasePath?: string;
  fallback: ReactNode;
}) => {
  const [previewFailed, setPreviewFailed] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const previewResourceId = poster.previewResourceId;
  const needsRender = !previewResourceId || previewFailed;

  useEffect(() => {
    setPreviewFailed(false);
  }, [poster]);

  useEffect(() => {
    if (!needsRender && previewResourceId) {
      setSrc(posterResourceUrl(resourceBasePath, previewResourceId));
      setFailed(false);
      return;
    }
    let cancelled = false;
    let objectUrl = "";
    setSrc(null);
    setFailed(false);
    void (async () => {
      try {
        const { renderPosterBlob } = await import("@/lib/poster-canvas");
        const blob = await renderPosterBlob(
          poster,
          async (id) => {
            const response = await fetch(posterResourceUrl(resourceBasePath, id), { credentials: "include" });
            if (!response.ok) throw new Error(`Poster resource ${id} is unavailable`);
            return response.blob();
          },
          "png",
          false,
          1,
        );
        objectUrl = URL.createObjectURL(blob);
        if (cancelled) {
          URL.revokeObjectURL(objectUrl);
          return;
        }
        setSrc(objectUrl);
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [needsRender, poster, previewResourceId, resourceBasePath]);

  if (failed) return <>{fallback}</>;

  return (
    <figure className="edgeever-poster-readonly mx-auto w-full">
      {src ? (
        <img
          src={src}
          alt={alt}
          className="mx-auto block h-auto max-w-full"
          style={{ width: poster.width }}
          onError={() => (needsRender ? setFailed(true) : setPreviewFailed(true))}
        />
      ) : (
        <div className="flex min-h-[360px] items-center justify-center text-slate-400">
          <span className="h-6 w-6 animate-spin rounded-full border-2 border-current border-t-transparent" />
        </div>
      )}
    </figure>
  );
};

export default ReadOnlyPoster;
