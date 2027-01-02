import {
  DEFAULT_TABLE_VIEW_ID,
  saveTableViews,
  serializeTableDocument,
  TABLE_SCHEMA_VERSION,
  type NamedTableView,
  type TableDocument,
  type TableField,
  type TableSelectColor,
} from "@edgeever/shared/table";
import {
  BOOKMARK_CATEGORY_KEYS,
  BOOKMARK_KIND_KEYS,
  type BookmarkCategoryKey,
  type BookmarkKindKey,
} from "./bookmark";

export const BOOKMARK_TABLE_FIELD_IDS = {
  title: "fld_title",
  url: "fld_url",
  category: "fld_category",
  kind: "fld_kind",
  folder: "fld_folder",
  domain: "fld_domain",
  source: "fld_source",
  summary: "fld_summary",
  addedAt: "fld_added_at",
} as const;

export const BOOKMARK_SOURCE_KEYS = ["browser", "clipper"] as const;
export type BookmarkSourceKey = (typeof BOOKMARK_SOURCE_KEYS)[number];

export type BookmarkTableLocale = "en" | "zh_CN" | "ja" | "pl";

type BookmarkSchemaPack = {
  tableTitle: string;
  fields: {
    title: string;
    url: string;
    category: string;
    kind: string;
    folder: string;
    domain: string;
    source: string;
    summary: string;
    addedAt: string;
  };
  categories: Record<BookmarkCategoryKey, string>;
  kinds: Record<BookmarkKindKey, string>;
  sources: Record<BookmarkSourceKey, string>;
  views: {
    all: string;
    byCategory: string;
    clipperSaved: string;
  };
};

const CATEGORY_COLORS: Record<BookmarkCategoryKey, TableSelectColor> = {
  dev: "blue",
  ai: "purple",
  design: "pink",
  product: "amber",
  tools: "teal",
  reading: "green",
  media: "orange",
  docs: "blue",
  life: "rose",
  other: "gray",
};

const KIND_COLORS: Record<BookmarkKindKey, TableSelectColor> = {
  webpage: "gray",
  repo: "blue",
  video: "orange",
  docs: "teal",
  social: "purple",
  tool: "green",
};

const SOURCE_COLORS: Record<BookmarkSourceKey, TableSelectColor> = {
  browser: "gray",
  clipper: "blue",
};

export const BOOKMARK_SCHEMA_PACKS: Record<BookmarkTableLocale, BookmarkSchemaPack> = {
  zh_CN: {
    tableTitle: "浏览器书签库",
    fields: {
      title: "标题",
      url: "链接",
      category: "分类",
      kind: "类型",
      folder: "原书签目录",
      domain: "域名",
      source: "来源",
      summary: "简介与备注",
      addedAt: "收藏日期",
    },
    categories: {
      dev: "技术与开发",
      ai: "AI 与数据",
      design: "设计与创意",
      product: "产品与商业",
      tools: "效率与工具",
      reading: "阅读与资讯",
      media: "影音与社区",
      docs: "学习与文档",
      life: "生活与消费",
      other: "未分类",
    },
    kinds: {
      webpage: "网页",
      repo: "代码仓库",
      video: "视频",
      docs: "文档",
      social: "社交动态",
      tool: "工具",
    },
    sources: {
      browser: "浏览器书签",
      clipper: "插件存入",
    },
    views: {
      all: "全部书签",
      byCategory: "按分类看板",
      clipperSaved: "插件随手存",
    },
  },
  en: {
    tableTitle: "Browser Bookmarks",
    fields: {
      title: "Title",
      url: "URL",
      category: "Category",
      kind: "Type",
      folder: "Bookmark Folder",
      domain: "Domain",
      source: "Source",
      summary: "Summary & Notes",
      addedAt: "Saved Date",
    },
    categories: {
      dev: "Engineering & Dev",
      ai: "AI & Data",
      design: "Design & Creative",
      product: "Product & Business",
      tools: "Productivity & Tools",
      reading: "Reading & News",
      media: "Media & Social",
      docs: "Learning & Docs",
      life: "Lifestyle & Shopping",
      other: "Uncategorized",
    },
    kinds: {
      webpage: "Webpage",
      repo: "Repository",
      video: "Video",
      docs: "Docs",
      social: "Social",
      tool: "Tool",
    },
    sources: {
      browser: "Browser Bookmark",
      clipper: "Web Clipper",
    },
    views: {
      all: "All Bookmarks",
      byCategory: "By Category",
      clipperSaved: "Saved via Clipper",
    },
  },
  ja: {
    tableTitle: "ブラウザブックマーク",
    fields: {
      title: "タイトル",
      url: "URL",
      category: "カテゴリ",
      kind: "種類",
      folder: "元のフォルダ",
      domain: "ドメイン",
      source: "保存元",
      summary: "概要・メモ",
      addedAt: "保存日",
    },
    categories: {
      dev: "開発・技術",
      ai: "AI・データ",
      design: "デザイン・制作",
      product: "プロダクト・ビジネス",
      tools: "ツール・効率化",
      reading: "記事・ニュース",
      media: "動画・コミュニティ",
      docs: "学習・ドキュメント",
      life: "暮らし・ショッピング",
      other: "未分類",
    },
    kinds: {
      webpage: "ウェブページ",
      repo: "リポジトリ",
      video: "動画",
      docs: "ドキュメント",
      social: "SNS・投稿",
      tool: "ツール",
    },
    sources: {
      browser: "ブラウザ同期",
      clipper: "拡張機能から保存",
    },
    views: {
      all: "すべてのブックマーク",
      byCategory: "カテゴリ別ボード",
      clipperSaved: "拡張機能から保存",
    },
  },
  pl: {
    tableTitle: "Zakładki przeglądarki",
    fields: {
      title: "Tytuł",
      url: "URL",
      category: "Kategoria",
      kind: "Typ",
      folder: "Folder zakładek",
      domain: "Domena",
      source: "Źródło",
      summary: "Opis i notatki",
      addedAt: "Data zapisu",
    },
    categories: {
      dev: "Programowanie i IT",
      ai: "AI i dane",
      design: "Design i kreacja",
      product: "Produkt i biznes",
      tools: "Narzędzia i produktywność",
      reading: "Artykuły i wiadomości",
      media: "Wideo i społeczności",
      docs: "Nauka i dokumentacja",
      life: "Styl życia i zakupy",
      other: "Bez kategorii",
    },
    kinds: {
      webpage: "Strona WWW",
      repo: "Repozytorium",
      video: "Wideo",
      docs: "Dokumentacja",
      social: "Społeczności",
      tool: "Narzędzie",
    },
    sources: {
      browser: "Zakładka przeglądarki",
      clipper: "Zapisano z wtyczki",
    },
    views: {
      all: "Wszystkie zakładki",
      byCategory: "Według kategorii",
      clipperSaved: "Zapisane z wtyczki",
    },
  },
};

export function resolveBookmarkSchemaLocale(uiLocale?: string | null): BookmarkTableLocale {
  const raw = String(
    uiLocale ??
      (typeof chrome !== "undefined" ? chrome.i18n?.getUILanguage?.() : undefined) ??
      (typeof navigator !== "undefined" ? navigator.language : undefined) ??
      "en",
  )
    .trim()
    .toLowerCase();
  if (raw.startsWith("zh")) return "zh_CN";
  if (raw.startsWith("ja")) return "ja";
  if (raw.startsWith("pl")) return "pl";
  return "en";
}

function buildOptionColors<K extends string>(
  keys: readonly K[],
  labels: Record<K, string>,
  colors: Record<K, TableSelectColor>,
): Record<string, TableSelectColor> {
  const out: Record<string, TableSelectColor> = {};
  for (const key of keys) {
    out[labels[key]] = colors[key];
  }
  return out;
}

export function createBookmarkTableSeed(locale: BookmarkTableLocale = resolveBookmarkSchemaLocale()): {
  title: string;
  contentMarkdown: string;
  tags: string[];
  document: TableDocument;
} {
  const pack = BOOKMARK_SCHEMA_PACKS[locale];
  const categoryOptions = BOOKMARK_CATEGORY_KEYS.map((k) => pack.categories[k]);
  const kindOptions = BOOKMARK_KIND_KEYS.map((k) => pack.kinds[k]);
  const sourceOptions = BOOKMARK_SOURCE_KEYS.map((k) => pack.sources[k]);

  const fields: TableField[] = [
    { id: BOOKMARK_TABLE_FIELD_IDS.title, name: pack.fields.title, type: "text", page: true },
    { id: BOOKMARK_TABLE_FIELD_IDS.url, name: pack.fields.url, type: "url" },
    {
      id: BOOKMARK_TABLE_FIELD_IDS.category,
      name: pack.fields.category,
      type: "select",
      options: categoryOptions,
      optionColors: buildOptionColors(BOOKMARK_CATEGORY_KEYS, pack.categories, CATEGORY_COLORS),
    },
    {
      id: BOOKMARK_TABLE_FIELD_IDS.kind,
      name: pack.fields.kind,
      type: "select",
      options: kindOptions,
      optionColors: buildOptionColors(BOOKMARK_KIND_KEYS, pack.kinds, KIND_COLORS),
    },
    { id: BOOKMARK_TABLE_FIELD_IDS.folder, name: pack.fields.folder, type: "text" },
    { id: BOOKMARK_TABLE_FIELD_IDS.domain, name: pack.fields.domain, type: "text" },
    {
      id: BOOKMARK_TABLE_FIELD_IDS.source,
      name: pack.fields.source,
      type: "select",
      options: sourceOptions,
      optionColors: buildOptionColors(BOOKMARK_SOURCE_KEYS, pack.sources, SOURCE_COLORS),
    },
    { id: BOOKMARK_TABLE_FIELD_IDS.summary, name: pack.fields.summary, type: "text" },
    { id: BOOKMARK_TABLE_FIELD_IDS.addedAt, name: pack.fields.addedAt, type: "date" },
  ];

  const baseDoc: TableDocument = {
    schemaVersion: TABLE_SCHEMA_VERSION,
    fields,
    records: [],
    view: { filters: [], sort: null },
  };

  const views: NamedTableView[] = [
    {
      id: DEFAULT_TABLE_VIEW_ID,
      name: pack.views.all,
      match: "all",
      filters: [],
      sorts: [{ fieldId: BOOKMARK_TABLE_FIELD_IDS.addedAt, direction: "desc" }],
    },
    {
      id: "view_by_category",
      name: pack.views.byCategory,
      layout: { type: "board", fieldId: BOOKMARK_TABLE_FIELD_IDS.category },
      match: "all",
      filters: [],
      sorts: [],
    },
    {
      id: "view_clipper_saved",
      name: pack.views.clipperSaved,
      match: "all",
      filters: [
        {
          fieldId: BOOKMARK_TABLE_FIELD_IDS.source,
          operator: "eq",
          value: pack.sources.clipper,
        },
      ],
      sorts: [{ fieldId: BOOKMARK_TABLE_FIELD_IDS.addedAt, direction: "desc" }],
    },
  ];

  const withViews = saveTableViews(baseDoc, views);
  return {
    title: pack.tableTitle,
    contentMarkdown: serializeTableDocument(withViews),
    tags: ["web-clip", "bookmarks-table"],
    document: withViews,
  };
}

export function resolveCategoryOptionForFields(
  fields: readonly TableField[] | undefined,
  categoryKey: BookmarkCategoryKey,
  locale: BookmarkTableLocale = resolveBookmarkSchemaLocale(),
): string {
  const idx = BOOKMARK_CATEGORY_KEYS.indexOf(categoryKey);
  const field = fields?.find((f) => f.id === BOOKMARK_TABLE_FIELD_IDS.category);
  const opts = field?.options ?? [];
  for (const pack of Object.values(BOOKMARK_SCHEMA_PACKS)) {
    const candidate = pack.categories[categoryKey];
    if (opts.includes(candidate)) return candidate;
  }
  if (idx >= 0 && idx < opts.length) return opts[idx]!;
  if (opts.length > 0) return opts[opts.length - 1]!;
  return BOOKMARK_SCHEMA_PACKS[locale].categories[categoryKey];
}

export function resolveCategoryKeyFromLabel(label: unknown): BookmarkCategoryKey {
  if (typeof label !== "string" || !label.trim()) return "other";
  const trimmed = label.trim();
  for (const key of BOOKMARK_CATEGORY_KEYS) {
    if (key === trimmed) return key;
    for (const pack of Object.values(BOOKMARK_SCHEMA_PACKS)) {
      if (pack.categories[key] === trimmed) return key;
    }
  }
  return "other";
}

export function resolveKindOptionForFields(
  fields: readonly TableField[] | undefined,
  kindKey: BookmarkKindKey,
  locale: BookmarkTableLocale = resolveBookmarkSchemaLocale(),
): string {
  const idx = BOOKMARK_KIND_KEYS.indexOf(kindKey);
  const field = fields?.find((f) => f.id === BOOKMARK_TABLE_FIELD_IDS.kind);
  const opts = field?.options ?? [];
  for (const pack of Object.values(BOOKMARK_SCHEMA_PACKS)) {
    const candidate = pack.kinds[kindKey];
    if (opts.includes(candidate)) return candidate;
  }
  if (idx >= 0 && idx < opts.length) return opts[idx]!;
  if (opts.length > 0) return opts[0]!;
  return BOOKMARK_SCHEMA_PACKS[locale].kinds[kindKey];
}

export function resolveSourceOptionForFields(
  fields: readonly TableField[] | undefined,
  sourceKey: BookmarkSourceKey,
  locale: BookmarkTableLocale = resolveBookmarkSchemaLocale(),
): string {
  const idx = BOOKMARK_SOURCE_KEYS.indexOf(sourceKey);
  const field = fields?.find((f) => f.id === BOOKMARK_TABLE_FIELD_IDS.source);
  const opts = field?.options ?? [];
  for (const pack of Object.values(BOOKMARK_SCHEMA_PACKS)) {
    const candidate = pack.sources[sourceKey];
    if (opts.includes(candidate)) return candidate;
  }
  if (idx >= 0 && idx < opts.length) return opts[idx]!;
  if (opts.length > 0) return opts[0]!;
  return BOOKMARK_SCHEMA_PACKS[locale].sources[sourceKey];
}

export function isCompatibleBookmarkTableFields(fields: readonly TableField[] | undefined): boolean {
  if (!Array.isArray(fields)) return false;
  const ids = new Set(fields.map((f) => f.id));
  return (
    ids.has(BOOKMARK_TABLE_FIELD_IDS.title) &&
    ids.has(BOOKMARK_TABLE_FIELD_IDS.url) &&
    ids.has(BOOKMARK_TABLE_FIELD_IDS.category)
  );
}
