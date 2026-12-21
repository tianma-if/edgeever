import type { TableCellValue, TableField } from "@edgeever/shared";
import type { IGridTheme, IInnerCell, CombinedSelection } from "@/components/teable-grid";

export const parseCellEditValue = (field: TableField, cell: Pick<IInnerCell, "type" | "data">): TableCellValue => {
  switch (field.type) {
    case "checkbox":
      return Boolean(cell.data);
    case "number": {
      if (cell.data === null || cell.data === undefined || cell.data === "") return null;
      if (typeof cell.data === "number") return Number.isFinite(cell.data) ? cell.data : null;
      const trimmed = String(cell.data).trim();
      if (!trimmed) return null;
      const parsed = Number(trimmed);
      return Number.isFinite(parsed) ? parsed : null;
    }
    case "select": {
      const raw = cell.data;
      if (raw === null || raw === undefined) return null;
      if (typeof raw === "string") return raw.trim() || null;
      if (Array.isArray(raw)) {
        const last = raw[raw.length - 1];
        if (!last) return null;
        if (typeof last === "string") return last.trim() || null;
        if (typeof last === "object" && "title" in last && typeof last.title === "string") return last.title.trim() || null;
        return null;
      }
      if (typeof raw === "object" && "title" in raw && typeof (raw as { title?: unknown }).title === "string") {
        return ((raw as { title: string }).title).trim() || null;
      }
      return null;
    }
    case "lookup": return null;
    case "link": return Array.isArray(cell.data) ? cell.data.flatMap(item => typeof item === "object" && item && "id" in item && typeof item.id === "string" ? [item.id] : []) : [];
    case "multiSelect": {
      const raw = cell.data;
      if (raw === null || raw === undefined) return [];
      if (typeof raw === "string") {
        const trimmed = raw.trim();
        return trimmed ? [trimmed] : [];
      }
      if (Array.isArray(raw)) {
        const values: string[] = [];
        for (const item of raw) {
          const text = typeof item === "string"
            ? item.trim()
            : item && typeof item === "object" && "title" in item && typeof item.title === "string"
              ? item.title.trim()
              : "";
          if (text && !values.includes(text)) values.push(text);
        }
        return values;
      }
      return [];
    }
    case "url": {
      const raw = cell.data;
      if (Array.isArray(raw)) {
        const first = raw.find((item): item is string => typeof item === "string" && item.trim().length > 0);
        return first ? first.trim() : null;
      }
      if (typeof raw === "string") return raw.trim() || null;
      return null;
    }
    case "date":
    case "datetime":
    case "text": {
      if (cell.data === null || cell.data === undefined) return null;
      const str = String(cell.data);
      return str === "" ? null : str;
    }
    case "attachment":
      return [];
  }
};

export const coercePastedText = (field: TableField, raw: string): TableCellValue | undefined => {
  if (field.type === "attachment") return undefined;
  const trimmed = raw.trim();
  switch (field.type) {
    case "checkbox": {
      const lower = trimmed.toLowerCase();
      if (["true", "1", "yes", "y", "✓", "✔", "是"].includes(lower)) return true;
      if (["false", "0", "no", "n", "", "否"].includes(lower)) return false;
      return undefined;
    }
    case "number": {
      if (!trimmed) return null;
      const cleaned = trimmed.replaceAll(",", "");
      const num = Number(cleaned);
      return Number.isFinite(num) ? num : undefined;
    }
    case "select": {
      if (!trimmed) return null;
      return trimmed;
    }
    case "lookup":
    case "link": return undefined;
    case "multiSelect": {
      if (!trimmed) return [];
      return [...new Set(trimmed.split(/[,，;；]/).map((item) => item.trim()).filter(Boolean))];
    }
    case "url":
    case "date":
    case "datetime":
      return trimmed || null;
    case "text":
      return raw === "" ? null : raw;
  }
};

export const serializeMatrixToTsv = (matrix: string[][]): string =>
  matrix
    .map((row) =>
      row
        .map((cell) => {
          if (/[\t\r\n"]/.test(cell)) {
            return `"${cell.replaceAll('"', '""')}"`;
          }
          return cell;
        })
        .join("\t"),
    )
    .join("\n");

export const parseTsvMatrix = (text: string): string[][] => {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!normalized) return [];
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (normalized[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"' && cell.length === 0) {
      inQuotes = true;
    } else if (ch === "\t") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  // Drop single trailing empty row produced by spreadsheet apps ending clipboard text with \n.
  if (rows.length > 1 && rows[rows.length - 1]!.length === 1 && rows[rows.length - 1]![0] === "") {
    rows.pop();
  }
  return rows;
};

// Keep non-contiguous selections exact. A bounding rectangle would also clear unselected rows.
export function selectionIndices(selection: Pick<CombinedSelection, "type" | "ranges">, width: number, height: number) {
  const { type, ranges } = selection;
  const indices = (limit: number, dimension: 0 | 1) => {
    const selected = new Set<number>();
    const spans = type === "Cells" && ranges.length >= 2
      ? [[ranges[0]![dimension], ranges[1]![dimension]] as const]
      : type === (dimension === 0 ? "Columns" : "Rows") ? ranges : [[0, limit - 1] as const];
    for (const [a, b] of spans) {
      for (let i = Math.max(0, Math.min(a, b)); i <= Math.min(limit - 1, Math.max(a, b)); i++) selected.add(i);
    }
    return [...selected].sort((a, b) => a - b);
  };
  if (!ranges.length || type === "None" || (type === "Cells" && ranges.length < 2)) return { cols: [], rows: [] };
  return { cols: indices(width, 0), rows: indices(height, 1) };
}

export function buildTeableGridTheme(isDark: boolean, style: Pick<CSSStyleDeclaration, "getPropertyValue">) {
  const token = (name: string) => style.getPropertyValue("--" + name).trim();
  const editor = token("workspace-editor");
  const selection = token("workspace-selection");
  const hover = token("workspace-hover");
  const divider = token("workspace-divider");
  const text = `hsl(${token("foreground")})`;
  const muted = `hsl(${token("muted-foreground")})`;
  // Match the workspace's table and summary surfaces. Canvas needs resolved values, not var().
  const header = `color-mix(in srgb, ${token("workspace-memo-list")} 72%, ${editor})`;
  const selectedHeader = `color-mix(in srgb, ${selection} 65%, ${editor})`;
  // Teable also uses this hex token to draw the translucent range and drag overlays.
  const focus = token("brand-green-hover");

  return {
    themeKey: isDark ? "dark" : "light",
    fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif",
    fontSizeSM: 13,
    fontSizeXS: 12,
    cellBg: editor,
    cellBgHovered: hover,
    cellBgSelected: selection,
    cellLineColor: divider,
    cellLineColorActived: focus,
    cellTextColor: text,
    cellOptionBg: selection,
    cellOptionTextColor: text,
    columnHeaderBg: header,
    columnHeaderBgHovered: hover,
    columnHeaderBgSelected: selectedHeader,
    columnHeaderNameColor: text,
    columnResizeHandlerBg: focus,
    rowHeaderTextColor: muted,
    appendRowBg: header,
    appendRowBgHovered: hover,
    iconFgCommon: muted,
    // Teable uses staticWhite for the checkmark on both row and boolean checkboxes.
    staticWhite: `hsl(${token("primary-foreground")})`,
    iconFgSelected: `hsl(${token("primary-foreground")})`,
    iconBgSelected: `hsl(${token("primary")})`,
    scrollBarBg: token("scrollbar-thumb"),
    interactionLineColorCommon: token("workspace-memo-divider"),
    interactionLineColorHighlight: focus,
    groupHeaderBgPrimary: header,
    groupHeaderBgSecondary: selectedHeader,
    groupHeaderBgTertiary: selection,
    columnStatisticBgHoveredPrimary: hover,
    columnStatisticBgHoveredSecondary: selection,
    columnStatisticBgHoveredTertiary: `color-mix(in srgb, ${selection} 90%, ${text})`,
  } satisfies Partial<IGridTheme>;
}
