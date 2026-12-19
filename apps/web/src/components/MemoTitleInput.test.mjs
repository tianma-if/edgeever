import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const componentSource = readFileSync(new URL("./MemoTitleInput.tsx", import.meta.url), "utf8");
const editorSource = readFileSync(new URL("./editor/EditorPaneHeader.tsx", import.meta.url), "utf8");
const diagramSource = readFileSync(new URL("./diagram/DiagramEditorHeader.tsx", import.meta.url), "utf8");
const tableSource = readFileSync(new URL("./TableEditorPane.tsx", import.meta.url), "utf8");

describe("shared memo title input", () => {
  test("owns the title appearance and input constraints", () => {
    expect(componentSource).toContain("text-sm font-semibold");
    expect(componentSource).toContain("min-w-0 truncate");
    expect(componentSource).toContain("sm:text-base");
    expect(componentSource).not.toContain("lg:text-[26px]");
    expect(componentSource).toContain("focus-visible:bg-muted");
    expect(componentSource).toContain("focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-slate-300");
    expect(componentSource).toContain("read-only:focus-visible:ring-0");
    expect(componentSource).not.toContain("inset_3px_0_0");
    expect(componentSource).toContain("maxLength={160}");
    expect(componentSource).toContain("readOnly={readOnly}");
    expect(componentSource).toContain("input.scrollWidth > input.clientWidth");
    expect(componentSource).toContain("truncated && value");
    expect(componentSource).toContain('<TooltipContent side="bottom"');
  });

  test("is reused by text, diagram, and table notes with shared top-row title chrome", () => {
    expect(editorSource).toContain('import { MemoTitleInput } from "@/components/MemoTitleInput"');
    expect(diagramSource).toContain('import { MemoTitleInput } from "@/components/MemoTitleInput"');
    expect(tableSource).toContain('import { MemoTitleInput } from "@/components/MemoTitleInput"');
    expect(editorSource).toContain("<MemoTitleInput");
    expect(diagramSource).toContain("<MemoTitleInput");
    expect(tableSource).toContain("<MemoTitleInput");
    expect(tableSource).toContain("MEMO_EDITOR_TOP_ROW_CLASS_NAME");
    expect(tableSource).toContain("<MemoEditorTopRowLeading");
    expect(tableSource).not.toContain("<Table2");
  });
});
