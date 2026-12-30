import type { SiteLocale } from "../i18n";

export type PlatformId =
  | "macos"
  | "windows"
  | "linux"
  | "ios"
  | "android"
  | "web"
  | "clipper";

export interface HomePlatformItem {
  id: PlatformId;
  label: string;
  caption: string;
  cta: string;
  badge?: string;
}

export interface HomePillarItem {
  id: "writing" | "ai" | "rich" | "sovereignty";
  tone: "blue" | "purple" | "sage" | "amber";
  eyebrow?: string;
  title: string;
  bullets: [string, string, string];
  caption: string;
}

export interface HomeQuickFeatureItem {
  icon: string;
  lead: string;
  body: string;
}

export interface HomeBentoCardCopy {
  title: string;
  desc: string;
  badge?: string;
}

export interface HomeEditorialCopy {
  hero: {
    headlinePrefix: string;
    headlineAccent: string;
    headlineSuffix: string;
    subtitle: string;
    platforms: HomePlatformItem[];
    cloudCta: string;
    pricingLinkLabel: string;
    demoCta: string;
    deployCta: string;
    migrationCta: string;
    migrationSub: string;
    trustItems: [
      { title: string; sub: string },
      { title: string; sub: string },
      { title: string; sub: string },
    ];
    iosNotice: string | null;
  };
  intro: {
    heading: string;
    body: string;
  };
  pillars: [HomePillarItem, HomePillarItem, HomePillarItem, HomePillarItem];
  more: {
    heading: string;
    subheading: string;
    quickList: [
      HomeQuickFeatureItem,
      HomeQuickFeatureItem,
      HomeQuickFeatureItem,
      HomeQuickFeatureItem,
      HomeQuickFeatureItem,
    ];
    cards: {
      diagrams: HomeBentoCardCopy;
      clipper: HomeBentoCardCopy;
      tables: HomeBentoCardCopy;
      whiteboard: HomeBentoCardCopy;
      plugins: HomeBentoCardCopy;
      math: HomeBentoCardCopy & {
        noteTitle: string;
        noteIntro: string;
        noteHighlight: string;
        noteCaption: string;
      };
    };
  };
  deploy: {
    heading: string;
    subheading: string;
    cloud: {
      title: string;
      badge: string;
      tagline: string;
      points: [string, string, string, string];
      price: string;
      originalPrice: string;
      unit: string;
      promoTag: string;
      priceNote: string;
      cta: string;
      secondaryCta: string;
    };
    cloudflare: {
      title: string;
      badge: string;
      points: [string, string, string, string, string, string];
      price: string;
      unit: string;
      priceNote: string;
      cta: string;
      secondaryCta: string;
    };
    docker: {
      title: string;
      badge: string;
      points: [string, string, string, string, string, string];
      commandLabel: string;
      copyLabel: string;
      copiedLabel: string;
      footnote: string;
      cta: string;
    };
  };
  community: {
    heading: string;
    subheading: string;
    showcaseCta: string;
    comparisonCta: string;
    links: {
      github: string;
      telegram: string;
      demo: string;
    };
    techHeading: string;
  };
}

export const homeEditorialCopy: Record<SiteLocale, HomeEditorialCopy> = {
  "zh-CN": {
    hero: {
      headlinePrefix: "AI 原生的",
      headlineAccent: "开源云笔记",
      headlineSuffix: "",
      subtitle:
        "支持多端瞬时同步，保留经典三栏效率，内置多维表格、白板、图表与原生 MCP / ACP。支持官方托管云开箱即用，也可免费自托管于 Cloudflare 或 Docker。",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + 本地 SQLite，支持多窗口与本机 ACP", cta: "下载 macOS 版" },
        { id: "windows", label: "Windows", caption: "x64 客户端，支持资源管理器右键发送与自动更新", cta: "下载 Windows 版" },
        { id: "linux", label: "Linux", caption: "x64 AppImage Preview，支持离线镜像与自动更新", cta: "下载 Linux 版" },
        { id: "ios", label: "iOS", caption: "原生 SwiftUI 架构，支持系统分享剪藏与离线编辑", cta: "前往 App Store" },
        { id: "android", label: "Android", caption: "Google Play 与签名 APK，支持离线编辑与微信文章剪藏", cta: "前往 Google Play" },
        { id: "web", label: "Web", caption: "免安装浏览器工作台，登录官方托管云即刻全端同步", cta: "打开官方托管云", badge: "CLOUD" },
        { id: "clipper", label: "剪藏插件", caption: "Chrome / Edge / Firefox 全上架，支持 20+ 平台深度解析", cta: "安装浏览器插件" },
      ],
      cloudCta: "免费试用官方云",
      pricingLinkLabel: "查看方案与定价",
      demoCta: "体验在线演示",
      deployCta: "一键 AI 部署",
      migrationCta: "第三方笔记一键迁入",
      migrationSub: "支持 Evernote、Obsidian、Notion、思源、flomo、Joplin、Word（.docx）、Markdown 与 CSV / XLSX",
      trustItems: [
        { title: "100% 开源", sub: "AGPL-3.0 协议 · 架构透明" },
        { title: "不限设备数", sub: "全平台客户端 · 离线 SQLite" },
        { title: "云端或自托管", sub: "官方托管云 · Cloudflare · Docker" },
      ],
      iosNotice: "注：iOS 客户端需使用非中国大陆区 Apple ID 从 App Store 下载。",
    },
    intro: {
      heading: "自然书写，安心沉淀",
      body: "没有臃肿广告、设备上限或昂贵订阅。用熟悉的经典三栏记录日常灵感，也随时借助 AI 与开放协议把笔记编织成长期知识库。",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "经典三栏，自然写作",
        bullets: [
          "目录树、笔记列表与编辑器经典三栏布局，万篇笔记依然轻快流畅，支持专注模式页宽/缩放与桌面端多窗口编辑。",
          "富文本所见即所得与 Markdown 源码一键切换，内置模板库、可折叠代码块、Excel/WPS 表格直粘、正则查找替换、大纲折叠与版本历史。",
          "正文内直接嵌入 Excalidraw 白板块、外部书签卡片、带章节锚点的笔记引用卡片及 Bilibili/YouTube 视频，并支持中文分词检索与自定义排版。",
        ],
        caption: "经典三栏工作区 · 富文本 / Markdown 双视图",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI 原生，双协议深度协同",
        bullets: [
          "内置 Remote MCP 与开放外部连接器协议，支持按笔记本白名单精细授权、多维表格公式/自动化读写及附件读取下载。",
          "桌面端通过 ACP 直连 11 款本机 Agent（Codex、Claude Code、Antigravity、OpenCode、OpenClaw 等），侧边栏即可切换模型与思考强度。",
          "常驻 AI 伴侣侧边栏支持向导式 BYOK（OpenAI、Claude、Gemini 等）与加密自定义请求头，随时总结、润色、翻译与分段续写。",
        ],
        caption: "桌面端本机 ACP Agent 与 Remote MCP 协同",
      },
      {
        id: "rich",
        tone: "sage",
        title: "多模态富笔记与创作者排版",
        bullets: [
          "一站式创作 6 视图 AI 多维表格（含公式、自动化、行笔记与公开表单）、独立/正文内嵌白板、节点插图思维导图、流程图、信息图与海报。",
          "一键复制为带内联样式的富文本，直接粘贴到微信公众号、知乎、X Articles 或 Substack。",
          "内置精美长图主题与多格式导出（PNG、Markdown、HTML、PDF、XLSX），让笔记一步到位变成作品。",
        ],
        caption: "AI 图表、海报画布与创作者一键排版",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "多端瞬时同步与完整数据主权",
        bullets: [
          "覆盖 Web、macOS、Windows、Linux、iOS、Android 与三端剪藏插件，全端内置 9 种界面语言；移动端支持 / 斜杠菜单、文档大纲与原生多维表格浏览。",
          "客户端离线优先 SQLite 镜像，支持桌面端定时本地备份、.edgeever.enc 加密与 WebDAV 异地同步。",
          "标准明文 Markdown + 附件无损 ZIP 导入导出，原生 GUI 一键迁入 Evernote、Obsidian、Notion、Word（.docx）与 CSV/XLSX。",
        ],
        caption: "原生第三方笔记迁移与无损 ZIP 归档",
      },
    ],
    more: {
      heading: "不止于此",
      subheading: "把高频刚需做扎实，让进阶能力在你需要时自然浮现。",
      quickList: [
        {
          icon: "bx:bx-copy-alt",
          lead: "公众号与专栏一键粘贴。",
          body: "保留排版层级与图片，直接复制到微信公众平台、知乎与主流博客编辑器。",
        },
        {
          icon: "bx:bx-file",
          lead: "大附件续传与原生回写。",
          body: "支持最高 1 GiB 分片上传、PDF/Word 预览、移动端原生视频直放与 QuickLook、批量清理及桌面端本机编辑自动回写。",
        },
        {
          icon: "bx:bx-globe",
          lead: "知识库建站与加密分享。",
          body: "一键把整本笔记本发布为带目录树与时间排序的独立站点，或生成支持宽屏阅读、密码与阅览计数的单篇分享。",
        },
        {
          icon: "bx:bx-shield-quarter",
          lead: "多账号隔离与 TOTP 2FA。",
          body: "单实例支持多账号独立工作区、成员生命周期管理、实例内只读共享、防爆破限流与完整会话管理。",
        },
        {
          icon: "bx:bx-microphone",
          lead: "内置语音录制与 AI 转写。",
          body: "Web 与桌面端支持直接录音并开启自动转写，亦支持本地抽取音视频切片转写与音频倍速播放。",
        },
      ],
      cards: {
        diagrams: {
          title: "AI 思维导图与架构图",
          desc: "一句话生成可交互思维导图（支持节点插图与独立缩放预览）及 Mermaid 流程图、时序图和架构图，支持自动布局与矢量导出。",
        },
        clipper: {
          title: "20+ 平台深度网页剪藏",
          desc: "精准提取微信公众号、小红书、X、知乎、Reddit、GitHub、LINUX DO、小众软件论坛、美卡论坛、暴雪论坛、Figma 论坛、Shopify 社区、飞书文档、YouTube、B 站等正文与图片。",
        },
        tables: {
          title: "6 视图 AI 多维表格、公式自动化与表单",
          desc: "提示词生成结构化业务表，内置表格、看板、日历、画廊、列表、图表 6 种视图，支持公式、自动化、行笔记、CSV/XLSX 导入导出与免登录收集表单。",
        },
        whiteboard: {
          title: "白板、内嵌画布与画布海报",
          desc: "支持独立 Excalidraw 无限白板与正文内嵌白板块，同时提供原生画布海报笔记与 AI 信息图，双击即改封面配图。",
        },
        plugins: {
          title: "官方插件市场、自动同步与无代码主题",
          desc: "内置官方插件市场并支持 GitHub / Manifest 一键安装，已安装插件及启停状态在 Web 与桌面端自动同步（内置 EdgeEver Tasks、EdgeEver AI Memory 等官方插件）；通过 @edgeever/plugin-api 扩展能力并用 JSON 主题定制外观。",
        },
        math: {
          title: "数学公式与代码高亮",
          desc: "原生 KaTeX 数学与化学公式渲染，搭配多语言语法高亮与双视图源码无损保留。",
          noteTitle: "巴塞尔问题 · KaTeX 原生渲染",
          noteIntro: "当 p = 2 > 1 时级数",
          noteHighlight: "收敛",
          noteCaption: "欧拉给出的精确解析解：",
        },
      },
    },
    deploy: {
      heading: "开始使用",
      subheading: "核心功能 100% 开源一致，数据随时无损互通。按你的习惯选择官方托管云或免费自托管。",
      cloud: {
        title: "官方托管云",
        badge: "开箱即用 · 零配置",
        tagline: "不想折腾 Cloudflare、绑卡开 R2、个人域名或 VPS？登录即享全端实时同步与稳定托管。",
        points: [
          "1 分钟开通独立云端空间，全平台客户端不限设备实时同步",
          "Pro 10 GB / Ultra 50 GB 附件空间（单文件 1 GiB）与独立公开分享域",
          "云端防误删与时间点恢复，历史付费用户到期永不自动删数据",
          "绝不锁定数据，随时一键无损导出迁回自托管，直接支持开源持续维护",
        ],
        price: "¥96",
        originalPrice: "¥128",
        unit: "/ 年起",
        promoTag: "新年早鸟 75 折",
        priceNote: "提供 30 天免费试用 · 单次年付绝不自动续费 · 14 天全额退款",
        cta: "立即免费试用",
        secondaryCta: "查看完整方案与定价",
      },
      cloudflare: {
        title: "Cloudflare 自托管",
        badge: "推荐 · 零服务器",
        points: [
          "无需购买 VPS 或维护服务器与 SSL 证书",
          "个人日常可稳定运行于 Cloudflare 免费额度内（约 15 万短笔记 + 5 万图片）",
          "支持 AI Agent 引导或 7 步网页完成 Fork + Workers Builds 自动部署",
          "GitHub Actions 定时同步上游稳定版本与修复",
          "支持绑定个人自定义域名与 S3 兼容存储扩展",
          "包含完整全平台同步、Web 端与 Remote MCP 能力",
        ],
        price: "¥0",
        unit: "/ 月",
        priceNote: "依托 Cloudflare Workers、D1 与 R2 免费额度",
        cta: "查看 AI 一键部署指南",
        secondaryCta: "手动 7 步部署文档",
      },
      docker: {
        title: "Docker 私有部署",
        badge: "VPS / NAS",
        points: [
          "与 Cloudflare 版本共用同一套前后端、API、鉴权与 MCP 代码",
          "一行安装脚本自动生成密码并启动 Docker Compose",
          "基于本地 SQLite + 本地文件或 S3 兼容对象存储，容量无上限",
          "原生支持 amd64 与 arm64，适合 VPS、NAS 与家庭服务器",
          "默认支持每日自动更新，也可随时运行 update.sh 手动升级",
          "适合百万级笔记、大体积附件与完全私有内网部署",
        ],
        commandLabel: "一行命令快速启动",
        copyLabel: "复制命令",
        copiedLabel: "已复制",
        footnote: "部署后可通过 ~/edgeever/update.sh 随时更新",
        cta: "查看完整 Docker 指南",
      },
    },
    community: {
      heading: "指南、案例与开源社区",
      subheading: "动手前先看真机实操，或在 GitHub 与 Telegram 交流你的知识库工作流。",
      showcaseCta: "浏览 20 个真机案例演示",
      comparisonCta: "开源笔记应用横向对比",
      links: {
        github: "GitHub 仓库",
        telegram: "Telegram 交流群",
        demo: "在线演示",
      },
      techHeading: "基于现代且高效的技术栈构建",
    },
  },

  "zh-TW": {
    hero: {
      headlinePrefix: "AI 原生的",
      headlineAccent: "開源雲端筆記",
      headlineSuffix: "",
      subtitle:
        "支援多端瞬時同步，保留經典三欄效率，內建多維表格、白板、圖表與原生 MCP / ACP。支援官方託管雲開箱即用，也可免費自託管於 Cloudflare 或 Docker。",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + 本機 SQLite，支援多視窗與本機 ACP", cta: "下載 macOS 版" },
        { id: "windows", label: "Windows", caption: "x64 用戶端，支援檔案總管右鍵傳送與自動更新", cta: "下載 Windows 版" },
        { id: "linux", label: "Linux", caption: "x64 AppImage Preview，支援離線鏡像與自動更新", cta: "下載 Linux 版" },
        { id: "ios", label: "iOS", caption: "原生 SwiftUI 架構，支援系統分享剪藏與離線編輯", cta: "前往 App Store" },
        { id: "android", label: "Android", caption: "Google Play 與簽名 APK，支援離線編輯與文章剪藏", cta: "前往 Google Play" },
        { id: "web", label: "Web", caption: "免安裝瀏覽器工作台，登入官方託管雲即刻全端同步", cta: "開啟官方託管雲", badge: "CLOUD" },
        { id: "clipper", label: "剪藏外掛", caption: "Chrome / Edge / Firefox 全上架，支援 20+ 平台深度解析", cta: "安裝瀏覽器外掛" },
      ],
      cloudCta: "免費試用官方雲",
      pricingLinkLabel: "查看方案與定價",
      demoCta: "體驗線上演示",
      deployCta: "一鍵 AI 部署",
      migrationCta: "第三方筆記一鍵匯入",
      migrationSub: "支援 Evernote、Obsidian、Notion、思源、flomo、Joplin、Word（.docx）、Markdown 與 CSV / XLSX",
      trustItems: [
        { title: "100% 開源", sub: "AGPL-3.0 授權 · 架構透明" },
        { title: "不限裝置數", sub: "全平台用戶端 · 離線 SQLite" },
        { title: "雲端或自託管", sub: "官方託管雲 · Cloudflare · Docker" },
      ],
      iosNotice: "註：iOS 用戶端需使用非中國大陸區 Apple ID 從 App Store 下載。",
    },
    intro: {
      heading: "自然書寫，安心沉澱",
      body: "沒有臃腫廣告、裝置上限或昂貴訂閱。用熟悉的經典三欄記錄日常靈感，也能隨時透過 AI 與開放協定累積長期知識庫。",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "經典三欄，自然寫作",
        bullets: [
          "目錄樹、筆記清單與編輯器經典三欄版面，萬篇筆記依舊輕快流暢，支援專注模式頁寬/縮放與桌面端多視窗編輯。",
          "富文本所見即所得與 Markdown 原始碼一鍵切換，內建範本庫、可摺疊程式碼區塊、Excel/WPS 表格直貼、正則尋找取代、大綱摺疊與版本歷史。",
          "內文直接嵌入 Excalidraw 白板區塊、外部書籤卡片、帶章節錨點的筆記引用卡片與 Bilibili/YouTube 影片，並支援中文斷詞檢索與自訂排版。",
        ],
        caption: "經典三欄工作區 · 富文本 / Markdown 雙檢視",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI 原生，雙協定深度協同",
        bullets: [
          "內建 Remote MCP 與開放外部連接器協議，支援依筆記本白名單授權、多維表格公式/自動化讀寫與附件讀取下載。",
          "桌面端透過 ACP 直連 11 款本機 Agent（Codex、Claude Code、Antigravity、OpenCode、OpenClaw 等），側邊欄即可切換模型與思考強度。",
          "常駐 AI 伴侶側邊欄支援精靈式 BYOK（OpenAI、Claude、Gemini 等）與加密自訂請求標頭，隨時摘要、潤飾、翻譯與分段續寫。",
        ],
        caption: "桌面端本機 ACP Agent 與 Remote MCP 協同",
      },
      {
        id: "rich",
        tone: "sage",
        title: "多模態富筆記與創作者排版",
        bullets: [
          "一站式建立 6 視圖 AI 多維表格（含公式、自動化、列筆記與公開表單）、獨立/內文嵌入白板、節點插圖心智圖、流程圖、資訊圖與海報。",
          "一鍵複製為帶內聯樣式的富文本，直接貼到微信公眾號、知乎、X Articles 或 Substack。",
          "內建精美長圖主題與多格式匯出（PNG、Markdown、HTML、PDF、XLSX），讓筆記輕鬆變成作品。",
        ],
        caption: "AI 圖表、海報畫布與創作者一鍵排版",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "多端瞬時同步與完整資料主權",
        bullets: [
          "涵蓋 Web、macOS、Windows、Linux、iOS、Android 與三大瀏覽器剪藏外掛，全端內建 9 種介面語言；行動端支援 / 斜線選單、文件大綱與原生多維表格瀏覽。",
          "用戶端離線優先 SQLite 鏡像，支援桌面端排程本機備份、.edgeever.enc 加密與 WebDAV 異地同步。",
          "標準純文字 Markdown + 附件無損 ZIP 匯入匯出，原生 GUI 一鍵遷移 Evernote、Obsidian、Notion、Word（.docx）與 CSV/XLSX。",
        ],
        caption: "原生第三方筆記遷移與無損 ZIP 歸檔",
      },
    ],
    more: {
      heading: "不止於此",
      subheading: "把高頻剛需打磨紮實，讓進階能力在需要時自然浮現。",
      quickList: [
        {
          icon: "bx:bx-copy-alt",
          lead: "富文本一鍵貼上發布。",
          body: "保留排版層級與圖片，直接複製到部落格、微信公眾號、Substack 與各大平台編輯器。",
        },
        {
          icon: "bx:bx-file",
          lead: "大附件續傳與原生回寫。",
          body: "支援最高 1 GiB 分片上傳、PDF/Word 預覽、行動端原生影片直放與 QuickLook、批次清理及桌面端本機編輯自動回寫。",
        },
        {
          icon: "bx:bx-globe",
          lead: "知識庫建站與加密分享。",
          body: "一鍵將整本筆記本發佈為帶目錄樹與時間排序的獨立網站，或產生支援寬螢幕閱讀、密碼與到期日的單篇分享連結。",
        },
        {
          icon: "bx:bx-shield-quarter",
          lead: "多帳號隔離與 TOTP 2FA。",
          body: "單一實例支援多帳號獨立空間、成員生命週期管理、內部唯讀共享、防暴力破解限流與完整工作階段管理。",
        },
        {
          icon: "bx:bx-microphone",
          lead: "內建語音錄製與 AI 轉寫。",
          body: "Web 與桌面端支援直接錄音並開啟自動轉寫，亦支援本機抽取影音切片轉寫與音訊倍速播放。",
        },
      ],
      cards: {
        diagrams: {
          title: "AI 心智圖與架構圖",
          desc: "一句話產生互動心智圖（支援節點插圖與獨立縮放預覽）及 Mermaid 流程圖、循序圖與架構圖，支援自動排版與向量匯出。",
        },
        clipper: {
          title: "20+ 平台深度網頁剪藏",
          desc: "精準擷取微信公眾號、小紅書、X、知乎、Reddit、GitHub、LINUX DO、小眾軟體論壇、美卡論壇、暴雪論壇、Figma 論壇、Shopify 社群、飛書文件、YouTube 等正文與圖片。",
        },
        tables: {
          title: "6 視圖 AI 多維表格、公式自動化與表單",
          desc: "提示詞建立結構化資料表，內建表格、看板、日曆、畫廊、列表、圖表 6 種視圖，支援公式、自動化、列筆記、CSV/XLSX 匯入匯出與免登入表單。",
        },
        whiteboard: {
          title: "白板、內嵌畫布與畫布海報",
          desc: "支援獨立 Excalidraw 無限白板與內文嵌入白板區塊，另提供原生海報畫布與 AI 資訊圖，雙擊即可編修。",
        },
        plugins: {
          title: "官方外掛市集、自動同步與無程式碼主題",
          desc: "內建官方外掛市集並支援 GitHub / Manifest 一鍵安裝，已安裝外掛與啟停狀態在 Web 與桌面端自動同步（內建 EdgeEver Tasks、EdgeEver AI Memory 等官方外掛）；透過 @edgeever/plugin-api 擴充能力並以 JSON 主題自訂外觀。",
        },
        math: {
          title: "數學公式與程式碼高亮",
          desc: "原生 KaTeX 數學與化學公式渲染，搭配多語言語法高亮與雙檢視原始碼保留。",
          noteTitle: "巴塞爾問題 · KaTeX 原生渲染",
          noteIntro: "當 p = 2 > 1 時級數",
          noteHighlight: "收斂",
          noteCaption: "歐拉給出的精確解析解：",
        },
      },
    },
    deploy: {
      heading: "開始使用",
      subheading: "核心功能 100% 開源一致，資料隨時無損互通。依你的習慣選擇官方託管雲或免費自託管。",
      cloud: {
        title: "官方託管雲",
        badge: "開箱即用 · 零設定",
        tagline: "不想折騰 Cloudflare、綁卡開 R2、個人網域或 VPS？登入即享全端即時同步與穩定託管。",
        points: [
          "1 分鐘開通獨立雲端空間，全平台用戶端不限裝置即時同步",
          "Pro 10 GB / Ultra 50 GB 附件空間（單檔 1 GiB）與獨立公開分享網域",
          "雲端防誤刪與時間點恢復，歷史付費使用者到期永不自動刪資料",
          "絕不鎖定資料，隨時一鍵無損匯出遷回自託管，直接支持開源持續維護",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ 年起",
        promoTag: "新年早鳥 75 折",
        priceNote: "提供 30 天免費試用 · 單次年付絕不自動續費 · 14 天全額退款",
        cta: "立即免費試用",
        secondaryCta: "查看完整方案與定價",
      },
      cloudflare: {
        title: "Cloudflare 自託管",
        badge: "推薦 · 零伺服器",
        points: [
          "無須購買 VPS 或維護伺服器與 SSL 憑證",
          "個人日常可穩定運行於 Cloudflare 免費額度內（約 15 萬短筆記 + 5 萬圖片）",
          "支援 AI Agent 引導或 7 步網頁完成 Fork + Workers Builds 自動部署",
          "GitHub Actions 定期同步上游穩定版本與修復",
          "支援綁定個人自訂網域與 S3 相容儲存擴充",
          "包含完整全平台同步、Web 端與 Remote MCP 能力",
        ],
        price: "NT$0",
        unit: "/ 月",
        priceNote: "依託 Cloudflare Workers、D1 與 R2 免費額度",
        cta: "查看 AI 一鍵部署指南",
        secondaryCta: "手動 7 步部署文件",
      },
      docker: {
        title: "Docker 私有部署",
        badge: "VPS / NAS",
        points: [
          "與 Cloudflare 版本共用同一套前後端、API、驗證與 MCP 程式碼",
          "一行安裝腳本自動產生密碼並啟動 Docker Compose",
          "基於本機 SQLite + 本機檔案或 S3 相容物件儲存，容量無上限",
          "原生支援 amd64 與 arm64，適合 VPS、NAS 與家庭伺服器",
          "預設每日自動更新，也可隨時執行 update.sh 手動升級",
          "適合百萬級筆記、大型附件與完全私有內網部署",
        ],
        commandLabel: "一行指令快速啟動",
        copyLabel: "複製指令",
        copiedLabel: "已複製",
        footnote: "部署後可透過 ~/edgeever/update.sh 隨時更新",
        cta: "查看完整 Docker 指南",
      },
    },
    community: {
      heading: "指南、案例與開源社群",
      subheading: "先看真機實作演示，或在 GitHub 與 Telegram 交流你的知識庫工作流。",
      showcaseCta: "瀏覽 20 個真機案例演示",
      comparisonCta: "開源筆記應用橫向對比",
      links: {
        github: "GitHub 儲存庫",
        telegram: "Telegram 交流群",
        demo: "線上演示",
      },
      techHeading: "基於現代且高效的技術棧構建",
    },
  },

  "en-US": {
    hero: {
      headlinePrefix: "AI-native open-source ",
      headlineAccent: "cloud notes",
      headlineSuffix: "",
      subtitle:
        "Instant all-platform sync in a classic three-pane workspace, with rich visual notes and native MCP & ACP. Ready to use on Official Cloud, or self-hosted free on Cloudflare or Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + local SQLite, multi-window & native ACP", cta: "Download for macOS" },
        { id: "windows", label: "Windows", caption: "Windows x64 desktop client with local SQLite & auto-updates", cta: "Download for Windows" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview with offline mirror & updates", cta: "Download for Linux" },
        { id: "ios", label: "iOS", caption: "Native SwiftUI app with share-sheet clipping & offline edits", cta: "Get on App Store" },
        { id: "android", label: "Android", caption: "Google Play & signed APK with offline editing & share sheet", cta: "Get on Google Play" },
        { id: "web", label: "Web", caption: "Full responsive browser workspace — sign in on Official Cloud", cta: "Open Official Cloud", badge: "CLOUD" },
        { id: "clipper", label: "Clipper", caption: "Chrome, Edge & Firefox extensions with 20+ site parsers", cta: "Install Web Clipper" },
      ],
      cloudCta: "Try Cloud Free",
      pricingLinkLabel: "View Pricing",
      demoCta: "Live Demo",
      deployCta: "Deploy with AI",
      migrationCta: "Migrate from third-party apps",
      migrationSub: "One-click import from Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Word (.docx), Markdown & CSV / XLSX",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Transparent stack" },
        { title: "Unlimited Devices", sub: "Native apps · Offline SQLite" },
        { title: "Cloud or Self-Hosted", sub: "Official Cloud · Cloudflare · Docker" },
      ],
      iosNotice: null,
    },
    intro: {
      heading: "Write naturally",
      body: "No ads, no device caps, and no subscription lock-in. EdgeEver brings back the effortless focus of a classic three-pane notebook—upgraded with open data and native AI agents.",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "Classic three-pane writing",
        bullets: [
          "Familiar tree view, note list, and distraction-free editor that stays fast past 10,000+ notes, with focus-mode page widths, zoom, and desktop multi-window editing.",
          "Switch seamlessly between WYSIWYG rich text and Markdown source, with templates, collapsible code blocks, Excel/WPS table paste, regex find/replace, foldable outlines, and revision history.",
          "Embed Excalidraw whiteboard blocks, external bookmark cards, note reference cards with heading anchors, and Bilibili/YouTube videos inline, backed by full-text search and custom typography.",
        ],
        caption: "Three-pane workspace · Dual WYSIWYG & Markdown editor",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI-native collaboration",
        bullets: [
          "Built-in Remote MCP with per-notebook whitelists, table view/formula/automation read/write, attachment downloads, and an open external connector protocol.",
          "Desktop ACP drives 11 local agents—Codex, Claude Code, Antigravity, OpenCode, OpenClaw, and more—with model and thinking-level controls right in the sidebar.",
          "Companion AI sidebar with guided BYOK setup (OpenAI, Anthropic, Gemini & custom endpoints), encrypted custom headers, summaries, edits, and translations.",
        ],
        caption: "Local ACP agents & Remote MCP integration",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Rich visual notes & publishing",
        bullets: [
          "Go beyond prose with 6-view AI multi-dimensional tables (formulas, automations, row notes & public forms), standalone & inline whiteboards, node-image mind maps, diagrams, infographics, and posters.",
          "Copy as styled rich text to paste straight into WeChat, Substack, X Articles, and blogs with images preserved.",
          "Publish entire notebooks as standalone knowledge-base websites, or export curated long-image posters, Markdown, HTML, PDF, and XLSX.",
        ],
        caption: "Mind maps, posters & one-click rich publishing",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "All-platform sync & ownership",
        bullets: [
          "Official apps for Web, macOS, Windows, Linux, iOS, Android, and Web Clipper in 9 UI languages; mobile adds `/` slash menus, document outlines, and native table views.",
          "Offline-first SQLite mirrors with scheduled desktop backups, optional .edgeever.enc encryption, and WebDAV off-site sync.",
          "Lossless plaintext Markdown + attachment ZIP archives, plus one-click GUI migration from Evernote, Obsidian, Notion, Word (.docx), and CSV/XLSX.",
        ],
        caption: "Native migration & lossless ZIP backups",
      },
    ],
    more: {
      heading: "And so much more",
      subheading: "Thoughtful power features that stay out of your way until the moment you need them.",
      quickList: [
        {
          icon: "bx:bx-copy-alt",
          lead: "Copy as rich text.",
          body: "Preserve headings, formatting, and images when pasting into blogs, newsletters, and social editors.",
        },
        {
          icon: "bx:bx-file",
          lead: "Resumable large attachments.",
          body: "5 MiB multipart uploads up to 1 GiB, inline PDF/Word previews, native mobile video playback & QuickLook, batch cleanup, and desktop native-app edit writeback.",
        },
        {
          icon: "bx:bx-globe",
          lead: "Publish sites & share links.",
          body: "Turn notebooks into password-optional static sites with time-sorted chapters, or share single notes with wide reading mode, custom slugs, expiry dates, and raw Markdown.",
        },
        {
          icon: "bx:bx-shield-quarter",
          lead: "Multi-account & TOTP 2FA.",
          body: "Isolated workspaces per account, full member lifecycle management, internal read-only sharing, rate limiting, and active session control.",
        },
        {
          icon: "bx:bx-microphone",
          lead: "Built-in voice recording & AI transcription.",
          body: "Record audio directly on web and desktop with an auto-transcription toggle, plus client-side media extraction and inline audio speed controls.",
        },
      ],
      cards: {
        diagrams: {
          title: "AI Mind Maps & Diagrams",
          desc: "Generate interactive mind maps (with node images and lightbox zoom) and live Mermaid flowcharts, sequence, and architecture diagrams from a prompt.",
        },
        clipper: {
          title: "20+ Platform Web Clipper",
          desc: "Structured parsers for WeChat, X, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard Forums, Figma Forum, Shopify Community, YouTube, Medium, Substack, Feishu Docs, and more.",
        },
        tables: {
          title: "6-View AI Tables, Formulas & Forms",
          desc: "Prompt-to-database tables with Grid, Board, Calendar, Gallery, List, and Chart views—plus formulas, automations, row notes, CSV/XLSX import & export, and login-free forms.",
        },
        whiteboard: {
          title: "Whiteboards, Inline Canvases & Posters",
          desc: "Create standalone Excalidraw whiteboards or embed canvas blocks directly inside notes, alongside editable canvas posters and AI infographics.",
        },
        plugins: {
          title: "Official Plugin Marketplace, Auto-Sync & Themes",
          desc: "Built-in official plugin marketplace with one-click GitHub or Manifest install, auto-syncing installed plugins and enabled state across web and desktop (with official plugins like EdgeEver Tasks and EdgeEver AI Memory); extend via @edgeever/plugin-api and JSON themes.",
        },
        math: {
          title: "Math Formulas & Code",
          desc: "Crisp KaTeX math and chemical formulas alongside syntax-highlighted code blocks that preserve raw source.",
          noteTitle: "The Basel problem",
          noteIntro: "Since p = 2 > 1, the series",
          noteHighlight: "converges",
          noteCaption: "Euler worked out its exact value:",
        },
      },
    },
    deploy: {
      heading: "Get started",
      subheading: "100% feature parity across Official Cloud and self-hosting, with lossless data migration anytime.",
      cloud: {
        title: "Official Cloud",
        badge: "Zero Setup · Managed",
        tagline: "Skip Cloudflare setup, R2 billing cards, custom domains, or VPS management—sign in and sync instantly.",
        points: [
          "Private isolated workspace ready in ~1 minute across unlimited devices",
          "10 GB (Pro) / 50 GB (Ultra) storage (1 GiB/file) & isolated public share domain",
          "Cloud recovery backups — paid users’ data is never auto-deleted after expiry",
          "Zero lock-in: export losslessly to self-hosting anytime while funding open source",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ year",
        promoTag: "New Year · 25% off",
        priceNote: "Includes 30-day free trial · One-time annual pass, zero auto-renewal · 14-day refund",
        cta: "Start Free Trial",
        secondaryCta: "View full plans & pricing",
      },
      cloudflare: {
        title: "Cloudflare Serverless",
        badge: "Recommended · Zero VPS",
        points: [
          "No VPS to rent, patch, or manage SSL certificates for",
          "Fits comfortably in Cloudflare’s free tier (~150k short notes & ~50k images)",
          "Deploy via an AI Agent prompt or a 7-step browser walkthrough",
          "Automatic upstream release sync via GitHub Actions",
          "Attach your custom domain and optional S3-compatible object storage",
          "Full multi-device sync, web workspace, and Remote MCP included",
        ],
        price: "$0",
        unit: "/ month",
        priceNote: "Powered by Cloudflare Workers, D1 & R2 free allowances",
        cta: "Deploy with AI Agent",
        secondaryCta: "Manual 7-step guide",
      },
      docker: {
        title: "Docker Self-Hosted",
        badge: "VPS / NAS",
        points: [
          "Exact same frontend, API, auth, migrations, and MCP server as Cloudflare",
          "One-line installer generates credentials and starts Docker Compose",
          "SQLite + local disk or S3-compatible attachment storage with no hard caps",
          "Native amd64 & arm64 images for any VPS, NAS, or home server",
          "Automatic daily updates by default, or run ~/edgeever/update.sh anytime",
          "Built for massive archives, large files, and fully private networks",
        ],
        commandLabel: "Quick start command",
        copyLabel: "Copy",
        copiedLabel: "Copied",
        footnote: "Update anytime with ~/edgeever/update.sh on your server",
        cta: "Read full Docker guide",
      },
    },
    community: {
      heading: "Guides & community",
      subheading: "Explore 20 real-device showcases, migration playbooks, or join the community on GitHub and Telegram.",
      showcaseCta: "Explore 20 real-device showcases",
      comparisonCta: "Open-source note apps comparison",
      links: {
        github: "GitHub",
        telegram: "Telegram",
        demo: "Live Demo",
      },
      techHeading: "Built with a modern, efficient technology stack",
    },
  },

  es: {
    hero: {
      headlinePrefix: "Notas en la nube ",
      headlineAccent: "open source",
      headlineSuffix: " con IA",
      subtitle:
        "Sincronización instantánea multiplataforma en un espacio clásico de tres paneles, con notas visuales y MCP / ACP nativos. Listo en Cloud oficial o autohospedado gratis en Cloudflare o Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + SQLite local, multiventana y ACP nativo", cta: "Descargar para macOS" },
        { id: "windows", label: "Windows", caption: "Cliente x64 con SQLite local y actualizaciones automáticas", cta: "Descargar para Windows" },
        { id: "linux", label: "Linux", caption: "AppImage x64 Preview con copia offline y actualizaciones", cta: "Descargar para Linux" },
        { id: "ios", label: "iOS", caption: "App nativa SwiftUI con guardado compartido y edición offline", cta: "Abrir en App Store" },
        { id: "android", label: "Android", caption: "Google Play y APK firmado con edición offline y captura", cta: "Abrir en Google Play" },
        { id: "web", label: "Web", caption: "Espacio completo en el navegador con Cloud oficial", cta: "Abrir Cloud oficial", badge: "CLOUD" },
        { id: "clipper", label: "Clipper", caption: "Extensiones para Chrome, Edge y Firefox con 20+ sitios", cta: "Instalar Web Clipper" },
      ],
      cloudCta: "Probar Cloud gratis",
      pricingLinkLabel: "Ver precios",
      demoCta: "Demo en vivo",
      deployCta: "Desplegar con IA",
      migrationCta: "Migrar desde otras apps",
      migrationSub: "Importación en un clic desde Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Word (.docx), Markdown y CSV / XLSX",
      trustItems: [
        { title: "100% Código Abierto", sub: "AGPL-3.0 · Arquitectura abierta" },
        { title: "Sin límite de dispositivos", sub: "Apps nativas · SQLite offline" },
        { title: "Cloud o autoalojado", sub: "Cloud oficial · Cloudflare · Docker" },
      ],
      iosNotice: null,
    },
    intro: {
      heading: "Escribe con naturalidad",
      body: "Sin anuncios, sin límites de dispositivos ni suscripciones cerradas. EdgeEver recupera la agilidad clásica de tres paneles con datos abiertos e IA nativa.",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "Tres paneles clásicos y fluidos",
        bullets: [
          "Árbol de cuadernos, lista de notas y editor fluido incluso con 10.000+ notas, con ancho/zoom en modo enfoque y múltiples ventanas en escritorio.",
          "Alterna al instante entre WYSIWYG y Markdown, con plantillas, bloques de código plegables, pegado directo de tablas Excel/WPS, regex, esquema plegable e historial.",
          "Incrusta pizarras Excalidraw, tarjetas de marcadores, referencias a notas con anclas y vídeos de Bilibili/YouTube, junto con búsqueda de texto completo y tipografía personalizable.",
        ],
        caption: "Espacio de tres paneles · Editor dual WYSIWYG y Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Colaboración nativa con IA",
        bullets: [
          "Remote MCP con permisos por cuaderno, lectura/escritura de fórmulas y automatizaciones de tablas, descarga de adjuntos y protocolo abierto de conectores externos.",
          "ACP en escritorio conecta 11 agentes locales (Codex, Claude Code, Antigravity, OpenCode, OpenClaw y más) con selector de modelo y nivel de razonamiento.",
          "Barra lateral de IA BYOK guiada (OpenAI, Claude, Gemini) con encabezados personalizados cifrados para resumir, corregir y traducir.",
        ],
        caption: "Agentes ACP locales e integración Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Notas visuales y publicación",
        bullets: [
          "Crea tablas IA de 6 vistas (fórmulas, automatizaciones, notas de fila y formularios), pizarras independientes o incrustadas, mapas mentales con imágenes, diagramas, infografías y pósteres.",
          "Copia texto enriquecido listo para pegar en blogs, Substack o editores sociales conservando formato e imágenes.",
          "Publica cuadernos enteros como sitios web estáticos o exporta pósteres, Markdown, HTML, PDF y XLSX.",
        ],
        caption: "Mapas mentales, pósteres y publicación en un clic",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Sincronización y soberanía total",
        bullets: [
          "Clientes oficiales para Web, macOS, Windows, Linux, iOS, Android y navegadores en 9 idiomas; móvil incluye menú `/`, esquema y vistas nativas de tablas.",
          "SQLite offline-first con copias programadas en escritorio, cifrado .edgeever.enc y sincronización WebDAV.",
          "Archivos ZIP sin pérdida con Markdown y adjuntos, además de migración GUI desde Evernote, Obsidian, Notion, Word (.docx) y CSV/XLSX.",
        ],
        caption: "Migración nativa y copias ZIP sin pérdida",
      },
    ],
    more: {
      heading: "Y mucho más",
      subheading: "Funciones avanzadas pensadas para aparecer solo cuando las necesitas.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Copia con formato.", body: "Conserva estilos e imágenes al pegar directamente en blogs y newsletters." },
        { icon: "bx:bx-file", lead: "Adjuntos grandes reanudables.", body: "Subidas hasta 1 GiB, vista previa PDF/Word, vídeo nativo en móvil y QuickLook, limpieza por lotes y guardado directo desde apps nativas." },
        { icon: "bx:bx-globe", lead: "Publicación y enlaces compartidos.", body: "Publica cuadernos como sitios estáticos ordenados por fecha o comparte notas con modo ancho, contraseña y caducidad." },
        { icon: "bx:bx-shield-quarter", lead: "Multicuenta y 2FA TOTP.", body: "Espacios aislados, gestión completa de cuentas, compartición interna de solo lectura y control de sesiones." },
        { icon: "bx:bx-microphone", lead: "Grabación de voz y transcripción IA.", body: "Graba audio en web y escritorio con transcripción automática opcional, además de extracción local y control de velocidad." },
      ],
      cards: {
        diagrams: { title: "Mapas mentales y diagramas IA", desc: "Genera mapas mentales interactivos (con imágenes en nodos y zoom) y diagramas Mermaid con una sola instrucción." },
        clipper: { title: "Web Clipper para 20+ plataformas", desc: "Captura limpia para WeChat, X, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard, Figma, Shopify, YouTube, Medium, Substack, Feishu y más." },
        tables: { title: "Tablas IA de 6 vistas, fórmulas y formularios", desc: "Tablas con vistas Tabla, Tablero, Calendario, Galería, Lista y Gráfico, fórmulas, automatizaciones, notas de fila, CSV/XLSX y formularios públicos." },
        whiteboard: { title: "Pizarras, lienzos incrustados y pósteres", desc: "Pizarras infinitas Excalidraw independientes o incrustadas en notas, más pósteres editables e infografías IA." },
        plugins: { title: "Marketplace oficial, auto-sync y temas sin código", desc: "Marketplace oficial integrado e instalación en un clic desde GitHub o Manifest, sincronizando automáticamente plugins y su estado entre web y escritorio (con EdgeEver Tasks y EdgeEver AI Memory); amplía con @edgeever/plugin-api y temas JSON." },
        math: {
          title: "Fórmulas matemáticas y código",
          desc: "Renderizado nativo KaTeX y resaltado de sintaxis preservando el código fuente.",
          noteTitle: "El problema de Basilea",
          noteIntro: "Como p = 2 > 1, la serie",
          noteHighlight: "converge",
          noteCaption: "Euler halló su valor exacto:",
        },
      },
    },
    deploy: {
      heading: "Primeros pasos",
      subheading: "100% paridad funcional entre Cloud oficial y autoalojamiento, con migración sin pérdidas en cualquier momento.",
      cloud: {
        title: "Cloud oficial",
        badge: "Sin configuración · Gestionado",
        tagline: "Evita configurar Cloudflare, tarjeta para R2, dominios propios o VPS: inicia sesión y sincroniza al instante.",
        points: [
          "Espacio privado aislado listo en 1 minuto en dispositivos ilimitados",
          "10 GB (Pro) / 50 GB (Ultra) y dominio aislado para enlaces públicos",
          "Copias de recuperación en la nube: tus datos de pago nunca se borran al vencer",
          "Sin bloqueo: exporta y migra a autoalojamiento cuando quieras",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ año",
        promoTag: "Año Nuevo · -25%",
        priceNote: "Incluye 30 días de prueba gratis · Pase anual sin renovación automática · Reembolso 14 días",
        cta: "Empezar prueba gratis",
        secondaryCta: "Ver todos los planes y precios",
      },
      cloudflare: {
        title: "Cloudflare Serverless",
        badge: "Recomendado · Sin VPS",
        points: [
          "Sin alquiler de VPS ni mantenimiento de certificados SSL",
          "Funciona dentro de la cuota gratuita de Cloudflare (~150k notas cortas y ~50k imágenes)",
          "Despliegue guiado por IA o en 7 pasos desde el navegador",
          "Actualizaciones automáticas mediante GitHub Actions",
          "Dominio personalizado y almacenamiento S3 opcional",
          "Incluye sincronización multidispositivo, Web y Remote MCP",
        ],
        price: "$0",
        unit: "/ mes",
        priceNote: "Sobre el plan gratuito de Cloudflare Workers, D1 y R2",
        cta: "Desplegar con IA",
        secondaryCta: "Guía manual en 7 pasos",
      },
      docker: {
        title: "Docker autohospedado",
        badge: "VPS / NAS",
        points: [
          "El mismo frontend, API, autenticación y servidor MCP que en Cloudflare",
          "Instalador de una línea con Docker Compose listo en segundos",
          "SQLite con archivos locales o almacenamiento S3 sin límites artificiales",
          "Imágenes nativas amd64 y arm64 para VPS, NAS o servidor doméstico",
          "Actualizaciones automáticas diarias o manuales con update.sh",
          "Ideal para archivos masivos y redes completamente privadas",
        ],
        commandLabel: "Comando de inicio rápido",
        copyLabel: "Copiar",
        copiedLabel: "Copiado",
        footnote: "Actualiza en cualquier momento con ~/edgeever/update.sh",
        cta: "Ver guía completa de Docker",
      },
    },
    community: {
      heading: "Guías y comunidad",
      subheading: "Explora 20 casos reales, guías de migración o únete a nuestra comunidad abierta.",
      showcaseCta: "Ver 20 casos reales con capturas",
      comparisonCta: "Comparativa de apps de notas open source",
      links: { github: "GitHub", telegram: "Telegram", demo: "Demo en vivo" },
      techHeading: "Construido con una pila tecnológica moderna y eficiente",
    },
  },

  de: {
    hero: {
      headlinePrefix: "KI-native Open-Source-",
      headlineAccent: "Cloud-Notizen",
      headlineSuffix: "",
      subtitle:
        "Sofortige Multi-Device-Synchronisation im klassischen Drei-Spalten-Layout, mit visuellen Notizen sowie nativem MCP & ACP. Sofort startklar in der Official Cloud oder kostenlos selbst gehostet.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + lokales SQLite, Multi-Window & natives ACP", cta: "Für macOS laden" },
        { id: "windows", label: "Windows", caption: "Windows-x64-Client mit lokalem SQLite & Auto-Updates", cta: "Für Windows laden" },
        { id: "linux", label: "Linux", caption: "Linux-x64-AppImage Preview mit Offline-Spiegel & Updates", cta: "Für Linux laden" },
        { id: "ios", label: "iOS", caption: "Native SwiftUI-App mit Share-Sheet & Offline-Bearbeitung", cta: "Im App Store laden" },
        { id: "android", label: "Android", caption: "Google Play & signierte APK mit Offline-Bearbeitung", cta: "Bei Google Play" },
        { id: "web", label: "Web", caption: "Vollständiger Browser-Arbeitsbereich in der Official Cloud", cta: "Official Cloud öffnen", badge: "CLOUD" },
        { id: "clipper", label: "Clipper", caption: "Erweiterungen für Chrome, Edge & Firefox mit 20+ Parsern", cta: "Web Clipper installieren" },
      ],
      cloudCta: "Cloud kostenlos testen",
      pricingLinkLabel: "Preise ansehen",
      demoCta: "Live-Demo",
      deployCta: "Mit KI deployen",
      migrationCta: "Aus anderen Apps migrieren",
      migrationSub: "Ein-Klick-Import aus Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Word (.docx), Markdown & CSV / XLSX",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Offene Architektur" },
        { title: "Ohne Gerätelimit", sub: "Native Apps · Offline-SQLite" },
        { title: "Cloud oder Self-Hosted", sub: "Official Cloud · Cloudflare · Docker" },
      ],
      iosNotice: null,
    },
    intro: {
      heading: "Natürlich schreiben",
      body: "Keine Werbung, keine Gerätebegrenzung und kein Abo-Zwang. EdgeEver verbindet die Ruhe klassischer Drei-Spalten-Notizen mit offenen Daten und nativen KI-Agenten.",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "Klassisches Drei-Spalten-Schreiben",
        bullets: [
          "Ordnerbaum, Notizliste und Editor bleiben selbst bei 10.000+ Notizen blitzschnell – inkl. Fokusmodus-Breiten, Zoom und Multi-Window am Desktop.",
          "Nahtloser Wechsel zwischen WYSIWYG und Markdown mit Vorlagen, einklappbaren Codeblöcken, Excel/WPS-Tabellen-Einfügen, Regex, Gliederung und Verlauf.",
          "Excalidraw-Whiteboard-Blöcke, Lesezeichenkarten, Notiz-Referenzkarten mit Überschriftenankern und Bilibili/YouTube-Videos direkt einbetten.",
        ],
        caption: "Drei-Spalten-Arbeitsbereich · WYSIWYG & Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "KI-native Zusammenarbeit",
        bullets: [
          "Remote MCP mit Notizbuch-Whitelists, Tabellen-Formeln/-Automatisierungen, Anhang-Downloads sowie einem offenen Protokoll für externe Konnektoren.",
          "Desktop-ACP steuert 11 lokale Agenten (Codex, Claude Code, Antigravity, OpenCode, OpenClaw u. a.) inkl. Modell- und Denkintensitäts-Auswahl.",
          "Begleitende KI-Seitenleiste mit geführtem BYOK-Setup (OpenAI, Claude, Gemini) und verschlüsselten benutzerdefinierten Headern.",
        ],
        caption: "Lokale ACP-Agenten & Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Visuelle Notizen & Publishing",
        bullets: [
          "KI-Tabellen mit 6 Ansichten (Formeln, Automatisierung, Zeilennotizen & Formulare), eigenständige & eingebettete Whiteboards, Knotenbild-Mindmaps, Diagramme, Infografiken und Poster.",
          "Als formatierten Rich-Text kopieren und sauber inklusive Bildern in Blogs, Substack oder Newsletter einfügen.",
          "Ganze Notizbücher als statische Wissens-Websites veröffentlichen oder als Bild, Markdown, HTML, PDF und XLSX exportieren.",
        ],
        caption: "Mindmaps, Poster & Rich-Text-Export",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Sync auf allen Geräten & Datenhoheit",
        bullets: [
          "Offizielle Apps für Web, macOS, Windows, Linux, iOS, Android und Browser-Clipper in 9 Sprachen; mobil inkl. `/`-Menü, Gliederung und nativer Tabellenansichten.",
          "Offline-first SQLite mit geplanten Desktop-Backups, optionaler .edgeever.enc-Verschlüsselung und WebDAV-Sync.",
          "Verlustfreie ZIP-Archive (Markdown + Anhänge) plus Ein-Klick-Import aus Evernote, Obsidian, Notion, Word (.docx) und CSV/XLSX.",
        ],
        caption: "Native Migration & verlustfreie ZIP-Backups",
      },
    ],
    more: {
      heading: "Und noch viel mehr",
      subheading: "Durchdachte Profi-Funktionen, die erst dann hervortreten, wenn du sie brauchst.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Rich-Text-Kopie.", body: "Übernimmt Struktur und Bilder sauber beim Einfügen in Blogs und Newsletter." },
        { icon: "bx:bx-file", lead: "Große Anhänge & Rückschreiben.", body: "Uploads bis 1 GiB, PDF/Word-Vorschau, mobiles In-App-Video & QuickLook, Stapelbereinigung und automatisches Rückspeichern am Desktop." },
        { icon: "bx:bx-globe", lead: "Wissens-Websites & Freigaben.", body: "Notizbücher als zeitlich sortierte statische Seiten veröffentlichen oder Einzellinks mit Breitbild-Modus, Passwort und Ablaufdatum teilen." },
        { icon: "bx:bx-shield-quarter", lead: "Multi-Account & TOTP-2FA.", body: "Getrennte Arbeitsbereiche, vollständige Kontoverwaltung, internes Lesen-Teilen und Sitzungsverwaltung." },
        { icon: "bx:bx-microphone", lead: "Sprachaufnahme & KI-Transkription.", body: "Direkt im Web und am Desktop aufnehmen mit Auto-Transkription, lokaler Medienextraktion und Wiedergabegeschwindigkeit." },
      ],
      cards: {
        diagrams: { title: "KI-Mindmaps & Diagramme", desc: "Interaktive Mindmaps (mit Knotenbildern und Zoom-Vorschau) sowie Mermaid-Diagramme per Prompt erstellen." },
        clipper: { title: "Web Clipper für 20+ Plattformen", desc: "Strukturierte Parser für WeChat, X, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard-Foren, Figma, Shopify, YouTube, Medium, Substack, Feishu u. v. m." },
        tables: { title: "6-Ansichten-KI-Tabellen, Formeln & Formulare", desc: "Tabelle, Kanban, Kalender, Galerie, Liste & Diagramm mit Formeln, Automatisierung, Zeilennotizen, CSV/XLSX-Import/-Export und öffentlichen Formularen." },
        whiteboard: { title: "Whiteboards, Inline-Canvas & Poster", desc: "Eigenständige Excalidraw-Whiteboards oder direkt in Notizen eingebettete Zeichenblöcke plus Poster-Notizen und KI-Infografiken." },
        plugins: { title: "Offizieller Marktplatz, Auto-Sync & Themes", desc: "Integrierter offizieller Plugin-Marktplatz mit 1-Klick-Installation via GitHub/Manifest und automatischem Sync zwischen Web und Desktop (inkl. EdgeEver Tasks & EdgeEver AI Memory); erweiterbar per @edgeever/plugin-api und JSON-Themes." },
        math: {
          title: "Mathematische Formeln & Code",
          desc: "Klare KaTeX-Formeln und Syntax-Highlighting mit vollständig erhaltenem Quelltext.",
          noteTitle: "Das Basler Problem",
          noteIntro: "Da p = 2 > 1 gilt, ist die Reihe",
          noteHighlight: "konvergent",
          noteCaption: "Euler fand den exakten Wert:",
        },
      },
    },
    deploy: {
      heading: "Erste Schritte",
      subheading: "100 % Funktionsgleichheit zwischen Official Cloud und Self-Hosting – jederzeit verlustfrei wechselbar.",
      cloud: {
        title: "Official Cloud",
        badge: "Ohne Einrichtung · Managed",
        tagline: "Keine Cloudflare-Konfiguration, keine Karte für R2, keine eigene Domain oder VPS – einfach anmelden und starten.",
        points: [
          "Isolierter privater Arbeitsbereich in 1 Minute auf unbegrenzten Geräten",
          "10 GB (Pro) / 50 GB (Ultra) Speicher & isolierte Freigabe-Domain",
          "Verwaltete Cloud-Backups – Daten zahlender Nutzer werden nie gelöscht",
          "Kein Lock-in: jederzeit verlustfrei exportieren oder selbst hosten",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ Jahr",
        promoTag: "Neujahr · 25 % Rabatt",
        priceNote: "30 Tage kostenlos testen · Einmal-Jahrespass ohne Auto-Abo · 14 Tage Geld-zurück",
        cta: "Kostenlos testen",
        secondaryCta: "Alle Tarife & Preise ansehen",
      },
      cloudflare: {
        title: "Cloudflare Serverless",
        badge: "Empfohlen · Ohne VPS",
        points: [
          "Kein VPS-Betrieb und keine manuelle SSL-Wartung erforderlich",
          "Läuft stabil im kostenlosen Cloudflare-Kontingent (~150k kurze Notizen & ~50k Bilder)",
          "Per KI-Agent oder in 7 Schritten direkt im Browser eingerichtet",
          "Automatische Updates aus dem Upstream-Repository via GitHub Actions",
          "Eigene Domain und optionaler S3-kompatibler Objektspeicher",
          "Komplette Synchronisation, Web-Workspace und Remote MCP enthalten",
        ],
        price: "0 €",
        unit: "/ Monat",
        priceNote: "Im kostenlosen Kontingent von Cloudflare Workers, D1 & R2",
        cta: "Mit KI-Agent deployen",
        secondaryCta: "Manuelle 7-Schritte-Anleitung",
      },
      docker: {
        title: "Docker Self-Hosting",
        badge: "VPS / NAS",
        points: [
          "Exakt dasselbe Frontend, API, Auth-System und MCP wie auf Cloudflare",
          "Einzeiliges Installationsskript startet Docker Compose automatisch",
          "SQLite + lokaler Speicher oder S3-kompatibler Objektspeicher ohne Limits",
          "Native amd64- und arm64-Images für VPS, NAS und Heimserver",
          "Tägliche automatische Updates oder manuell über ~/edgeever/update.sh",
          "Ideal für riesige Archive, große Dateien und rein private Netzwerke",
        ],
        commandLabel: "Schnellstart-Befehl",
        copyLabel: "Kopieren",
        copiedLabel: "Kopiert",
        footnote: "Jederzeit aktualisierbar mit ~/edgeever/update.sh",
        cta: "Vollständige Docker-Anleitung",
      },
    },
    community: {
      heading: "Anleitungen & Community",
      subheading: "Entdecke 20 echte Praxisbeispiele, Migrationshilfen oder tausche dich auf GitHub und Telegram aus.",
      showcaseCta: "20 echte Praxisbeispiele ansehen",
      comparisonCta: "Vergleich von Open-Source-Notiz-Apps",
      links: { github: "GitHub", telegram: "Telegram", demo: "Live-Demo" },
      techHeading: "Entwickelt mit einem modernen und effizienten Technologie-Stack",
    },
  },

  fr: {
    hero: {
      headlinePrefix: "Notes cloud open source ",
      headlineAccent: "natives IA",
      headlineSuffix: "",
      subtitle:
        "Synchronisation instantanée sur tous vos appareils dans un espace à trois volets, avec notes visuelles et MCP / ACP natifs. Prêt sur le Cloud officiel ou auto-hébergé gratuitement.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + SQLite local, multi-fenêtres et ACP natif", cta: "Télécharger pour macOS" },
        { id: "windows", label: "Windows", caption: "Client Windows x64 avec SQLite local et mises à jour auto", cta: "Télécharger pour Windows" },
        { id: "linux", label: "Linux", caption: "AppImage x64 Preview avec mode hors ligne et mises à jour", cta: "Télécharger pour Linux" },
        { id: "ios", label: "iOS", caption: "App native SwiftUI avec feuille de partage et édition hors ligne", cta: "Ouvrir l’App Store" },
        { id: "android", label: "Android", caption: "Google Play et APK signé avec édition hors ligne", cta: "Ouvrir Google Play" },
        { id: "web", label: "Web", caption: "Espace complet dans le navigateur sur le Cloud officiel", cta: "Ouvrir le Cloud officiel", badge: "CLOUD" },
        { id: "clipper", label: "Clipper", caption: "Extensions Chrome, Edge et Firefox pour 20+ plateformes", cta: "Installer le Web Clipper" },
      ],
      cloudCta: "Essayer le Cloud gratuit",
      pricingLinkLabel: "Voir les tarifs",
      demoCta: "Démo en direct",
      deployCta: "Déployer avec l’IA",
      migrationCta: "Migrer depuis d’autres outils",
      migrationSub: "Import en un clic depuis Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Word (.docx), Markdown et CSV / XLSX",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Code transparent" },
        { title: "Appareils illimités", sub: "Apps natives · SQLite hors ligne" },
        { title: "Cloud ou auto-hébergé", sub: "Cloud officiel · Cloudflare · Docker" },
      ],
      iosNotice: null,
    },
    intro: {
      heading: "Écrivez naturellement",
      body: "Sans publicité, sans limite d’appareils ni abonnement verrouillé. EdgeEver retrouve la fluidité des trois volets classiques, enrichie par des données ouvertes et l’IA native.",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "Trois volets classiques et fluides",
        bullets: [
          "Arborescence, liste et éditeur ultra-rapides au-delà de 10 000 notes, avec largeurs/zoom en mode concentration et multi-fenêtres sur bureau.",
          "Bascule instantanée entre WYSIWYG et Markdown, avec modèles, blocs de code pliables, collage direct de tableaux Excel/WPS, regex, plan et historique.",
          "Intégrez des blocs tableau blanc Excalidraw, cartes de signets, cartes de référence avec ancres de titre et vidéos Bilibili/YouTube.",
        ],
        caption: "Espace à trois volets · Double mode WYSIWYG & Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Collaboration IA native",
        bullets: [
          "Remote MCP avec permissions par carnet, formules/automatisations de tableaux, téléchargement de pièces jointes et protocole ouvert de connecteurs externes.",
          "ACP sur bureau pilote 11 agents locaux (Codex, Claude Code, Antigravity, OpenCode, OpenClaw et plus) avec choix du modèle et du niveau de raisonnement.",
          "Barre latérale IA BYOK guidée (OpenAI, Claude, Gemini) avec en-têtes personnalisés chiffrés pour résumer, relire et traduire.",
        ],
        caption: "Agents ACP locaux et Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Notes visuelles et publication",
        bullets: [
          "Tableaux IA à 6 vues (formules, automatisations, notes de ligne et formulaires), tableaux blancs indépendants ou intégrés, cartes mentales illustrées, diagrammes, infographies et affiches.",
          "Copie en texte enrichi pour coller directement dans vos blogs, Substack ou éditeurs sociaux avec images.",
          "Publiez un carnet entier en site statique ou exportez en image longue, Markdown, HTML, PDF et XLSX.",
        ],
        caption: "Cartes mentales, affiches et publication rapide",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Synchronisation et souveraineté",
        bullets: [
          "Clients officiels Web, macOS, Windows, Linux, iOS, Android et Web Clipper en 9 langues ; mobile avec menu `/`, plan du document et vues de tableaux natives.",
          "SQLite hors ligne avec sauvegardes planifiées, chiffrement .edgeever.enc optionnel et synchro WebDAV.",
          "Archives ZIP sans perte (Markdown + pièces jointes) et import graphique depuis Evernote, Obsidian, Notion, Word (.docx) et CSV/XLSX.",
        ],
        caption: "Migration native et sauvegardes ZIP sans perte",
      },
    ],
    more: {
      heading: "Et bien plus encore",
      subheading: "Des fonctionnalités avancées discrètes qui se révèlent exactement quand vous en avez besoin.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Copie en texte enrichi.", body: "Conserve mise en page et images dans vos blogs, newsletters et articles." },
        { icon: "bx:bx-file", lead: "Pièces jointes volumineuses.", body: "Envois jusqu’à 1 GiB, aperçu PDF/Word, vidéo native mobile & QuickLook, nettoyage par lot et réécriture auto sur bureau." },
        { icon: "bx:bx-globe", lead: "Sites de connaissances et partages.", body: "Publiez des carnets triés par date en sites statiques ou partagez une note avec mode large, mot de passe et expiration." },
        { icon: "bx:bx-shield-quarter", lead: "Multi-comptes et 2FA TOTP.", body: "Espaces isolés, gestion complète des comptes, partage interne en lecture seule et contrôle des sessions." },
        { icon: "bx:bx-microphone", lead: "Enregistrement vocal et transcription IA.", body: "Enregistrez sur web et bureau avec transcription automatique, extraction locale et vitesse de lecture réglable." },
      ],
      cards: {
        diagrams: { title: "Cartes mentales et diagrammes IA", desc: "Créez des cartes mentales interactives (avec images dans les nœuds et zoom) et diagrammes Mermaid en une phrase." },
        clipper: { title: "Web Clipper 20+ plateformes", desc: "Extracteurs dédiés pour WeChat, X, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard, Figma, Shopify, YouTube, Medium, Substack, Feishu et plus." },
        tables: { title: "Tableaux IA 6 vues, formules et formulaires", desc: "Tableau, Kanban, Calendrier, Galerie, Liste et Graphique avec formules, automatisations, notes de ligne, CSV/XLSX et formulaires sans connexion." },
        whiteboard: { title: "Tableaux blancs, canevas intégrés et affiches", desc: "Tableaux blancs Excalidraw autonomes ou intégrés dans les notes, plus affiches éditables et infographies IA." },
        plugins: { title: "Marketplace officielle, auto-sync et thèmes", desc: "Marketplace officielle intégrée avec installation en un clic depuis GitHub ou Manifest et synchronisation automatique entre web et bureau (avec EdgeEver Tasks et EdgeEver AI Memory) ; extensible via @edgeever/plugin-api et thèmes JSON." },
        math: {
          title: "Formules mathématiques et code",
          desc: "Rendu KaTeX net et coloration syntaxique tout en préservant le code source.",
          noteTitle: "Le problème de Bâle",
          noteIntro: "Comme p = 2 > 1, la série",
          noteHighlight: "converge",
          noteCaption: "Euler a démontré sa valeur exacte :",
        },
      },
    },
    deploy: {
      heading: "Premiers pas",
      subheading: "100 % des fonctionnalités identiques entre Cloud officiel et auto-hébergement, avec migration sans perte.",
      cloud: {
        title: "Cloud officiel",
        badge: "Zéro configuration · Managé",
        tagline: "Sans configurer Cloudflare, carte R2, domaine ou VPS : connectez-vous et synchronisez immédiatement.",
        points: [
          "Espace privé isolé prêt en 1 minute sur appareils illimités",
          "10 Go (Pro) / 50 Go (Ultra) de stockage et domaine de partage isolé",
          "Sauvegardes managées — les données des abonnés ne sont jamais effacées",
          "Zéro verrouillage : exportez sans perte vers l’auto-hébergement à tout moment",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ an",
        promoTag: "Nouvel An · -25 %",
        priceNote: "Essai gratuit 30 jours · Pass annuel sans renouvellement auto · Remboursement 14 jours",
        cta: "Démarrer l’essai gratuit",
        secondaryCta: "Voir tous les tarifs",
      },
      cloudflare: {
        title: "Cloudflare Serverless",
        badge: "Recommandé · Zéro VPS",
        points: [
          "Aucun serveur VPS ni certificat SSL à administrer",
          "Fonctionne dans le quota gratuit Cloudflare (~150k notes courtes et ~50k images)",
          "Déploiement guidé par agent IA ou en 7 étapes dans le navigateur",
          "Synchronisation automatique des versions stables via GitHub Actions",
          "Domaine personnalisé et stockage S3 compatible en option",
          "Synchronisation multi-appareils, Web et Remote MCP inclus",
        ],
        price: "0 €",
        unit: "/ mois",
        priceNote: "Basé sur les quotas gratuits Cloudflare Workers, D1 et R2",
        cta: "Déployer avec un agent IA",
        secondaryCta: "Guide manuel en 7 étapes",
      },
      docker: {
        title: "Docker auto-hébergé",
        badge: "VPS / NAS",
        points: [
          "Exactement le même code frontend, API, auth et serveur MCP que Cloudflare",
          "Un script d’une ligne génère les identifiants et lance Docker Compose",
          "SQLite + disque local ou stockage objet S3 sans limite imposée",
          "Images natives amd64 et arm64 pour VPS, NAS ou serveur domestique",
          "Mises à jour quotidiennes automatiques ou via ~/edgeever/update.sh",
          "Parfait pour les grandes archives et les réseaux privés",
        ],
        commandLabel: "Commande de démarrage rapide",
        copyLabel: "Copier",
        copiedLabel: "Copié",
        footnote: "Mettez à jour à tout moment avec ~/edgeever/update.sh",
        cta: "Lire le guide Docker complet",
      },
    },
    community: {
      heading: "Guides et communauté",
      subheading: "Découvrez 20 démonstrations réelles, guides de migration et rejoignez la communauté.",
      showcaseCta: "Voir les 20 démonstrations réelles",
      comparisonCta: "Comparatif des apps de notes open source",
      links: { github: "GitHub", telegram: "Telegram", demo: "Démo en direct" },
      techHeading: "Conçu avec une pile technologique moderne et performante",
    },
  },

  ja: {
    hero: {
      headlinePrefix: "AI ネイティブな",
      headlineAccent: "オープンソースノート",
      headlineSuffix: "",
      subtitle:
        "全端末の即時同期と定番の 3 ペイン構成。テーブル・ホワイトボード・図解、ネイティブ MCP / ACP を備え、公式クラウドですぐ使うことも Cloudflare / Docker で無料セルフホストすることも可能です。",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + ローカル SQLite、マルチウィンドウ・ACP 対応", cta: "macOS 版をダウンロード" },
        { id: "windows", label: "Windows", caption: "Windows x64 版、ローカル SQLite・自動アップデート対応", cta: "Windows 版をダウンロード" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview、オフライン同期対応", cta: "Linux 版をダウンロード" },
        { id: "ios", label: "iOS", caption: "ネイティブ SwiftUI、共有シートからの保存とオフライン編集", cta: "App Store で見る" },
        { id: "android", label: "Android", caption: "Google Play / 署名済み APK、オフライン編集・共有保存対応", cta: "Google Play で見る" },
        { id: "web", label: "Web", caption: "インストール不要、公式クラウドですぐ全端末同期", cta: "公式クラウドを開く", badge: "CLOUD" },
        { id: "clipper", label: "クリッパー", caption: "Chrome / Edge / Firefox 対応、20 以上のサイトを構造化保存", cta: "拡張機能をインストール" },
      ],
      cloudCta: "公式クラウドを無料で試す",
      pricingLinkLabel: "料金プランを見る",
      demoCta: "ライブデモ",
      deployCta: "AI で簡単デプロイ",
      migrationCta: "他サービスからの移行",
      migrationSub: "Evernote・Obsidian・Notion・SiYuan・flomo・Joplin・Word（.docx）・Markdown・CSV / XLSX を一括インポート",
      trustItems: [
        { title: "100% オープンソース", sub: "AGPL-3.0 · 透明な設計" },
        { title: "端末数の制限なし", sub: "各 OS アプリ · SQLite オフライン" },
        { title: "クラウド / セルフホスト", sub: "公式クラウド · Cloudflare · Docker" },
      ],
      iosNotice: null,
    },
    intro: {
      heading: "自然に書き、確かな知識へ",
      body: "広告も端末数制限も高額なサブスクリプションもありません。使い慣れた 3 ペインの軽快さに、オープンなデータ構造とネイティブ AI 連携を組み合わせました。",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "定番 3 ペインで軽快に執筆",
        bullets: [
          "フォルダツリー・ノート一覧・エディタの 3 ペイン構成。1 万件超でも軽快に動き、集中モード幅調整・拡大縮小や複数ウィンドウに対応。",
          "WYSIWYG と Markdown ソースを瞬時に切替。テンプレート、折りたたみコードブロック、Excel/WPS 表の直接貼付、正規表現置換、目次折りたたみ、履歴を内蔵。",
          "本文内への Excalidraw ホワイトボード埋め込み、外部ブックマークカード、見出しアンカー付きノート参照カード、Bilibili/YouTube 動画再生に対応。",
        ],
        caption: "3 ペインワークスペース · WYSIWYG / Markdown 切替",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI ネイティブな双方向連携",
        bullets: [
          "ノートブック単位ホワイトリスト対応 Remote MCP（テーブル数式・自動化・添付取得を含む）とオープンな外部コネクタプロトコルを標準装備。",
          "デスクトップ ACP で Codex・Claude Code・Antigravity・OpenCode・OpenClaw など 11 種のローカル Agent と直結し、モデルや思考レベルを切替可能。",
          "常駐 AI サイドバー（OpenAI / Claude / Gemini 等ウィザード接続・暗号化カスタムヘッダー対応）で要約・校正・翻訳・分割続筆を即実行。",
        ],
        caption: "ローカル ACP エージェントと Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "多彩なビジュアルノートと発信",
        bullets: [
          "6 ビュー対応 AI 多次元テーブル（数式・自動化・行ノート・公開フォーム）、独立／本文埋め込みホワイトボード、画像付きマインドマップ、図解、インフォグラフィック、ポスターまで完結。",
          "書式と画像を保ったままリッチテキストコピーでき、ブログや Substack、SNS 記事へそのまま貼り付け可能。",
          "ノートブック丸ごとの静的ナレッジサイト公開や、長文画像ポスター・Markdown・HTML・PDF・XLSX 出力に対応。",
        ],
        caption: "マインドマップ・ポスター・ワンクリック公開",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "全端末同期と完全なデータ主権",
        bullets: [
          "Web・macOS・Windows・Linux・iOS・Android・ブラウザ拡張まで全端末 9 言語 UI で提供。モバイルは `/` メニュー・アウトライン・ネイティブテーブル表示に対応。",
          "ローカル SQLite ミラーに加え、デスクトップ定期バックアップ、.edgeever.enc 暗号化、WebDAV 外部同期をサポート。",
          "プレーンテキスト Markdown と添付を含むロスレス ZIP、および Evernote・Obsidian・Notion・Word（.docx）・CSV/XLSX からの一括移行に対応。",
        ],
        caption: "主要ノートからの移行とロスレス ZIP アーカイブ",
      },
    ],
    more: {
      heading: "さらに充実した機能",
      subheading: "普段は静かに邪魔をせず、必要な瞬間に頼れる実用機能を備えています。",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "リッチテキストコピー。", body: "見出しや画像を崩さずブログやニュースレターのエディタへ直接貼り付け。" },
        { icon: "bx:bx-file", lead: "大容量添付とネイティブ編集書き戻し。", body: "最大 1 GiB 分割送信、PDF/Word プレビュー、モバイル動画アプリ内再生・QuickLook、一括削除、デスクトップ自動書き戻しに対応。" },
        { icon: "bx:bx-globe", lead: "サイト公開と共有リンク。", body: "時系列ソート対応の静的サイト公開や、ワイド表示・パスワード・有効期限付きの単体共有リンクを発行。" },
        { icon: "bx:bx-shield-quarter", lead: "マルチアカウント & TOTP 2FA。", body: "アカウント分離、完全削除を含む管理機能、インスタンス内閲覧共有、セッション管理を標準提供。" },
        { icon: "bx:bx-microphone", lead: "内蔵録音 & AI 文字起こし。", body: "Web・デスクトップで直接録音と自動文字起こしに対応。ローカル音声抽出や倍速再生もサポート。" },
      ],
      cards: {
        diagrams: { title: "AI マインドマップ & 図解", desc: "ノード画像と拡大プレビュー対応の対話型マインドマップや Mermaid フローチャート・構成図を自動生成。" },
        clipper: { title: "20+ プラットフォーム対応クリッパー", desc: "WeChat・X・Reddit・GitHub・LINUX DO・Appinn・USCardForum・Blizzard・Figma・Shopify・YouTube・Medium・Substack・Feishu などに対応。" },
        tables: { title: "6 ビュー AI テーブル・数式自動化 & フォーム", desc: "テーブル・カンバン・カレンダー・ギャラリー・リスト・チャートの 6 ビューに数式・自動化・行ノート・CSV/XLSX 入出力と公開フォームを搭載。" },
        whiteboard: { title: "ホワイトボード・埋め込みキャンバス & ポスター", desc: "独立 Excalidraw ホワイトボードと本文内埋め込みブロックに加え、編集可能なポスターや AI インフォグラフィックを搭載。" },
        plugins: { title: "公式プラグインマーケット・自動同期・テーマ", desc: "公式プラグインマーケット内蔵＆GitHub／Manifest からワンクリック導入、導入済みプラグインと有効状態を Web・デスクトップ間で自動同期（EdgeEver Tasks、EdgeEver AI Memory 等を収録）。@edgeever/plugin-api と JSON テーマで自由に拡張。" },
        math: {
          title: "数式レンダリング & コード",
          desc: "KaTeX による美しい数式・化学式表示とシンタックスハイライトをソース保持のまま提供。",
          noteTitle: "バーゼル問題",
          noteIntro: "p = 2 > 1 のため、この級数は",
          noteHighlight: "収束する",
          noteCaption: "オイラーが導いた厳密な値：",
        },
      },
    },
    deploy: {
      heading: "はじめに",
      subheading: "公式クラウドとセルフホスト版は 100% 同一機能。いつでもロスレスで双方向に移行できます。",
      cloud: {
        title: "公式クラウド",
        badge: "設定不要 · マネージド",
        tagline: "Cloudflare の設定や R2 カード登録、独自ドメイン・VPS 管理は不要。ログインしてすぐ使えます。",
        points: [
          "1 分で独立ワークスペースを開設、台数無制限で全端末即時同期",
          "10 GB（Pro）/ 50 GB（Ultra）容量と独立した公開共有ドメイン",
          "クラウド復元バックアップ付き、有料ユーザーのデータは期限切れ後も自動削除なし",
          "ロックインなし：いつでもセルフホストへ移行可能、OSS 開発を直接支援",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ 年〜",
        promoTag: "新年早割 25% OFF",
        priceNote: "30日間無料トライアル付き · 自動更新なしの年額パス · 14日間返金保証",
        cta: "無料で試す",
        secondaryCta: "料金プランをすべて見る",
      },
      cloudflare: {
        title: "Cloudflare サーバーレス",
        badge: "おすすめ · サーバー不要",
        points: [
          "VPS の契約や SSL 証明書の保守が不要",
          "Cloudflare 無料枠で快適に運用可能（短文ノート約 15 万件・画像約 5 万枚目安）",
          "AI エージェントへのプロンプトまたは 7 ステップの Web 手順で導入",
          "GitHub Actions で最新の安定版と修正を自動同期",
          "独自ドメインや S3 互換ストレージの拡張にも対応",
          "全端末同期・Web ワークスペース・Remote MCP をすべて標準収録",
        ],
        price: "¥0",
        unit: "/ 月",
        priceNote: "Cloudflare Workers・D1・R2 の無料枠を活用",
        cta: "AI デプロイ手順を見る",
        secondaryCta: "手動 7 ステップガイド",
      },
      docker: {
        title: "Docker セルフホスト",
        badge: "VPS / NAS",
        points: [
          "Cloudflare 版と同一のフロントエンド・API・認証・MCP 実装",
          "1 行のコマンドでパスワード生成から Docker Compose 起動まで完了",
          "SQLite + ローカル保存または S3 互換オブジェクトストレージで容量無制限",
          "amd64 / arm64 ネイティブ対応、VPS・NAS・自宅サーバーに最適",
          "毎日の自動アップデート対応、~/edgeever/update.sh での手動更新も可能",
          "大規模アーカイブや完全プライベート環境に最適",
        ],
        commandLabel: "クイックスタートコマンド",
        copyLabel: "コピー",
        copiedLabel: "コピー済み",
        footnote: "導入後は ~/edgeever/update.sh でいつでも更新可能",
        cta: "Docker 詳細ガイドを見る",
      },
    },
    community: {
      heading: "ガイド・事例・コミュニティ",
      subheading: "20 の実機ユースケースや移行ガイドを確認し、GitHub や Telegram で交流しましょう。",
      showcaseCta: "20 の実機ユースケースを見る",
      comparisonCta: "オープンソースノートアプリ比較",
      links: { github: "GitHub", telegram: "Telegram", demo: "ライブデモ" },
      techHeading: "モダンで効率的な技術スタックで構築",
    },
  },

  pl: {
    hero: {
      headlinePrefix: "Otwarte notatki w chmurze ",
      headlineAccent: "z AI",
      headlineSuffix: "",
      subtitle:
        "Błyskawiczna synchronizacja na wszystkich urządzeniach w klasycznym układzie trzech paneli, z notatkami wizualnymi oraz MCP i ACP. Gotowe w oficjalnym Cloud lub za darmo na Cloudflare i w Dockerze.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + lokalny SQLite, wiele okien i natywne ACP", cta: "Pobierz na macOS" },
        { id: "windows", label: "Windows", caption: "Klient Windows x64 z lokalnym SQLite i autoaktualizacją", cta: "Pobierz na Windows" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview z trybem offline i aktualizacjami", cta: "Pobierz na Linux" },
        { id: "ios", label: "iOS", caption: "Natywna aplikacja SwiftUI z udostępnianiem i edycją offline", cta: "Pobierz z App Store" },
        { id: "android", label: "Android", caption: "Google Play i podpisany APK z edycją offline", cta: "Pobierz z Google Play" },
        { id: "web", label: "Web", caption: "Pełna przestrzeń robocza w przeglądarce w oficjalnym Cloud", cta: "Otwórz oficjalny Cloud", badge: "CLOUD" },
        { id: "clipper", label: "Clipper", caption: "Rozszerzenia Chrome, Edge i Firefox z parserami dla 20+ serwisów", cta: "Zainstaluj Web Clipper" },
      ],
      cloudCta: "Wypróbuj Cloud za darmo",
      pricingLinkLabel: "Zobacz cennik",
      demoCta: "Demo na żywo",
      deployCta: "Wdróż z AI",
      migrationCta: "Migracja z innych aplikacji",
      migrationSub: "Import jednym kliknięciem z Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Word (.docx), Markdown i CSV / XLSX",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Otwarta architektura" },
        { title: "Bez limitu urządzeń", sub: "Natywne aplikacje · Offline SQLite" },
        { title: "Cloud lub Self-Hosted", sub: "Oficjalny Cloud · Cloudflare · Docker" },
      ],
      iosNotice: null,
    },
    intro: {
      heading: "Pisz naturalnie",
      body: "Bez reklam, limitów urządzeń i płatnych barier. EdgeEver przywraca przejrzystość trzech paneli, dodając otwarte dane i natywną współpracę z agentami AI.",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "Klasyczne trzy panele",
        bullets: [
          "Drzewo notatników, lista notatek i szybki edytor przy 10 000+ notatek, z szerokościami/powiększeniem w trybie skupienia i wieloma oknami na desktopie.",
          "Płynne przełączanie WYSIWYG i Markdown, szablony, zwijane bloki kodu, wklejanie tabel Excel/WPS, regex, zwijany konspekt i historia zmian.",
          "Osadzaj bloki tablicy Excalidraw, karty zakładek, odnośniki do notatek z kotwicami nagłówków i wideo Bilibili/YouTube.",
        ],
        caption: "Trzy panele · Edytor WYSIWYG i Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Natywna współpraca z AI",
        bullets: [
          "Wbudowane Remote MCP z uprawnieniami per notatnik, formułami i automatyzacjami tabel, pobieraniem załączników oraz otwartym protokołem zewnętrznych konektorów.",
          "Desktopowy ACP łączy 11 lokalnych agentów (Codex, Claude Code, Antigravity, OpenCode, OpenClaw i inni) z wyborem modelu i poziomu myślenia.",
          "Panel boczny AI z kreatorem BYOK (OpenAI, Claude, Gemini) i szyfrowanymi nagłówkami własnymi do streszczeń, korekty i tłumaczeń.",
        ],
        caption: "Lokalni agenci ACP i Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Notatki wizualne i publikacja",
        bullets: [
          "Tabele AI z 6 widokami (formuły, automatyzacje, notatki wierszy i formularze), tablice niezależne i osadzone w tekście, mapy myśli z obrazami, diagramy, infografiki i plakaty.",
          "Kopiowanie jako sformatowany rich text z obrazami gotowe do wklejenia na blogi czy Substack.",
          "Publikacja całych notatników jako stron statycznych oraz eksport do PNG, Markdown, HTML, PDF i XLSX.",
        ],
        caption: "Mapy myśli, plakaty i publikacja jednym kliknięciem",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Synchronizacja i pełna własność danych",
        bullets: [
          "Oficjalne aplikacje dla Web, macOS, Windows, Linux, iOS, Android i przeglądarek w 9 językach; mobilnie z menu `/`, konspektem i natywnymi widokami tabel.",
          "Lokalny SQLite offline-first, harmonogram kopii zapasowych, szyfrowanie .edgeever.enc i WebDAV.",
          "Bezstratne archiwa ZIP (Markdown + załączniki) oraz migracja GUI z Evernote, Obsidian, Notion, Word (.docx) i CSV/XLSX.",
        ],
        caption: "Natywna migracja i bezstratne kopie ZIP",
      },
    ],
    more: {
      heading: "I znacznie więcej",
      subheading: "Zaawansowane możliwości, które nie przeszkadzają podczas pisania, ale zawsze są pod ręką.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Kopiowanie rich text.", body: "Zachowuje formatowanie i obrazy przy wklejaniu do blogów i newsletterów." },
        { icon: "bx:bx-file", lead: "Duże załączniki z wznawianiem.", body: "Wysyłanie do 1 GiB, podgląd PDF/Word, natywne wideo mobilne & QuickLook, czyszczenie grupowe i autozapis z aplikacji desktopowych." },
        { icon: "bx:bx-globe", lead: "Publikacja stron i linków.", body: "Publikuj notatniki jako statyczne witryny sortowane po dacie lub udostępniaj notatki z trybem szerokim, hasłem i wygaśnięciem." },
        { icon: "bx:bx-shield-quarter", lead: "Wiele kont i TOTP 2FA.", body: "Izolowane przestrzenie, pełne zarządzanie kontami, udostępnianie wewnętrzne tylko do odczytu i kontrola sesji." },
        { icon: "bx:bx-microphone", lead: "Nagrywanie głosu i transkrypcja AI.", body: "Nagrywaj w przeglądarce i na desktopie z opcją autotranskrypcji, lokalnym wyodrębnianiem audio i regulacją prędkości." },
      ],
      cards: {
        diagrams: { title: "Mapy myśli i diagramy AI", desc: "Generuj interaktywne mapy myśli (z obrazami w węzłach i powiększaniem) oraz diagramy Mermaid z jednego polecenia." },
        clipper: { title: "Web Clipper dla 20+ serwisów", desc: "Dedykowane parsery dla WeChat, X, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard, Figma, Shopify, YouTube, Medium, Substack, Feishu i innych." },
        tables: { title: "6-widokowe tabele AI, formuły i formularze", desc: "Tabela, Tablica, Kalendarz, Galeria, Lista i Wykres z formułami, automatyzacjami, notatkami wierszy, CSV/XLSX i formularzami bez logowania." },
        whiteboard: { title: "Tablice, płótna osadzone i plakaty", desc: "Niezależne tablice Excalidraw lub bloki tablicy w treści notatek oraz edytowalne plakaty i infografiki AI." },
        plugins: { title: "Oficjalny marketplace, auto-sync i motywy", desc: "Wbudowany oficjalny marketplace z instalacją jednym kliknięciem z GitHuba lub Manifestu i automatyczną synchronizacją między webem a desktopem (z EdgeEver Tasks i EdgeEver AI Memory); rozszerzaj przez @edgeever/plugin-api i motywy JSON." },
        math: {
          title: "Wzory matematyczne i kod",
          desc: "Czytelne wzory KaTeX i podświetlanie składni z zachowaniem pełnego źródła.",
          noteTitle: "Problem bazylejski",
          noteIntro: "Ponieważ p = 2 > 1, szereg jest",
          noteHighlight: "zbieżny",
          noteCaption: "Euler wyznaczył jego dokładną wartość:",
        },
      },
    },
    deploy: {
      heading: "Pierwsze kroki",
      subheading: "100% tych samych funkcji w oficjalnym Cloud i self-hostingu, z bezstratną migracją danych w dowolnym momencie.",
      cloud: {
        title: "Oficjalny Cloud",
        badge: "Zero konfiguracji · Zarządzany",
        tagline: "Bez konfiguracji Cloudflare, karty dla R2, własnej domeny ani VPS — zaloguj się i pisz od razu.",
        points: [
          "Izolowana prywatna przestrzeń gotowa w minutę na dowolnej liczbie urządzeń",
          "10 GB (Pro) / 50 GB (Ultra) przestrzeni i osobna domena udostępniania",
          "Kopie odzyskiwania w chmurze — dane płatnych kont nigdy nie są usuwane",
          "Brak blokady: wyeksportuj bezstratnie i przejdź na własny hosting w dowolnej chwili",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ rok",
        promoTag: "Nowy Rok · -25%",
        priceNote: "30 dni za darmo · Jednorazowy pakiet roczny bez autoodnawiania · 14 dni zwrotu",
        cta: "Wypróbuj za darmo",
        secondaryCta: "Zobacz pełny cennik",
      },
      cloudflare: {
        title: "Cloudflare Serverless",
        badge: "Polecane · Bez VPS",
        points: [
          "Bez wynajmowania VPS-a i ręcznej konfiguracji SSL",
          "Mieści się w darmowym limicie Cloudflare (~150 tys. krótkich notatek i ~50 tys. obrazów)",
          "Wdrożenie z pomocą agenta AI lub w 7 krokach w przeglądarce",
          "Automatyczne aktualizacje z głównego repozytorium przez GitHub Actions",
          "Własna domena i opcjonalna pamięć S3",
          "Pełna synchronizacja, aplikacja Web i Remote MCP w standardzie",
        ],
        price: "0 zł",
        unit: "/ mies.",
        priceNote: "W ramach darmowych limitów Cloudflare Workers, D1 i R2",
        cta: "Wdróż z agentem AI",
        secondaryCta: "Ręczna instrukcja w 7 krokach",
      },
      docker: {
        title: "Docker Self-Hosted",
        badge: "VPS / NAS",
        points: [
          "Ten sam frontend, API, autoryzacja i serwer MCP co na Cloudflare",
          "Jednolinijkowy instalator generuje hasło i uruchamia Docker Compose",
          "SQLite + dysk lokalny lub pamięć S3 bez sztucznych limitów",
          "Natywne obrazy amd64 i arm64 dla VPS, NAS i domowego serwera",
          "Automatyczne codzienne aktualizacje lub ręcznie przez ~/edgeever/update.sh",
          "Stworzony dla dużych archiwów i sieci prywatnych",
        ],
        commandLabel: "Szybki start",
        copyLabel: "Kopiuj",
        copiedLabel: "Skopiowano",
        footnote: "Aktualizuj w dowolnym momencie przez ~/edgeever/update.sh",
        cta: "Pełny poradnik Docker",
      },
    },
    community: {
      heading: "Poradniki i społeczność",
      subheading: "Zobacz 20 przykładów na żywo, instrukcje migracji lub dołącz do nas na GitHubie i Telegramie.",
      showcaseCta: "Zobacz 20 przykładów z ekranami",
      comparisonCta: "Porównanie aplikacji notatek open source",
      links: { github: "GitHub", telegram: "Telegram", demo: "Demo na żywo" },
      techHeading: "Zbudowany na nowoczesnym, wydajnym stosie technologicznym",
    },
  },

  ru: {
    hero: {
      headlinePrefix: "Открытые облачные заметки ",
      headlineAccent: "с ИИ",
      headlineSuffix: "",
      subtitle:
        "Мгновенная синхронизация на всех устройствах в классическом трёхпанельном интерфейсе, визуальные заметки и нативные MCP / ACP. Готово в официальном Cloud или бесплатно на Cloudflare и в Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + локальный SQLite, многооконность и ACP", cta: "Скачать для macOS" },
        { id: "windows", label: "Windows", caption: "Клиент Windows x64 с локальным SQLite и автообновлением", cta: "Скачать для Windows" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview с офлайн-режимом и обновлениями", cta: "Скачать для Linux" },
        { id: "ios", label: "iOS", caption: "Нативное приложение SwiftUI с сохранением и офлайн-работой", cta: "Открыть в App Store" },
        { id: "android", label: "Android", caption: "Google Play и подписанный APK с офлайн-редактированием", cta: "Открыть в Google Play" },
        { id: "web", label: "Web", caption: "Полноценное рабочее пространство в официальном Cloud", cta: "Открыть официальный Cloud", badge: "CLOUD" },
        { id: "clipper", label: "Клиппер", caption: "Расширения Chrome, Edge и Firefox с парсерами 20+ сайтов", cta: "Установить Web Clipper" },
      ],
      cloudCta: "Попробовать Cloud бесплатно",
      pricingLinkLabel: "Тарифы",
      demoCta: "Онлайн-демо",
      deployCta: "Развернуть с ИИ",
      migrationCta: "Перенос из других сервисов",
      migrationSub: "Импорт в один клик из Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Word (.docx), Markdown и CSV / XLSX",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Прозрачный код" },
        { title: "Без лимита устройств", sub: "Нативные клиенты · SQLite офлайн" },
        { title: "Cloud или Self-Hosted", sub: "Официальный Cloud · Cloudflare · Docker" },
      ],
      iosNotice: null,
    },
    intro: {
      heading: "Пишите естественно",
      body: "Без рекламы, ограничений на устройства и дорогих подписок. EdgeEver возвращает лёгкость классических трёх панелей — с открытыми данными и нативными ИИ-агентами.",
    },
    pillars: [
      {
        id: "writing",
        tone: "blue",
        title: "Классический трёхпанельный редактор",
        bullets: [
          "Дерево блокнотов, список и редактор остаются быстрыми при 10 000+ заметках, с пресетами ширины/масштаба в режиме фокусировки и многооконностью на десктопе.",
          "Мгновенное переключение WYSIWYG и Markdown, шаблоны, сворачиваемые блоки кода, прямая вставка таблиц Excel/WPS, regex, оглавление и история версий.",
          "Встраивайте блоки доски Excalidraw, карточки закладок, ссылки на заметки с якорями заголовков и видео Bilibili/YouTube прямо в текст.",
        ],
        caption: "Три панели · WYSIWYG и Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Нативная работа с ИИ-агентами",
        bullets: [
          "Встроенный Remote MCP с правами на уровне блокнотов, формулами и автоматизациями таблиц, скачиванием вложений и открытым протоколом внешних коннекторов.",
          "Десктопный ACP подключает 11 локальных агентов (Codex, Claude Code, Antigravity, OpenCode, OpenClaw и др.) с выбором модели и уровня рассуждения.",
          "Боковая панель ИИ с мастером BYOK (OpenAI, Claude, Gemini) и шифруемыми пользовательскими заголовками для резюме, редактуры и переводов.",
        ],
        caption: "Локальные агенты ACP и Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Визуальные заметки и публикация",
        bullets: [
          "ИИ-таблицы с 6 представлениями (формулы, автоматизации, заметки строк и формы), отдельные и встроенные доски, карты с изображениями узлов, диаграммы, инфографика и постеры.",
          "Копирование с форматированием и изображениями для прямой вставки в блоги и Substack.",
          "Публикация целых блокнотов как статических сайтов и экспорт в PNG, Markdown, HTML, PDF и XLSX.",
        ],
        caption: "Интеллект-карты, постеры и публикация",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Синхронизация и полный контроль",
        bullets: [
          "Официальные приложения для Web, macOS, Windows, Linux, iOS, Android и браузеров на 9 языках; на мобильных — `/`-меню, оглавление и нативные таблицы.",
          "Офлайн-зеркало SQLite, резервные копии по расписанию, шифрование .edgeever.enc и синхронизация WebDAV.",
          "ZIP-архивы без потерь (Markdown + вложения) и импорт из Evernote, Obsidian, Notion, Word (.docx) и CSV/XLSX.",
        ],
        caption: "Перенос заметок и ZIP-бэкапы без потерь",
      },
    ],
    more: {
      heading: "И многое другое",
      subheading: "Продуманные инструменты, которые не отвлекают от текста, но всегда под рукой.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Копирование с оформлением.", body: "Сохраняет форматирование и картинки при вставке в блоги и рассылки." },
        { icon: "bx:bx-file", lead: "Большие вложения с докачкой.", body: "Загрузка до 1 GiB, предпросмотр PDF/Word, нативное видео на мобильных и QuickLook, пакетная очистка и автосохранение с десктопа." },
        { icon: "bx:bx-globe", lead: "Публикация сайтов и ссылок.", body: "Публикуйте блокноты с сортировкой глав по времени или делитесь заметками с широким режимом, паролем и сроком действия." },
        { icon: "bx:bx-shield-quarter", lead: "Мультиаккаунт и TOTP 2FA.", body: "Изолированные рабочие пространства, полное управление аккаунтами, внутренний доступ только для чтения и контроль сессий." },
        { icon: "bx:bx-microphone", lead: "Запись голоса и ИИ-расшифровка.", body: "Запись прямо в вебе и на десктопе с автотранскрибацией, локальным извлечением аудио и регулировкой скорости." },
      ],
      cards: {
        diagrams: { title: "ИИ-карты и диаграммы", desc: "Генерируйте интерактивные интеллект-карты (с изображениями в узлах и зумом) и диаграммы Mermaid из текстового запроса." },
        clipper: { title: "Веб-клиппер для 20+ сайтов", desc: "Точные парсеры для WeChat, X, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard, Figma, Shopify, YouTube, Medium, Substack, Feishu и др." },
        tables: { title: "ИИ-таблицы (6 видов), формулы и формы", desc: "Таблица, Канбан, Календарь, Галерея, Список и График с формулами, автоматизациями, заметками строк, CSV/XLSX и формами без входа." },
        whiteboard: { title: "Доски, встроенные холсты и постеры", desc: "Отдельные бесконечные доски Excalidraw или блоки доски внутри заметок, редактируемые постеры и ИИ-инфографика." },
        plugins: { title: "Официальный маркетплейс, автосинхронизация и темы", desc: "Встроенный официальный маркетплейс с установкой в один клик с GitHub/Manifest и автосинхронизацией между вебом и десктопом (включая EdgeEver Tasks и EdgeEver AI Memory); расширение через @edgeever/plugin-api и JSON-темы." },
        math: {
          title: "Формулы и подсветка кода",
          desc: "Чёткий рендеринг формул KaTeX и подсветка синтаксиса с сохранением исходного текста.",
          noteTitle: "Базельская задача",
          noteIntro: "Так как p = 2 > 1, этот ряд",
          noteHighlight: "сходится",
          noteCaption: "Эйлер нашёл его точное значение:",
        },
      },
    },
    deploy: {
      heading: "Начало работы",
      subheading: "100% совпадение функций в официальном Cloud и self-hosted, с переносом данных без потерь в любой момент.",
      cloud: {
        title: "Официальный Cloud",
        badge: "Без настройки · Управляемый",
        tagline: "Без настройки Cloudflare, привязки карты к R2, своего домена и VPS — войдите и работайте сразу.",
        points: [
          "Изолированное рабочее пространство за 1 минуту на любых устройствах",
          "10 ГБ (Pro) / 50 ГБ (Ultra) хранилища и отдельный домен для публичных ссылок",
          "Управляемые бэкапы — данные платных пользователей никогда не удаляются",
          "Без привязки: выгрузите архив и перейдите на self-hosted в любой момент",
        ],
        price: "$36",
        originalPrice: "$48",
        unit: "/ год",
        promoTag: "Новый год · -25%",
        priceNote: "30 дней бесплатно · Разовый годовой пакет без автопродления · Возврат 14 дней",
        cta: "Попробовать бесплатно",
        secondaryCta: "Посмотреть все тарифы",
      },
      cloudflare: {
        title: "Cloudflare Serverless",
        badge: "Рекомендуем · Без VPS",
        points: [
          "Не нужно арендовать VPS и настраивать SSL-сертификаты",
          "Укладывается в бесплатные лимиты Cloudflare (~150 тыс. коротких заметок и ~50 тыс. изображений)",
          "Развёртывание через ИИ-агента или за 7 шагов в браузере",
          "Автоматическая синхронизация релизов через GitHub Actions",
          "Поддержка своего домена и S3-совместимого хранилища",
          "Полная синхронизация, веб-интерфейс и Remote MCP из коробки",
        ],
        price: "0 ₽",
        unit: "/ мес.",
        priceNote: "На бесплатных квотах Cloudflare Workers, D1 и R2",
        cta: "Развернуть с ИИ-агентом",
        secondaryCta: "Ручная инструкция (7 шагов)",
      },
      docker: {
        title: "Docker Self-Hosted",
        badge: "VPS / NAS",
        points: [
          "Тот же фронтенд, API, авторизация и MCP-сервер, что и в Cloudflare",
          "Установка одной командой с автогенерацией пароля и Docker Compose",
          "SQLite + локальный диск или S3-хранилище без искусственных квот",
          "Нативные образы amd64 и arm64 для VPS, NAS и домашних серверов",
          "Ежедневное автообновление или ручное через ~/edgeever/update.sh",
          "Отлично подходит для больших архивов и приватных сетей",
        ],
        commandLabel: "Быстрый старт",
        copyLabel: "Копировать",
        copiedLabel: "Скопировано",
        footnote: "Обновляйте в любое время командой ~/edgeever/update.sh",
        cta: "Подробное руководство Docker",
      },
    },
    community: {
      heading: "Руководства и сообщество",
      subheading: "Посмотрите 20 реальных примеров, инструкции по миграции и присоединяйтесь к сообществу.",
      showcaseCta: "Смотреть 20 реальных примеров",
      comparisonCta: "Сравнение open-source заметочников",
      links: { github: "GitHub", telegram: "Telegram", demo: "Онлайн-демо" },
      techHeading: "Создан на основе современного и производительного технологического стека",
    },
  },
};
