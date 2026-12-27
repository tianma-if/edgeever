import {
  getDiagramSummary,
  getInfographicSummary,
  getPosterSummary,
  getTableSummary,
  getWhiteboardSummary,
  type DiagramKind,
  type MemoDetail,
  type MemoSummary,
} from "@edgeever/shared/mobile-native";
import { formatMobileCopy, getMobileCatalog, type MobileLocale } from "./mobile-locale";

export type MobileMemoTypeKind = DiagramKind | "table" | "poster" | "whiteboard" | "infographic";

export type MobileMemoTypeSummaryFields = Pick<
  MemoSummary,
  | "diagramKind"
  | "diagramPreview"
  | "structuredTable"
  | "tablePreview"
  | "infographic"
  | "poster"
  | "whiteboard"
>;

export type MobileMemoTypePresentation = {
  kind: MobileMemoTypeKind;
  label: string;
  countsText: string | null;
  detailText: string | null;
  fallbackPreviewText: string;
};

/**
 * Preserve server-computed memo type metadata when present and fall back to
 * deriving it from `contentMarkdown` for already-cached local SQLite rows.
 */
export const deriveMemoTypeSummary = (
  memo: Pick<
    MemoDetail,
    | "contentMarkdown"
    | "diagramKind"
    | "diagramPreview"
    | "structuredTable"
    | "tablePreview"
    | "infographic"
    | "poster"
    | "whiteboard"
  >,
  options?: { forceFromMarkdown?: boolean },
): MobileMemoTypeSummaryFields => {
  const force = options?.forceFromMarkdown === true;
  const markdown = memo.contentMarkdown;

  const diagramSummary =
    force || memo.diagramKind === undefined
      ? getDiagramSummary(markdown)
      : {
          diagramKind: memo.diagramKind,
          ...(memo.diagramPreview ? { diagramPreview: memo.diagramPreview } : {}),
        };

  const tableSummary =
    force || memo.structuredTable === undefined
      ? getTableSummary(markdown)
      : {
          structuredTable: memo.structuredTable,
          ...(memo.tablePreview ? { tablePreview: memo.tablePreview } : {}),
        };

  const infographic =
    force || memo.infographic === undefined
      ? getInfographicSummary(markdown).infographic
      : memo.infographic;

  const poster =
    force || memo.poster === undefined
      ? getPosterSummary(markdown).poster
      : memo.poster;

  const whiteboard =
    force || memo.whiteboard === undefined
      ? getWhiteboardSummary(markdown).whiteboard
      : memo.whiteboard;

  return {
    ...(diagramSummary.diagramKind !== undefined ? { diagramKind: diagramSummary.diagramKind } : {}),
    ...(diagramSummary.diagramPreview ? { diagramPreview: diagramSummary.diagramPreview } : {}),
    ...(tableSummary.structuredTable ? { structuredTable: true } : {}),
    ...(tableSummary.tablePreview ? { tablePreview: tableSummary.tablePreview } : {}),
    ...(infographic ? { infographic: true } : {}),
    ...(poster ? { poster: true } : {}),
    ...(whiteboard ? { whiteboard: true } : {}),
  };
};

export const resolveMobileMemoTypePresentation = (
  memo: Pick<
    MemoSummary,
    | "diagramKind"
    | "diagramPreview"
    | "structuredTable"
    | "tablePreview"
    | "infographic"
    | "poster"
    | "whiteboard"
    | "excerpt"
  >,
  locale: MobileLocale,
): MobileMemoTypePresentation | null => {
  const catalog = getMobileCatalog(locale);
  const trimmedExcerpt = memo.excerpt.trim();

  if (memo.diagramKind) {
    const label =
      memo.diagramKind === "mind-map"
        ? catalog.diagram.mindMap
        : memo.diagramKind === "architecture"
          ? catalog.diagram.architecture
          : catalog.diagram.flowchart;
    const countsText = memo.diagramPreview
      ? formatMobileCopy(catalog.diagram.listCounts, {
          nodes: memo.diagramPreview.nodeCount,
          edges: memo.diagramPreview.edgeCount,
        })
      : null;
    const detailText = memo.diagramPreview?.labels.length
      ? memo.diagramPreview.labels.join(" · ")
      : null;
    return {
      kind: memo.diagramKind,
      label,
      countsText,
      detailText,
      fallbackPreviewText: label,
    };
  }

  if (memo.poster) {
    const label = catalog.poster.name;
    return {
      kind: "poster",
      label,
      countsText: null,
      detailText: null,
      fallbackPreviewText: trimmedExcerpt || label,
    };
  }

  if (memo.whiteboard) {
    const label = catalog.whiteboard.name;
    return {
      kind: "whiteboard",
      label,
      countsText: null,
      detailText: null,
      fallbackPreviewText: trimmedExcerpt || label,
    };
  }

  if (memo.infographic) {
    const label = catalog.infographic.name;
    return {
      kind: "infographic",
      label,
      countsText: null,
      detailText: null,
      fallbackPreviewText: label,
    };
  }

  if (memo.structuredTable) {
    const label = catalog.structuredTable.name;
    const countsText = memo.tablePreview
      ? formatMobileCopy(catalog.structuredTable.listCounts, {
          records: memo.tablePreview.recordCount,
          fields: memo.tablePreview.fieldCount,
        })
      : null;
    const detailText = memo.tablePreview?.fieldNames.length
      ? memo.tablePreview.fieldNames.join(" · ")
      : null;
    return {
      kind: "table",
      label,
      countsText,
      detailText,
      fallbackPreviewText: label,
    };
  }

  return null;
};
