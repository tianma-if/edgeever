import rootPkg from "../../../../package.json";
import { getLocalizedPath, siteCopy, type SiteLocale } from "../i18n";
import { BASE_CLOUD_PLANS, formatPriceAmount } from "./cloud-pricing";

export const SITE_ORIGIN = "https://edgeever.org";
export const APP_VERSION = rootPkg.version;
export const CANONICAL_CONTENT_LOCALES = ["zh-CN", "en-US"] as const satisfies readonly SiteLocale[];

export const OFFICIAL_LINKS = {
  github: "https://github.com/tianma-if/edgeever",
  releasesLatest: "https://github.com/tianma-if/edgeever/releases/latest",
  cloudApp: "https://app.edgeever.app/",
  cloudBilling: "https://app.edgeever.app/_cloud/billing",
  cloudStatus: "https://cloud.edgeever.org/status",
  googlePlay: "https://play.google.com/store/apps/details?id=org.edgeever.mobile",
  appStore: "https://apps.apple.com/us/app/edgeever/id6792625631",
  chromeWebStore:
    "https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo",
  firefoxAddons: "https://addons.mozilla.org/firefox/addon/edgeever-web-clipper/",
  productHunt: "https://www.producthunt.com/products/edgeever",
  leeefReaderSite: "https://leeefreader.org/",
  license: "https://www.gnu.org/licenses/agpl-3.0.en.html",
} as const;

export const HOME_KEYWORDS: Record<SiteLocale, readonly string[]> = {
  "zh-CN": ["开源笔记", "Notion 替代", "Obsidian 替代", "印象笔记替代", "自托管笔记", "AI 笔记", "MCP 笔记"],
  "zh-TW": ["Notion 替代", "Obsidian 替代", "Evernote 替代", "開源筆記", "自託管筆記", "AI 筆記", "MCP 筆記"],
  "en-US": [
    "Notion alternative",
    "Obsidian alternative",
    "Evernote alternative",
    "open-source notes app",
    "self-hosted notes app",
    "AI notes app",
    "MCP notes",
  ],
  es: [
    "Alternativa a Notion",
    "Alternativa a Obsidian",
    "Alternativa a Evernote",
    "Notas de código abierto",
    "Notas autoalojadas",
    "Notas con IA",
  ],
  de: [
    "Notion Alternative",
    "Obsidian Alternative",
    "Evernote Alternative",
    "Open-Source Notizen",
    "Self-Hosted Notizen",
    "KI Notizen",
  ],
  fr: [
    "Alternative à Notion",
    "Alternative à Obsidian",
    "Alternative à Evernote",
    "Notes open source",
    "Notes auto-hébergées",
    "Notes IA",
  ],
  ja: [
    "Notion 代替",
    "Obsidian 代替",
    "Evernote 代替",
    "オープンソース ノート",
    "セルフホスト ノート",
    "AI ノート",
  ],
  pl: [
    "alternatywa dla Notion",
    "alternatywa dla Obsidian",
    "alternatywa dla Evernote",
    "otwartoźródłowa aplikacja do notatek",
    "samodzielnie hostowane notatki",
    "notatki z AI",
  ],
  ru: [
    "Альтернатива Notion",
    "Альтернатива Obsidian",
    "Альтернатива Evernote",
    "Заметки с открытым кодом",
    "Self-hosted заметки",
    "Заметки с ИИ",
  ],
};

const HOME_LABELS: Record<SiteLocale, string> = {
  "zh-CN": "首页",
  "zh-TW": "首頁",
  "en-US": "Home",
  es: "Inicio",
  de: "Startseite",
  fr: "Accueil",
  ja: "ホーム",
  pl: "Strona główna",
  ru: "Главная",
};

const FEATURE_LIST_ZH = [
  "经典三栏工作区与富文本 / Markdown 双模式编辑器，支持多窗口、正文内嵌白板块、书签与笔记引用卡片、可折叠代码块、大纲折叠与修订历史",
  "多模态富笔记：6 视图 AI 多维表格（表格/看板/日历/画廊/列表/图表，含公式、自动化、行笔记与公开表单）、Excalidraw 白板、节点插图思维导图、Mermaid 架构图、信息图与海报画布",
  "20+ 平台浏览器剪藏扩展，支持开放外部连接器协议与印象笔记 / Obsidian / Notion / 思源 / flomo / Joplin / Word（.docx） / CSV & XLSX 一键迁移",
  "内置原生 Remote MCP 与桌面端 ACP 协议（支持 Codex、Claude Code、Antigravity、OpenCode 等 11 款本机 Agent），以及内置录音自动转写、官方插件市场与跨端自动同步",
  "全平台（Web / macOS / Windows / Linux / iOS / Android）离线优先瞬时同步，支持官方托管云开箱即用，或免费自托管于 Cloudflare / Docker",
];

const FEATURE_LIST_EN = [
  "Classic three-pane workspace with dual-mode rich-text & Markdown editor, multi-window editing, inline Excalidraw whiteboard blocks, bookmark & note reference cards, collapsible code blocks, outline folding, and revision history",
  "Multi-modal rich notes: 6-view AI multi-dimensional tables (Grid, Board, Calendar, Gallery, List, Chart) with formulas, automations, row notes & public forms, Excalidraw whiteboards, node-image mind maps, Mermaid diagrams, infographics, and canvas posters",
  "Browser Web Clipper for 20+ platforms, an open external connector protocol, and one-click import from Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Word (.docx), Markdown, and CSV / XLSX",
  "Built-in native Remote MCP and desktop ACP protocols (11 local agents including Codex, Claude Code, Antigravity, and OpenCode), plus built-in voice recording with auto-transcription, an official plugin marketplace, and cross-device plugin auto-sync",
  "Offline-first instant sync across Web, macOS, Windows, Linux, iOS, and Android; ready on Official Cloud or free to self-host on Cloudflare / Docker",
];

export interface BreadcrumbInput {
  name: string;
  path: string;
}

export function normalizeSiteOrigin(site?: URL | string) {
  return (site ? site.toString() : SITE_ORIGIN).replace(/\/$/, "");
}

export function buildOrganization(siteOrigin = SITE_ORIGIN) {
  return {
    "@type": "Organization",
    "@id": `${siteOrigin}/#organization`,
    name: "EdgeEver",
    url: `${siteOrigin}/`,
    logo: {
      "@type": "ImageObject",
      url: `${siteOrigin}/icon-512.png`,
      width: 512,
      height: 512,
    },
    sameAs: [
      OFFICIAL_LINKS.github,
      OFFICIAL_LINKS.googlePlay,
      OFFICIAL_LINKS.appStore,
      OFFICIAL_LINKS.chromeWebStore,
      OFFICIAL_LINKS.firefoxAddons,
      OFFICIAL_LINKS.productHunt,
      OFFICIAL_LINKS.leeefReaderSite,
    ],
  };
}

export function buildHomeJsonLd(locale: SiteLocale, siteOrigin = SITE_ORIGIN) {
  const description = siteCopy[locale].layout.defaultDescription;
  const pageUrl = `${siteOrigin}${getLocalizedPath(locale, "/")}`;
  const isZh = locale === "zh-CN" || locale === "zh-TW";
  const keywords = [...HOME_KEYWORDS[locale]];

  return [
    buildOrganization(siteOrigin),
    {
      "@type": "WebSite",
      "@id": `${siteOrigin}/#website`,
      name: "EdgeEver",
      alternateName: isZh
        ? ["EdgeEver 开源笔记", "EdgeEver Notion Alternative", "EdgeEver Evernote Alternative"]
        : ["EdgeEver Notion Alternative", "EdgeEver Evernote Alternative", "EdgeEver Notes"],
      url: pageUrl,
      inLanguage: locale,
      description,
      keywords,
      publisher: { "@id": `${siteOrigin}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      "@id": `${siteOrigin}/#app`,
      name: "EdgeEver",
      alternateName: isZh ? "EdgeEver 开源笔记软件" : "EdgeEver Open-Source Notes App",
      description,
      applicationCategory: "ProductivityApplication",
      applicationSubCategory: "Note-Taking Application",
      operatingSystem: "macOS, Windows, Linux, iOS, Android, Web, Chrome, Edge, Firefox",
      softwareVersion: APP_VERSION,
      license: OFFICIAL_LINKS.license,
      isAccessibleForFree: true,
      inLanguage: locale,
      url: pageUrl,
      codeRepository: OFFICIAL_LINKS.github,
      downloadUrl: OFFICIAL_LINKS.releasesLatest,
      installUrl: OFFICIAL_LINKS.releasesLatest,
      image: `${siteOrigin}/icon-512.png`,
      author: { "@id": `${siteOrigin}/#organization` },
      offers: [
        {
          "@type": "Offer",
          name: isZh ? "开源自托管（AGPL-3.0）" : "Open-Source Self-Hosted (AGPL-3.0)",
          price: "0",
          priceCurrency: "USD",
          url: pageUrl,
        },
        {
          "@type": "Offer",
          name: "EdgeEver Cloud Pro",
          price: formatPriceAmount(
            isZh ? BASE_CLOUD_PLANS.pro.pricing.CNY.yearlyCents : BASE_CLOUD_PLANS.pro.pricing.USD.yearlyCents,
          ),
          priceCurrency: isZh ? "CNY" : "USD",
          url: `${siteOrigin}${getCanonicalContentPath(locale, "/pricing")}`,
        },
        {
          "@type": "Offer",
          name: "EdgeEver Cloud Ultra",
          price: formatPriceAmount(
            isZh ? BASE_CLOUD_PLANS.ultra.pricing.CNY.yearlyCents : BASE_CLOUD_PLANS.ultra.pricing.USD.yearlyCents,
          ),
          priceCurrency: isZh ? "CNY" : "USD",
          url: `${siteOrigin}${getCanonicalContentPath(locale, "/pricing")}`,
        },
      ],
      sameAs: [
        OFFICIAL_LINKS.github,
        OFFICIAL_LINKS.googlePlay,
        OFFICIAL_LINKS.appStore,
        OFFICIAL_LINKS.chromeWebStore,
        OFFICIAL_LINKS.firefoxAddons,
        OFFICIAL_LINKS.productHunt,
      ],
      keywords,
      featureList: isZh ? FEATURE_LIST_ZH : FEATURE_LIST_EN,
    },
  ];
}

export function buildBreadcrumbList(
  locale: SiteLocale,
  items: readonly BreadcrumbInput[],
  siteOrigin = SITE_ORIGIN,
) {
  const fullItems: BreadcrumbInput[] = [
    { name: HOME_LABELS[locale], path: getLocalizedPath(locale, "/") },
    ...items,
  ];

  return {
    "@type": "BreadcrumbList",
    itemListElement: fullItems.map((item, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: item.name,
      item: new URL(item.path, `${siteOrigin}/`).toString(),
    })),
  };
}

export function buildTechArticle(options: {
  locale: SiteLocale;
  headline: string;
  description: string;
  url: string;
  image?: string;
  siteOrigin?: string;
}) {
  const siteOrigin = options.siteOrigin || SITE_ORIGIN;
  return {
    "@type": "TechArticle",
    headline: options.headline,
    description: options.description,
    url: options.url,
    mainEntityOfPage: {
      "@type": "WebPage",
      "@id": options.url,
    },
    inLanguage: options.locale,
    ...(options.image ? { image: options.image } : {}),
    author: { "@id": `${siteOrigin}/#organization` },
    publisher: { "@id": `${siteOrigin}/#organization` },
  };
}

export function getCanonicalContentLocale(locale: SiteLocale): (typeof CANONICAL_CONTENT_LOCALES)[number] {
  return locale === "zh-CN" || locale === "zh-TW" ? "zh-CN" : "en-US";
}

export function getCanonicalContentPath(locale: SiteLocale, pathname: string) {
  return getLocalizedPath(getCanonicalContentLocale(locale), pathname);
}
