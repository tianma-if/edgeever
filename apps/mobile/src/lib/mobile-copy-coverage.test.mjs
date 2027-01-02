import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import ts from "typescript";
import { translateMobileText } from "./mobile-locale.tsx";

// The Android app writes its copy in Simplified Chinese and translates it on
// display, so a literal without a catalog entry stays Chinese in every language.
const root = join(import.meta.dir, "..");
const han = /[\u3400-\u9fff]/;
// Copy kept as one table per language does not go through the translator.
const localeKey = /^(?:zh(?:-CN|-TW|CN|TW)?|ja)$/;

// Chinese literals that are not translated copy: `file`, a fragment of the text, and why.
const allowed = [
  { file: "components/MobileNoteImageFontPicker.tsx", text: "记录此刻的灵感", reason: "sample text for previewing Chinese fonts" },
  { file: "screens/GeneralSettingsPanel.tsx", text: "繁體中文", reason: "language names stay in their own language" },
  { file: "screens/GeneralSettingsPanel.tsx", text: "日本語", reason: "language names stay in their own language" },
  { file: "screens/WorkspaceScreen.tsx", text: "等待分类", reason: "matches the stored name of the default notebook" },
  { file: "screens/workspace/RichEditorModal.tsx", text: "本地编辑器启动：", reason: "development builds only" },
  { file: "components/MobileWebClipCapture.tsx", text: "window.ReactNativeWebView.postMessage", reason: "injected page script; its message is translated when shown" },
  { file: "lib/local-mirror.ts", text: "'无标题笔记'", reason: "SQL search expression" },
  { file: "lib/mobile-wechat-import.ts", text: "聊天记录.zip", reason: "file name written by WeChat" },
];

const sourceFiles = (directory) => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
  const path = join(directory, entry.name);
  if (entry.isDirectory()) return sourceFiles(path);
  return /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) && entry.name !== "mobile-locale.tsx" ? [path] : [];
});

const literalText = (node) => {
  if (ts.isJsxText(node)) return node.text.trim();
  if (ts.isStringLiteralLike(node)) return node.text;
  // Each interpolation is filled with a sample so that catalog templates can match.
  if (ts.isTemplateExpression(node)) return node.head.text + node.templateSpans.map((span) => `7${span.literal.text}`).join("");
  return null;
};

const isLanguageSpecific = (node) => {
  for (let child = node, parent = node.parent; parent; child = parent, parent = parent.parent) {
    if ((ts.isPropertyAssignment(parent) || ts.isVariableDeclaration(parent)) && localeKey.test(parent.name.text ?? "")) return true;
    // `locale === "zh-CN" ? … : …` and the equivalent `if` pick copy by language.
    const condition = ts.isConditionalExpression(parent) ? parent.condition : ts.isIfStatement(parent) ? parent.expression : null;
    if (condition && condition !== child && /\b(?:isZh|isChinese|chinese|zh|english|locale|resolvedLocale|language)\b/i.test(condition.getText())) return true;
  }
  return false;
};

const untranslated = () => sourceFiles(root).flatMap((path) => {
  const file = relative(root, path).split(sep).join("/");
  const source = ts.createSourceFile(path, readFileSync(path, "utf8"), ts.ScriptTarget.Latest, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = [];
  const visit = (node) => {
    const text = literalText(node);
    if (text && han.test(text)
      && han.test(translateMobileText(text, "en-US"))
      && !isLanguageSpecific(node)
      && !allowed.some((entry) => entry.file === file && text.includes(entry.text))) {
      found.push(`${file}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}: ${text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
});

describe("mobile copy coverage", () => {
  test("every Chinese literal shown by the app has an English translation", () => {
    expect(untranslated()).toEqual([]);
  });

  test("every allowed exception still exists", () => {
    const stale = allowed.filter((entry) => !readFileSync(join(root, entry.file), "utf8").includes(entry.text));
    expect(stale).toEqual([]);
  });
});
