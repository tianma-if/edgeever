import { Base64 } from "js-base64";
import { z } from "zod";

export const WHITEBOARD_SCHEMA_VERSION = 1 as const;
export const WHITEBOARD_SCENE_FILENAME = "whiteboard.excalidraw" as const;
export const WHITEBOARD_PREVIEW_FILENAME = "whiteboard-preview.png" as const;
const MARKER = "edgeever-whiteboard-v1";
const COMMENT = /<!--\s*edgeever-whiteboard-v1:([A-Za-z0-9_-]+)\s*-->/;
const RESOURCE_ID = z.string().min(1).max(200).regex(/^[\w-]+$/);

export const WhiteboardDocumentSchema = z.object({
  schemaVersion: z.literal(WHITEBOARD_SCHEMA_VERSION).default(WHITEBOARD_SCHEMA_VERSION),
  engine: z.literal("excalidraw").default("excalidraw"),
  sceneResourceId: RESOURCE_ID.optional(),
  previewResourceId: RESOURCE_ID.optional(),
  elementCount: z.number().int().min(0).max(100_000).optional(),
  texts: z.array(z.string().max(1000)).max(200).optional(),
});

export type WhiteboardDocument = z.infer<typeof WhiteboardDocumentSchema>;

export const createWhiteboardDocument = (): WhiteboardDocument => ({
  schemaVersion: WHITEBOARD_SCHEMA_VERSION,
  engine: "excalidraw",
  elementCount: 0,
  texts: [],
});

export const hasWhiteboardDocumentMarker = (markdown: string | null | undefined) =>
  Boolean(markdown?.includes(`<!-- ${MARKER}:`));

export const stripWhiteboardDocumentMarker = (markdown: string) =>
  markdown.replace(/<!--\s*edgeever-whiteboard-v1:[\s\S]*?-->/g, "").trim();

export const parseWhiteboardDocument = (
  markdown: string | null | undefined,
): WhiteboardDocument | null => {
  const encoded = markdown?.match(COMMENT)?.[1];
  if (!encoded || encoded.length > 500_000) return null;
  try {
    return WhiteboardDocumentSchema.parse(JSON.parse(Base64.decode(encoded)));
  } catch {
    return null;
  }
};

export const normalizeWhiteboardTexts = (texts: readonly string[]): string[] => {
  const seen = new Set<string>();
  const normalized: string[] = [];
  let totalChars = 0;
  for (const raw of texts) {
    const cleaned = raw.replace(/\r\n?/g, "\n").trim();
    if (!cleaned || seen.has(cleaned)) continue;
    const bounded = cleaned.slice(0, 1000);
    if (totalChars + bounded.length > 20_000 || normalized.length >= 200) break;
    seen.add(cleaned);
    normalized.push(bounded);
    totalChars += bounded.length;
  }
  return normalized;
};

const resourceUrl = (id: string) =>
  `/api/v1/resources/${encodeURIComponent(id)}/blob`;

export const whiteboardFallbackMarkdown = (document: WhiteboardDocument) =>
  [
    document.previewResourceId
      ? `![Whiteboard](${resourceUrl(document.previewResourceId)})`
      : "",
    ...(document.texts ?? []).map((text) =>
      text.replace(/([\\`*_{}[\]<>#!])/g, "\\$1"),
    ),
  ]
    .filter(Boolean)
    .join("\n\n");

export const serializeWhiteboardDocument = (document: WhiteboardDocument) => {
  const safe = WhiteboardDocumentSchema.parse({
    ...document,
    texts: document.texts ? normalizeWhiteboardTexts(document.texts) : undefined,
  });
  const fallback = whiteboardFallbackMarkdown(safe);
  const marker = `<!-- ${MARKER}:${Base64.encodeURI(JSON.stringify(safe))} -->`;
  return fallback ? `${fallback}\n\n${marker}` : marker;
};

export const getWhiteboardSummary = (markdown: string | null | undefined) => ({
  whiteboard: hasWhiteboardDocumentMarker(markdown),
});

export const isWhiteboardInternalResourceFilename = (filename: string | null | undefined) =>
  filename === WHITEBOARD_SCENE_FILENAME || filename === WHITEBOARD_PREVIEW_FILENAME;

export const listWhiteboardResourceIds = (document: WhiteboardDocument | null | undefined): string[] =>
  [document?.sceneResourceId, document?.previewResourceId].filter((id): id is string => Boolean(id));
