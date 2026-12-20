import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";

const assetsPaneSource = readFileSync(new URL("./AssetsPane.tsx", import.meta.url), "utf8");
const assetsPanePartsSource = readFileSync(new URL("./AssetsPaneParts.tsx", import.meta.url), "utf8");
const editorSource = readFileSync(new URL("./AssetTextEditor.tsx", import.meta.url), "utf8");
const newTextDialogSource = assetsPanePartsSource.split("const NewTextDialog")[1]?.split("const MoveEntriesDialog")[0] ?? "";
const nameDialogSource = assetsPanePartsSource.split("const AssetNameDialog")[1]?.split("type AssetEntryAction")[0] ?? "";

const singleRowFooter = 'className="flex flex-row items-center justify-end gap-2';

describe("new text file dialog", () => {
  test("asks only for a name and hands the empty file to the text editor", () => {
    expect(newTextDialogSource).toContain("onSubmit(filename.trim())");
    expect(newTextDialogSource).not.toContain("<textarea");
    expect(newTextDialogSource).not.toContain("AssetTextCodeEditor");
    expect(assetsPaneSource).toContain('filename: input.filename, content: ""');
  });

  test("keeps the dialog actions on a single row on narrow screens", () => {
    expect(newTextDialogSource).toContain(singleRowFooter);
    expect(newTextDialogSource).toContain("sm:space-x-0");
    expect(newTextDialogSource.match(/className="flex-1 sm:flex-none"/g)?.length).toBe(2);
  });

  test("keeps a single close affordance", () => {
    expect(newTextDialogSource).toContain("showCloseButton={false}");
    expect(newTextDialogSource).toContain('{t("common.cancel")}');
  });

  test("lets the text editor save an emptied document", () => {
    expect(editorSource).not.toContain("assets.editor.empty");
  });
});

describe("asset name dialog", () => {
  test("keeps the dialog actions on a single row on narrow screens", () => {
    expect(nameDialogSource).toContain(singleRowFooter);
    expect(nameDialogSource).toContain("sm:space-x-0");
    expect(nameDialogSource.match(/className="flex-1 sm:flex-none"/g)?.length).toBe(2);
  });

  test("keeps a single close affordance", () => {
    expect(nameDialogSource).toContain("showCloseButton={false}");
    expect(nameDialogSource).toContain('{t("common.cancel")}');
  });
});
