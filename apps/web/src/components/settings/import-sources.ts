import yuqueLogo from "@/assets/import-logos/yuque.svg?url";
import spreadsheetLogo from "@/assets/import-logos/spreadsheet.svg?url";
import docxLogo from "@/assets/import-logos/docx.svg?url";
import markdownLogo from "@/assets/import-logos/markdown.svg?url";
import notionLogo from "@/assets/import-logos/notion.png?url";
import siyuanLogo from "@/assets/import-logos/siyuan.png?url";
import flomoLogo from "@/assets/import-logos/flomo.png?url";
import evernoteLogo from "@/assets/import-logos/evernote.svg?url";
import joplinLogo from "@/assets/import-logos/joplin.svg?url";
import obsidianLogo from "@/assets/import-logos/obsidian.svg?url";
import type { ImportSourceFormat } from "@edgeever/shared/note-import/types";
import { prefersChineseContent } from "@/lib/bilingual-content-locale";

export type ImportSourceGroup = "file" | "app";

export interface ImportSourceMeta {
  format: ImportSourceFormat;
  group: ImportSourceGroup;
  label: string;
  logo: string;
  monochrome?: boolean;
  formatHint: string;
}

export const IMPORT_SOURCE_GROUPS: readonly ImportSourceGroup[] = ["file", "app"];

/**
 * Shared metadata for supported third-party note import sources across settings cards and dialogs.
 */
export function getImportSources(language?: string | null): Record<ImportSourceFormat, ImportSourceMeta> {
  const zh = prefersChineseContent(language);
  return {
    spreadsheet: { format: "spreadsheet", group: "file", label: zh ? "电子表格" : "Spreadsheet", logo: spreadsheetLogo, formatHint: ".xlsx · .csv" },
    docx: { format: "docx", group: "file", label: "Word", logo: docxLogo, formatHint: ".docx" },
    markdown: { format: "markdown", group: "file", label: "Markdown", logo: markdownLogo, monochrome: true, formatHint: ".md · .markdown" },
    yuque: { format: "yuque", group: "app", label: zh ? "语雀" : "Yuque", logo: yuqueLogo, monochrome: true, formatHint: ".lakebook" },
    notion: { format: "notion", group: "app", label: "Notion", logo: notionLogo, formatHint: "Markdown & CSV · .zip" },
    siyuan: { format: "siyuan", group: "app", label: zh ? "SiYuan / 思源" : "SiYuan", logo: siyuanLogo, formatHint: "Markdown · .zip" },
    flomo: { format: "flomo", group: "app", label: "flomo", logo: flomoLogo, formatHint: "HTML · .zip" },
    evernote: { format: "evernote", group: "app", label: zh ? "Evernote / 印象笔记" : "Evernote", logo: evernoteLogo, formatHint: ".enex · .zip" },
    obsidian: { format: "obsidian", group: "app", label: "Obsidian", logo: obsidianLogo, formatHint: zh ? "Vault 目录 · .zip" : "Vault folder · .zip" },
    joplin: { format: "joplin", group: "app", label: "Joplin", logo: joplinLogo, formatHint: ".jex · RAW · .zip" },
  };
}
