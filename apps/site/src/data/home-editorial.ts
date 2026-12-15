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
      roadmap: string;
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
        "支持多端瞬时同步，保留经典三栏效率，内置多维表格、白板、图表与原生 MCP / ACP。免费部署于 Cloudflare，或用 Docker 自托管。",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + 本地 SQLite，支持多窗口与本机 ACP", cta: "下载 macOS 版" },
        { id: "windows", label: "Windows", caption: "x64 客户端，支持资源管理器右键发送与自动更新", cta: "下载 Windows 版" },
        { id: "linux", label: "Linux", caption: "x64 AppImage Preview，支持离线镜像与自动更新", cta: "下载 Linux 版" },
        { id: "ios", label: "iOS", caption: "原生 SwiftUI 架构，支持系统分享剪藏与离线编辑", cta: "前往 App Store" },
        { id: "android", label: "Android", caption: "Google Play 与签名 APK，支持离线编辑与微信文章剪藏", cta: "前往 Google Play" },
        { id: "web", label: "Web", caption: "免安装浏览器工作台，响应式 PWA 随时打开即写", cta: "打开在线演示", badge: "DEMO" },
        { id: "clipper", label: "剪藏插件", caption: "Chrome / Edge / Firefox 全上架，支持 20+ 平台深度解析", cta: "安装浏览器插件" },
      ],
      demoCta: "体验在线演示",
      deployCta: "一键 AI 部署",
      migrationCta: "第三方笔记一键迁入",
      migrationSub: "支持 Evernote、Obsidian、Notion、思源、flomo、Joplin 与 Markdown",
      trustItems: [
        { title: "100% 开源", sub: "AGPL-3.0 协议 · 架构透明" },
        { title: "不限设备数", sub: "全平台客户端 · 离线 SQLite" },
        { title: "零服务器门槛", sub: "Cloudflare 免费额度 / Docker" },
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
          "目录树、笔记列表与编辑器经典三栏布局，万篇笔记依然轻快流畅，桌面端支持多窗口编辑。",
          "富文本所见即所得与 Markdown 源码一键切换，内置模板库、大纲折叠与版本历史。",
          "无限级笔记本嵌套与标签体系，支持中文分词全文检索及单篇/单本自定义排版样式。",
        ],
        caption: "经典三栏工作区 · 富文本 / Markdown 双视图",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI 原生，双协议深度协同",
        bullets: [
          "内置 Remote MCP 与外部连接器（Notion、飞书文档、IMAP 邮件），按笔记本白名单精细授权。",
          "桌面端通过 ACP 直连本机 Agent（Codex、Claude Code、Antigravity 等），零门槛协同整理知识库。",
          "常驻 AI 伴侣侧边栏支持 BYOK（OpenAI、Claude、Gemini 等），随时总结、润色、翻译与续写。",
        ],
        caption: "桌面端本机 ACP Agent 与 Remote MCP 协同",
      },
      {
        id: "rich",
        tone: "sage",
        title: "多模态富笔记与创作者排版",
        bullets: [
          "在笔记中直接创作 AI 多维表格与公开表单、Excalidraw 白板、思维导图、流程图、信息图与海报。",
          "一键复制为带内联样式的富文本，直接粘贴到微信公众号、知乎、X Articles 或 Substack。",
          "内置精美长图主题与多格式导出（PNG、Markdown、HTML、PDF），让笔记一步到位变成作品。",
        ],
        caption: "AI 图表、海报画布与创作者一键排版",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "多端瞬时同步与完整数据主权",
        bullets: [
          "覆盖 Web、macOS、Windows、Linux、iOS、Android 与三端浏览器剪藏插件，跨设备低延迟瞬时同步，内置 9 种界面语言。",
          "客户端离线优先 SQLite 镜像，支持桌面端定时本地备份、.edgeever.enc 加密与 WebDAV 异地同步。",
          "标准明文 Markdown + 附件无损 ZIP 导入导出，原生 GUI 一键迁入 Evernote、Obsidian、Notion 等。",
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
          lead: "大附件断点续传与原生回写。",
          body: "支持最高 1 GiB 分片上传，PDF/Word 内联预览，桌面端用本地软件修改自动回写保存。",
        },
        {
          icon: "bx:bx-globe",
          lead: "知识库建站与加密分享。",
          body: "一键把整本笔记本发布为带目录树的独立站点，或生成自定义链接、密码与阅览计数的单篇分享。",
        },
        {
          icon: "bx:bx-shield-quarter",
          lead: "多账号隔离与 TOTP 2FA。",
          body: "单实例支持多账号独立工作区、实例内只读共享、防爆破限流与完整会话管理。",
        },
        {
          icon: "bx:bx-microphone",
          lead: "AI 音视频转写。",
          body: "客户端本地抽取与分片音频，直连兼容语音模型，将会议录音或播客快速转入笔记。",
        },
      ],
      cards: {
        diagrams: {
          title: "AI 思维导图与架构图",
          desc: "对话一句话生成可交互思维导图与 Mermaid 流程图、时序图和架构图，支持自动布局与矢量导出。",
        },
        clipper: {
          title: "20+ 平台深度网页剪藏",
          desc: "精准提取小红书、X、知乎、Reddit、GitHub、飞书文档、YouTube、B 站等网页正文、选区与图片。",
        },
        tables: {
          title: "AI 多维表格与公开表单",
          desc: "提示词生成结构化数据表，支持多视图筛选排序、CSV/XLSX 导入，以及一键发布免登录收集表单。",
        },
        whiteboard: {
          title: "白板与画布海报笔记",
          desc: "内置 Excalidraw 无限画布随手草绘，同时提供原生画布海报笔记与 AI 信息图，双击即改封面配图。",
        },
        plugins: {
          title: "插件市场与无代码主题",
          desc: "通过 @edgeever/plugin-api 扩展侧边栏、命令与定时任务；用声明式 JSON 主题跨端同步定制外观。",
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
      heading: "完全免费，自由部署",
      subheading: "无订阅墙、无功能阉割。同一套开源代码，按你的习惯选择托管方式。",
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
        roadmap: "公开路线图",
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
        "支援多端瞬時同步，保留經典三欄效率，內建多維表格、白板、圖表與原生 MCP / ACP。免費部署於 Cloudflare，或用 Docker 自託管。",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + 本機 SQLite，支援多視窗與本機 ACP", cta: "下載 macOS 版" },
        { id: "windows", label: "Windows", caption: "x64 用戶端，支援檔案總管右鍵傳送與自動更新", cta: "下載 Windows 版" },
        { id: "linux", label: "Linux", caption: "x64 AppImage Preview，支援離線鏡像與自動更新", cta: "下載 Linux 版" },
        { id: "ios", label: "iOS", caption: "原生 SwiftUI 架構，支援系統分享剪藏與離線編輯", cta: "前往 App Store" },
        { id: "android", label: "Android", caption: "Google Play 與簽名 APK，支援離線編輯與文章剪藏", cta: "前往 Google Play" },
        { id: "web", label: "Web", caption: "免安裝瀏覽器工作台，響應式 PWA 隨時開啟即寫", cta: "開啟線上演示", badge: "DEMO" },
        { id: "clipper", label: "剪藏外掛", caption: "Chrome / Edge / Firefox 全上架，支援 20+ 平台深度解析", cta: "安裝瀏覽器外掛" },
      ],
      demoCta: "體驗線上演示",
      deployCta: "一鍵 AI 部署",
      migrationCta: "第三方筆記一鍵匯入",
      migrationSub: "支援 Evernote、Obsidian、Notion、思源、flomo、Joplin 與 Markdown",
      trustItems: [
        { title: "100% 開源", sub: "AGPL-3.0 授權 · 架構透明" },
        { title: "不限裝置數", sub: "全平台用戶端 · 離線 SQLite" },
        { title: "零伺服器門檻", sub: "Cloudflare 免費額度 / Docker" },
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
          "目錄樹、筆記清單與編輯器經典三欄版面，萬篇筆記依舊輕快流暢，桌面端支援多視窗編輯。",
          "富文本所見即所得與 Markdown 原始碼一鍵切換，內建範本庫、大綱摺疊與版本歷史。",
          "無限層級筆記本巢狀與標籤體系，支援中文斷詞全文檢索與自訂排版樣式。",
        ],
        caption: "經典三欄工作區 · 富文本 / Markdown 雙檢視",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI 原生，雙協定深度協同",
        bullets: [
          "內建 Remote MCP 與外部連接器（Notion、飛書文件、IMAP 郵件），可依筆記本白名單細粒度授權。",
          "桌面端透過 ACP 直連本機 Agent（Codex、Claude Code、Antigravity 等），低延遲整理知識庫。",
          "常駐 AI 伴侶側邊欄支援 BYOK（OpenAI、Claude、Gemini 等），隨時摘要、潤飾、翻譯與續寫。",
        ],
        caption: "桌面端本機 ACP Agent 與 Remote MCP 協同",
      },
      {
        id: "rich",
        tone: "sage",
        title: "多模態富筆記與創作者排版",
        bullets: [
          "在筆記中直接建立 AI 多維表格與公開表單、Excalidraw 白板、心智圖、流程圖、資訊圖與海報。",
          "一鍵複製為帶內聯樣式的富文本，直接貼到微信公眾號、知乎、X Articles 或 Substack。",
          "內建精美長圖主題與多格式匯出（PNG、Markdown、HTML、PDF），讓筆記輕鬆變成作品。",
        ],
        caption: "AI 圖表、海報畫布與創作者一鍵排版",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "多端瞬時同步與完整資料主權",
        bullets: [
          "涵蓋 Web、macOS、Windows、Linux、iOS、Android 與三大瀏覽器剪藏外掛，跨裝置低延遲瞬時同步，內建 9 種介面語言。",
          "用戶端離線優先 SQLite 鏡像，支援桌面端排程本機備份、.edgeever.enc 加密與 WebDAV 異地同步。",
          "標準純文字 Markdown + 附件無損 ZIP 匯入匯出，原生 GUI 一鍵遷移 Evernote、Obsidian、Notion 等。",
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
          body: "支援最高 1 GiB 分片上傳，PDF/Word 內嵌預覽，桌面端以本機軟體編輯後自動回寫儲存。",
        },
        {
          icon: "bx:bx-globe",
          lead: "知識庫建站與加密分享。",
          body: "一鍵將整本筆記本發佈為帶目錄樹的獨立網站，或產生含密碼與到期日的單篇分享連結。",
        },
        {
          icon: "bx:bx-shield-quarter",
          lead: "多帳號隔離與 TOTP 2FA。",
          body: "單一實例支援多帳號獨立空間、內部唯讀共享、防暴力破解限流與完整工作階段管理。",
        },
        {
          icon: "bx:bx-microphone",
          lead: "AI 影音語音轉寫。",
          body: "用戶端本機抽取與分段音訊，直連相容語音模型，快速把會議錄音或播客轉為筆記。",
        },
      ],
      cards: {
        diagrams: {
          title: "AI 心智圖與架構圖",
          desc: "一句話產生互動心智圖與 Mermaid 流程圖、循序圖與架構圖，支援自動排版與向量匯出。",
        },
        clipper: {
          title: "20+ 平台深度網頁剪藏",
          desc: "精準擷取小紅書、X、知乎、Reddit、GitHub、飛書文件、YouTube 等網頁正文、選區與圖片。",
        },
        tables: {
          title: "AI 多維表格與公開表單",
          desc: "提示詞建立結構化資料表，支援多檢視篩選排序、CSV/XLSX 匯入與免登入公開收集表單。",
        },
        whiteboard: {
          title: "白板與畫布海報筆記",
          desc: "內建 Excalidraw 無限畫布隨手草繪，另提供原生海報畫布與 AI 資訊圖，雙擊即可編修。",
        },
        plugins: {
          title: "外掛市集與無程式碼主題",
          desc: "透過 @edgeever/plugin-api 擴充側邊欄、指令與排程任務；使用聲明式 JSON 主題跨端同步外觀。",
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
      heading: "完全免費，自由部署",
      subheading: "無訂閱牆、無功能閹割。同一套開源程式碼，依你的習慣選擇託管方式。",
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
        roadmap: "公開路線圖",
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
        "Instant all-platform sync in a classic three-pane workspace, with rich visual notes and native MCP & ACP. Free on Cloudflare or self-hosted via Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + local SQLite, multi-window & native ACP", cta: "Download for macOS" },
        { id: "windows", label: "Windows", caption: "Windows x64 desktop client with local SQLite & auto-updates", cta: "Download for Windows" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview with offline mirror & updates", cta: "Download for Linux" },
        { id: "ios", label: "iOS", caption: "Native SwiftUI app with share-sheet clipping & offline edits", cta: "Get on App Store" },
        { id: "android", label: "Android", caption: "Google Play & signed APK with offline editing & share sheet", cta: "Get on Google Play" },
        { id: "web", label: "Web", caption: "Full responsive browser workspace — zero setup to try", cta: "Try Live Demo", badge: "DEMO" },
        { id: "clipper", label: "Clipper", caption: "Chrome, Edge & Firefox extensions with 20+ site parsers", cta: "Install Web Clipper" },
      ],
      demoCta: "Try Live Demo",
      deployCta: "Deploy with AI",
      migrationCta: "Migrate from third-party apps",
      migrationSub: "One-click import from Evernote, Obsidian, Notion, SiYuan, flomo, Joplin & Markdown",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Transparent stack" },
        { title: "Unlimited Devices", sub: "Native apps · Offline SQLite" },
        { title: "Zero-Cost Hosting", sub: "Cloudflare Free Tier or Docker" },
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
          "Familiar tree view, note list, and distraction-free editor that stays fast even past 10,000+ notes, with multi-window editing on desktop.",
          "Switch seamlessly between WYSIWYG rich text and Markdown source, with templates, foldable outlines, and revision history.",
          "Unlimited nested notebooks, tags, relaxed full-text search, and per-notebook custom typography and color palettes.",
        ],
        caption: "Three-pane workspace · Dual WYSIWYG & Markdown editor",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI-native collaboration",
        bullets: [
          "Built-in Remote MCP with per-notebook whitelist permissions, plus external connectors for Notion, Feishu Docs, and IMAP email.",
          "Desktop ACP drives local agents—Codex, Claude Code, Antigravity, and more—directly alongside your knowledge base.",
          "Companion AI sidebar with BYOK support (OpenAI, Anthropic, Gemini & custom endpoints) for summaries, edits, and translations.",
        ],
        caption: "Local ACP agents & Remote MCP integration",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Rich visual notes & publishing",
        bullets: [
          "Go beyond plain prose with AI multi-dimensional tables, public forms, Excalidraw whiteboards, mind maps, diagrams, infographics, and canvas posters.",
          "Copy as styled rich text to paste straight into WeChat, Substack, X Articles, and blogs with images preserved.",
          "Publish entire notebooks as standalone knowledge-base websites, or export curated long-image posters, Markdown, HTML, and PDF.",
        ],
        caption: "Mind maps, posters & one-click rich publishing",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "All-platform sync & ownership",
        bullets: [
          "Official apps for Web, macOS, Windows, Linux, iOS, Android, and Chrome/Edge/Firefox Web Clipper in 9 UI languages.",
          "Offline-first SQLite mirrors with scheduled desktop backups, optional .edgeever.enc encryption, and WebDAV off-site sync.",
          "Lossless plaintext Markdown + attachment ZIP archives, plus one-click GUI migration from Evernote, Obsidian, Notion, and more.",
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
          body: "5 MiB multipart uploads up to 1 GiB, inline PDF/Word previews, and automatic native-app edit writeback.",
        },
        {
          icon: "bx:bx-globe",
          lead: "Publish sites & share links.",
          body: "Turn notebooks into password-optional static sites, or share single notes with custom slugs, expiry dates, and raw Markdown.",
        },
        {
          icon: "bx:bx-shield-quarter",
          lead: "Multi-account & TOTP 2FA.",
          body: "Isolated workspaces per account, internal read-only sharing, rate limiting, and active session control.",
        },
        {
          icon: "bx:bx-microphone",
          lead: "AI audio & video transcription.",
          body: "Client-side audio extraction and chunking wired directly to OpenAI-compatible speech models.",
        },
      ],
      cards: {
        diagrams: {
          title: "AI Mind Maps & Diagrams",
          desc: "Generate interactive mind maps and live Mermaid flowcharts, sequence, and architecture diagrams from a prompt.",
        },
        clipper: {
          title: "20+ Platform Web Clipper",
          desc: "Structured parsers for X, Reddit, GitHub, YouTube, Medium, Substack, Xiaohongshu, Zhihu, Feishu Docs, and more.",
        },
        tables: {
          title: "AI Tables & Public Forms",
          desc: "Prompt-to-database tables with views, multi-field sorting, CSV/XLSX import, and login-free collection forms.",
        },
        whiteboard: {
          title: "Whiteboards & Canvas Posters",
          desc: "Built-in Excalidraw infinite canvas for freehand sketching, plus editable canvas posters and AI infographics.",
        },
        plugins: {
          title: "Plugins & Codeless Themes",
          desc: "Extend sidebars, commands, and scheduled tasks via @edgeever/plugin-api, or style the workspace with JSON themes.",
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
      heading: "Free & self-hosted",
      subheading: "Zero subscription fees and zero locked features. Run the exact same open-source stack where you want.",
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
        roadmap: "Roadmap",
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
        "Sincronización instantánea multiplataforma en un espacio clásico de tres paneles, con notas visuales y MCP / ACP nativos. Gratis en Cloudflare o con Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + SQLite local, multiventana y ACP nativo", cta: "Descargar para macOS" },
        { id: "windows", label: "Windows", caption: "Cliente x64 con SQLite local y actualizaciones automáticas", cta: "Descargar para Windows" },
        { id: "linux", label: "Linux", caption: "AppImage x64 Preview con copia offline y actualizaciones", cta: "Descargar para Linux" },
        { id: "ios", label: "iOS", caption: "App nativa SwiftUI con guardado compartido y edición offline", cta: "Abrir en App Store" },
        { id: "android", label: "Android", caption: "Google Play y APK firmado con edición offline y captura", cta: "Abrir en Google Play" },
        { id: "web", label: "Web", caption: "Espacio de trabajo completo en el navegador sin instalación", cta: "Probar demo en vivo", badge: "DEMO" },
        { id: "clipper", label: "Clipper", caption: "Extensiones para Chrome, Edge y Firefox con 20+ sitios", cta: "Instalar Web Clipper" },
      ],
      demoCta: "Probar demo en vivo",
      deployCta: "Desplegar con IA",
      migrationCta: "Migrar desde otras apps",
      migrationSub: "Importación en un clic desde Evernote, Obsidian, Notion, SiYuan, flomo y Joplin",
      trustItems: [
        { title: "100% Código Abierto", sub: "AGPL-3.0 · Arquitectura abierta" },
        { title: "Sin límite de dispositivos", sub: "Apps nativas · SQLite offline" },
        { title: "Despliegue gratuito", sub: "Cloudflare gratis o Docker" },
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
          "Árbol de cuadernos, lista de notas y editor fluido incluso con más de 10.000 notas, con múltiples ventanas en escritorio.",
          "Alterna al instante entre editor visual WYSIWYG y código Markdown, con plantillas, esquemas plegables e historial.",
          "Jerarquía ilimitada de carpetas, etiquetas, búsqueda de texto completo y tipografía personalizable.",
        ],
        caption: "Espacio de tres paneles · Editor dual WYSIWYG y Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Colaboración nativa con IA",
        bullets: [
          "Remote MCP con permisos por cuaderno y conectores externos para Notion, Feishu Docs y correo IMAP.",
          "ACP en escritorio conecta agentes locales como Codex, Claude Code o Antigravity directamente a tus notas.",
          "Barra lateral de IA con tus propias claves (OpenAI, Claude, Gemini) para resumir, corregir y traducir.",
        ],
        caption: "Agentes ACP locales e integración Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Notas visuales y publicación",
        bullets: [
          "Crea tablas multidimensionales con IA, formularios públicos, pizarras Excalidraw, mapas mentales, diagramas e infografías.",
          "Copia texto enriquecido listo para pegar en blogs, Substack o editores sociales conservando formato e imágenes.",
          "Publica cuadernos enteros como sitios web estáticos o exporta pósteres, Markdown, HTML y PDF.",
        ],
        caption: "Mapas mentales, pósteres y publicación en un clic",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Sincronización y soberanía total",
        bullets: [
          "Clientes oficiales para Web, macOS, Windows, Linux, iOS, Android y navegadores en 9 idiomas.",
          "SQLite offline-first con copias programadas en escritorio, cifrado .edgeever.enc y sincronización WebDAV.",
          "Archivos ZIP sin pérdida con Markdown y adjuntos, además de migración GUI desde Evernote, Obsidian y Notion.",
        ],
        caption: "Migración nativa y copias ZIP sin pérdida",
      },
    ],
    more: {
      heading: "Y mucho más",
      subheading: "Funciones avanzadas pensadas para aparecer solo cuando las necesitas.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Copia con formato.", body: "Conserva estilos e imágenes al pegar directamente en blogs y newsletters." },
        { icon: "bx:bx-file", lead: "Adjuntos grandes reanudables.", body: "Subidas multiparte hasta 1 GiB, vista previa PDF/Word y guardado directo desde apps nativas." },
        { icon: "bx:bx-globe", lead: "Publicación y enlaces compartidos.", body: "Publica cuadernos como sitios estáticos o comparte notas con contraseña y fecha de expiración." },
        { icon: "bx:bx-shield-quarter", lead: "Multicuenta y 2FA TOTP.", body: "Espacios aislados, compartición de solo lectura interna y control de sesiones." },
        { icon: "bx:bx-microphone", lead: "Transcripción de audio y vídeo.", body: "Extracción local de audio conectada directamente a modelos de voz compatibles con OpenAI." },
      ],
      cards: {
        diagrams: { title: "Mapas mentales y diagramas IA", desc: "Genera mapas mentales interactivos y diagramas Mermaid con una sola instrucción." },
        clipper: { title: "Web Clipper para 20+ plataformas", desc: "Captura limpia para X, Reddit, GitHub, YouTube, Medium, Substack, Feishu y más." },
        tables: { title: "Tablas IA y formularios", desc: "Tablas estructuradas con vistas, filtros, importación CSV/XLSX y formularios públicos sin registro." },
        whiteboard: { title: "Pizarras y pósteres", desc: "Lienzo infinito Excalidraw integrado y notas tipo póster editables con doble clic." },
        plugins: { title: "Plugins y temas sin código", desc: "Amplía la app con @edgeever/plugin-api y personaliza el aspecto con temas JSON sincronizados." },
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
      heading: "Gratis y autohospedado",
      subheading: "Sin cuotas ni funciones bloqueadas. El mismo código abierto donde tú prefieras.",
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
      links: { github: "GitHub", telegram: "Telegram", roadmap: "Hoja de ruta", demo: "Demo en vivo" },
      techHeading: "Construido con una pila tecnológica moderna y eficiente",
    },
  },

  de: {
    hero: {
      headlinePrefix: "KI-native Open-Source-",
      headlineAccent: "Cloud-Notizen",
      headlineSuffix: "",
      subtitle:
        "Sofortige Multi-Device-Synchronisation im klassischen Drei-Spalten-Layout, mit visuellen Notizen sowie nativem MCP & ACP. Kostenlos auf Cloudflare oder per Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + lokales SQLite, Multi-Window & natives ACP", cta: "Für macOS laden" },
        { id: "windows", label: "Windows", caption: "Windows-x64-Client mit lokalem SQLite & Auto-Updates", cta: "Für Windows laden" },
        { id: "linux", label: "Linux", caption: "Linux-x64-AppImage Preview mit Offline-Spiegel & Updates", cta: "Für Linux laden" },
        { id: "ios", label: "iOS", caption: "Native SwiftUI-App mit Share-Sheet & Offline-Bearbeitung", cta: "Im App Store laden" },
        { id: "android", label: "Android", caption: "Google Play & signierte APK mit Offline-Bearbeitung", cta: "Bei Google Play" },
        { id: "web", label: "Web", caption: "Vollständiger Browser-Arbeitsbereich ohne Installation", cta: "Live-Demo öffnen", badge: "DEMO" },
        { id: "clipper", label: "Clipper", caption: "Erweiterungen für Chrome, Edge & Firefox mit 20+ Parsern", cta: "Web Clipper installieren" },
      ],
      demoCta: "Live-Demo testen",
      deployCta: "Mit KI deployen",
      migrationCta: "Aus anderen Apps migrieren",
      migrationSub: "Ein-Klick-Import aus Evernote, Obsidian, Notion, SiYuan, flomo & Joplin",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Offene Architektur" },
        { title: "Ohne Gerätelimit", sub: "Native Apps · Offline-SQLite" },
        { title: "Kostenlos betreibbar", sub: "Cloudflare Free Tier / Docker" },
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
          "Ordnerbaum, Notizliste und Editor bleiben selbst bei über 10.000 Notizen blitzschnell – inklusive Multi-Window auf dem Desktop.",
          "Nahtloser Wechsel zwischen WYSIWYG und Markdown-Quelltext mit Vorlagen, faltbaren Gliederungen und Versionsverlauf.",
          "Unbegrenzt verschachtelte Notizbücher, Tags, Volltextsuche sowie individuelle Typografie- und Farb-Presets.",
        ],
        caption: "Drei-Spalten-Arbeitsbereich · WYSIWYG & Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "KI-native Zusammenarbeit",
        bullets: [
          "Integriertes Remote MCP mit Notizbuch-Whitelists sowie Konnektoren für Notion, Feishu Docs und IMAP-E-Mails.",
          "Desktop-ACP steuert lokale Agenten wie Codex, Claude Code oder Antigravity direkt in deiner Wissensbasis.",
          "Begleitende KI-Seitenleiste mit eigenen API-Keys (OpenAI, Claude, Gemini) zum Zusammenfassen, Korrigieren und Übersetzen.",
        ],
        caption: "Lokale ACP-Agenten & Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Visuelle Notizen & Publishing",
        bullets: [
          "KI-Datenbanken und öffentliche Formulare, Excalidraw-Whiteboards, Mindmaps, Mermaid-Diagramme, Infografiken und Poster.",
          "Als formatierten Rich-Text kopieren und sauber inklusive Bildern in Blogs, Substack oder Newsletter einfügen.",
          "Ganze Notizbücher als statische Wissens-Websites veröffentlichen oder als Bild, Markdown, HTML und PDF exportieren.",
        ],
        caption: "Mindmaps, Poster & Rich-Text-Export",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Sync auf allen Geräten & Datenhoheit",
        bullets: [
          "Offizielle Apps für Web, macOS, Windows, Linux, iOS, Android und Browser-Clipper in 9 Sprachen.",
          "Offline-first SQLite mit geplanten Desktop-Backups, optionaler .edgeever.enc-Verschlüsselung und WebDAV-Sync.",
          "Verlustfreie ZIP-Archive mit Klartext-Markdown und Anhängen plus Ein-Klick-Import aus Evernote, Obsidian und Notion.",
        ],
        caption: "Native Migration & verlustfreie ZIP-Backups",
      },
    ],
    more: {
      heading: "Und noch viel mehr",
      subheading: "Durchdachte Profi-Funktionen, die erst dann hervortreten, wenn du sie brauchst.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Rich-Text-Kopie.", body: "Übernimmt Struktur und Bilder sauber beim Einfügen in Blogs und Newsletter." },
        { icon: "bx:bx-file", lead: "Große Anhänge & Rückschreiben.", body: "Fortsetzbare Uploads bis 1 GiB, PDF/Word-Vorschau und automatisches Zurückspeichern aus Desktop-Apps." },
        { icon: "bx:bx-globe", lead: "Wissens-Websites & Freigaben.", body: "Notizbücher als statische Seiten veröffentlichen oder Einzellinks mit Passwort und Ablaufdatum teilen." },
        { icon: "bx:bx-shield-quarter", lead: "Multi-Account & TOTP-2FA.", body: "Getrennte Arbeitsbereiche pro Konto, internes Lesen-Teilen und vollständige Sitzungsverwaltung." },
        { icon: "bx:bx-microphone", lead: "KI-Audio- & Videotranskription.", body: "Lokale Audio-Extraktion direkt an OpenAI-kompatible Sprachmodelle angebunden." },
      ],
      cards: {
        diagrams: { title: "KI-Mindmaps & Diagramme", desc: "Interaktive Mindmaps sowie Mermaid-Fluss-, Sequenz- und Architekturdiagramme per Prompt erstellen." },
        clipper: { title: "Web Clipper für 20+ Plattformen", desc: "Strukturierte Parser für X, Reddit, GitHub, YouTube, Medium, Substack, Feishu Docs und mehr." },
        tables: { title: "KI-Tabellen & Formulare", desc: "Strukturierte Tabellen mit Ansichten, Filtern, CSV/XLSX-Import und öffentlichen Sammelformularen." },
        whiteboard: { title: "Whiteboards & Poster-Canvas", desc: "Integriertes Excalidraw-Whiteboard sowie direkt bearbeitbare Poster-Notizen und KI-Infografiken." },
        plugins: { title: "Plugins & No-Code-Themes", desc: "Erweiterbar über @edgeever/plugin-api und geräteübergreifend synchronisierte JSON-Themes." },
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
      heading: "Kostenlos & selbst gehostet",
      subheading: "Kein Abo, keine Paywall. Derselbe Open-Source-Stack genau dort, wo du ihn betreiben willst.",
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
      links: { github: "GitHub", telegram: "Telegram", roadmap: "Roadmap", demo: "Live-Demo" },
      techHeading: "Entwickelt mit einem modernen und effizienten Technologie-Stack",
    },
  },

  fr: {
    hero: {
      headlinePrefix: "Notes cloud open source ",
      headlineAccent: "natives IA",
      headlineSuffix: "",
      subtitle:
        "Synchronisation instantanée sur tous vos appareils dans un espace à trois volets, avec notes visuelles et MCP / ACP natifs. Gratuit sur Cloudflare ou Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + SQLite local, multi-fenêtres et ACP natif", cta: "Télécharger pour macOS" },
        { id: "windows", label: "Windows", caption: "Client Windows x64 avec SQLite local et mises à jour auto", cta: "Télécharger pour Windows" },
        { id: "linux", label: "Linux", caption: "AppImage x64 Preview avec mode hors ligne et mises à jour", cta: "Télécharger pour Linux" },
        { id: "ios", label: "iOS", caption: "App native SwiftUI avec feuille de partage et édition hors ligne", cta: "Ouvrir l’App Store" },
        { id: "android", label: "Android", caption: "Google Play et APK signé avec édition hors ligne", cta: "Ouvrir Google Play" },
        { id: "web", label: "Web", caption: "Espace complet dans le navigateur, prêt sans installation", cta: "Essayer la démo", badge: "DEMO" },
        { id: "clipper", label: "Clipper", caption: "Extensions Chrome, Edge et Firefox pour 20+ plateformes", cta: "Installer le Web Clipper" },
      ],
      demoCta: "Essayer la démo",
      deployCta: "Déployer avec l’IA",
      migrationCta: "Migrer depuis d’autres outils",
      migrationSub: "Import en un clic depuis Evernote, Obsidian, Notion, SiYuan, flomo et Joplin",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Code transparent" },
        { title: "Appareils illimités", sub: "Apps natives · SQLite hors ligne" },
        { title: "Hébergement gratuit", sub: "Cloudflare gratuit ou Docker" },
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
          "Arborescence, liste et éditeur ultra-rapides même au-delà de 10 000 notes, avec édition multi-fenêtres sur bureau.",
          "Bascule instantanée entre éditeur visuel WYSIWYG et Markdown, avec modèles, plan repliable et historique.",
          "Carnets imbriqués à l’infini, étiquettes, recherche plein texte et typographie personnalisable.",
        ],
        caption: "Espace à trois volets · Double mode WYSIWYG & Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Collaboration IA native",
        bullets: [
          "Remote MCP intégré avec permissions par carnet, plus connecteurs Notion, Feishu Docs et e-mail IMAP.",
          "ACP sur bureau pilote directement vos agents locaux (Codex, Claude Code, Antigravity) dans vos carnets.",
          "Barre latérale IA BYOK (OpenAI, Claude, Gemini) pour résumer, relire, traduire et enrichir vos textes.",
        ],
        caption: "Agents ACP locaux et Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Notes visuelles et publication",
        bullets: [
          "Tableaux multidimensionnels IA, formulaires publics, tableaux blancs Excalidraw, cartes mentales, diagrammes et affiches.",
          "Copie en texte enrichi pour coller directement dans vos blogs, Substack ou éditeurs sociaux avec images.",
          "Publiez un carnet entier en site statique ou exportez en image longue, Markdown, HTML et PDF.",
        ],
        caption: "Cartes mentales, affiches et publication rapide",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Synchronisation et souveraineté",
        bullets: [
          "Clients officiels Web, macOS, Windows, Linux, iOS, Android et Web Clipper dans 9 langues d’interface.",
          "SQLite hors ligne avec sauvegardes planifiées, chiffrement .edgeever.enc optionnel et synchro WebDAV.",
          "Archives ZIP sans perte (Markdown + pièces jointes) et import graphique depuis Evernote, Obsidian et Notion.",
        ],
        caption: "Migration native et sauvegardes ZIP sans perte",
      },
    ],
    more: {
      heading: "Et bien plus encore",
      subheading: "Des fonctionnalités avancées discrètes qui se révèlent exactement quand vous en avez besoin.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Copie en texte enrichi.", body: "Conserve mise en page et images dans vos blogs, newsletters et articles." },
        { icon: "bx:bx-file", lead: "Pièces jointes volumineuses.", body: "Envois repris jusqu’à 1 GiB, aperçu PDF/Word intégré et réécriture automatique depuis vos apps natives." },
        { icon: "bx:bx-globe", lead: "Sites de connaissances et partages.", body: "Publiez des carnets en sites statiques ou partagez une note avec mot de passe et expiration." },
        { icon: "bx:bx-shield-quarter", lead: "Multi-comptes et 2FA TOTP.", body: "Espaces isolés, partage interne en lecture seule et gestion complète des sessions." },
        { icon: "bx:bx-microphone", lead: "Transcription audio et vidéo IA.", body: "Extraction audio locale reliée directement aux modèles vocaux compatibles OpenAI." },
      ],
      cards: {
        diagrams: { title: "Cartes mentales et diagrammes IA", desc: "Créez des cartes mentales interactives et diagrammes Mermaid en une phrase." },
        clipper: { title: "Web Clipper 20+ plateformes", desc: "Extracteurs dédiés pour X, Reddit, GitHub, YouTube, Medium, Substack, Feishu et plus." },
        tables: { title: "Tableaux IA et formulaires", desc: "Bases structurées avec vues, filtres, import CSV/XLSX et formulaires publics sans connexion." },
        whiteboard: { title: "Tableaux blancs et affiches", desc: "Canevas infini Excalidraw intégré ainsi que notes affiches et infographies IA." },
        plugins: { title: "Plugins et thèmes sans code", desc: "Étendez l’application via @edgeever/plugin-api et personnalisez l’interface avec des thèmes JSON." },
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
      heading: "Gratuit et auto-hébergé",
      subheading: "Aucun abonnement, aucune fonction bridée. Le même socle open source hébergé selon vos choix.",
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
      links: { github: "GitHub", telegram: "Telegram", roadmap: "Feuille de route", demo: "Démo en direct" },
      techHeading: "Conçu avec une pile technologique moderne et performante",
    },
  },

  ja: {
    hero: {
      headlinePrefix: "AI ネイティブな",
      headlineAccent: "オープンソースノート",
      headlineSuffix: "",
      subtitle:
        "全端末の即時同期と定番の 3 ペイン構成。テーブル・ホワイトボード・図解、ネイティブ MCP / ACP を備え、Cloudflare 無料枠または Docker で運用可能。",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + ローカル SQLite、マルチウィンドウ・ACP 対応", cta: "macOS 版をダウンロード" },
        { id: "windows", label: "Windows", caption: "Windows x64 版、ローカル SQLite・自動アップデート対応", cta: "Windows 版をダウンロード" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview、オフライン同期対応", cta: "Linux 版をダウンロード" },
        { id: "ios", label: "iOS", caption: "ネイティブ SwiftUI、共有シートからの保存とオフライン編集", cta: "App Store で見る" },
        { id: "android", label: "Android", caption: "Google Play / 署名済み APK、オフライン編集・共有保存対応", cta: "Google Play で見る" },
        { id: "web", label: "Web", caption: "インストール不要でブラウザからすぐ試せる作業環境", cta: "ライブデモを開く", badge: "DEMO" },
        { id: "clipper", label: "クリッパー", caption: "Chrome / Edge / Firefox 対応、20 以上のサイトを構造化保存", cta: "拡張機能をインストール" },
      ],
      demoCta: "ライブデモを試す",
      deployCta: "AI で簡単デプロイ",
      migrationCta: "他サービスからの移行",
      migrationSub: "Evernote・Obsidian・Notion・SiYuan・flomo・Joplin・Markdown を一括インポート",
      trustItems: [
        { title: "100% オープンソース", sub: "AGPL-3.0 · 透明な設計" },
        { title: "端末数の制限なし", sub: "各 OS アプリ · SQLite オフライン" },
        { title: "維持費ゼロから", sub: "Cloudflare 無料枠 / Docker" },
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
          "フォルダツリー・ノート一覧・エディタの 3 ペイン構成。1 万件を超えるノートでも軽快に動き、デスクトップでは複数ウィンドウ編集に対応。",
          "リッチテキスト WYSIWYG と Markdown ソースを瞬時に切替。テンプレート、見出し折りたたみ、変更履歴を標準搭載。",
          "無制限の階層ノートブック、タグ、全文検索、ノート単位のタイポグラフィ設定に対応。",
        ],
        caption: "3 ペインワークスペース · WYSIWYG / Markdown 切替",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "AI ネイティブな双方向連携",
        bullets: [
          "ノートブック単位のホワイトリスト権限付き Remote MCP、さらに Notion・Feishu Docs・IMAP メール連携も標準装備。",
          "デスクトップ ACP で Codex、Claude Code、Antigravity などのローカルエージェントと直接連携。",
          "常駐 AI サイドバー（OpenAI / Claude / Gemini 等 BYOK）で要約・校正・翻訳・続きの執筆を即座に実行。",
        ],
        caption: "ローカル ACP エージェントと Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "多彩なビジュアルノートと発信",
        bullets: [
          "AI 多次元テーブル・公開フォーム、Excalidraw ホワイトボード、マインドマップ、Mermaid 図解、インフォグラフィックやポスターまで完結。",
          "書式と画像を保ったままリッチテキストコピーでき、ブログや Substack、SNS 記事へそのまま貼り付け可能。",
          "ノートブック丸ごとの静的ナレッジサイト公開や、長文画像ポスター・Markdown・HTML・PDF 出力に対応。",
        ],
        caption: "マインドマップ・ポスター・ワンクリック公開",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "全端末同期と完全なデータ主権",
        bullets: [
          "Web・macOS・Windows・Linux・iOS・Android・ブラウザ拡張まで公式提供し、9 言語 UI に対応。",
          "ローカル SQLite ミラーに加え、デスクトップ定期バックアップ、.edgeever.enc 暗号化、WebDAV 外部同期をサポート。",
          "プレーンテキスト Markdown と添付ファイルを含むロスレス ZIP 書き出し、主要ノートアプリからのワンクリック移行に対応。",
        ],
        caption: "主要ノートからの移行とロスレス ZIP アーカイブ",
      },
    ],
    more: {
      heading: "さらに充実した機能",
      subheading: "普段は静かに邪魔をせず、必要な瞬間に頼れる実用機能を備えています。",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "リッチテキストコピー。", body: "見出しや画像を崩さずブログやニュースレターのエディタへ直接貼り付け。" },
        { icon: "bx:bx-file", lead: "大容量添付とネイティブ編集書き戻し。", body: "最大 1 GiB の分割アップロード、PDF/Word プレビュー、デスクトップアプリ編集の自動保存に対応。" },
        { icon: "bx:bx-globe", lead: "サイト公開と共有リンク。", body: "ノートブックの静的公開や、パスワード・有効期限付きの単体共有リンクを発行。" },
        { icon: "bx:bx-shield-quarter", lead: "マルチアカウント & TOTP 2FA。", body: "アカウントごとの空間分離、インスタンス内閲覧共有、セッション管理を標準提供。" },
        { icon: "bx:bx-microphone", lead: "AI 音声・動画文字起こし。", body: "クライアント側で音声抽出・分割し、OpenAI 互換音声モデルで直接ノート化。" },
      ],
      cards: {
        diagrams: { title: "AI マインドマップ & 図解", desc: "プロンプトから対話型マインドマップや Mermaid フローチャート・構成図を自動生成。" },
        clipper: { title: "20+ プラットフォーム対応クリッパー", desc: "X・Reddit・GitHub・YouTube・Medium・Substack・Feishu などから綺麗にクリップ。" },
        tables: { title: "AI テーブル & 公開フォーム", desc: "構造化テーブル、複数ビュー、CSV/XLSX 取り込み、ログイン不要の収集フォームをワンクリック公開。" },
        whiteboard: { title: "ホワイトボード & ポスター", desc: "Excalidraw 無限キャンバスでの手書き図解に加え、編集可能なポスターや AI インフォグラフィックを搭載。" },
        plugins: { title: "プラグイン & コード不要テーマ", desc: "@edgeever/plugin-api で機能拡張し、JSON テーマで端末間の見た目を統一。" },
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
      heading: "完全無料・自由にセルフホスト",
      subheading: "機能制限も月額課金もなし。同じオープンソース基盤を好きな環境で動かせます。",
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
      links: { github: "GitHub", telegram: "Telegram", roadmap: "ロードマップ", demo: "ライブデモ" },
      techHeading: "モダンで効率的な技術スタックで構築",
    },
  },

  pl: {
    hero: {
      headlinePrefix: "Otwarte notatki w chmurze ",
      headlineAccent: "z AI",
      headlineSuffix: "",
      subtitle:
        "Błyskawiczna synchronizacja na wszystkich urządzeniach w klasycznym układzie trzech paneli, z notatkami wizualnymi oraz MCP i ACP. Za darmo na Cloudflare lub w Dockerze.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + lokalny SQLite, wiele okien i natywne ACP", cta: "Pobierz na macOS" },
        { id: "windows", label: "Windows", caption: "Klient Windows x64 z lokalnym SQLite i autoaktualizacją", cta: "Pobierz na Windows" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview z trybem offline i aktualizacjami", cta: "Pobierz na Linux" },
        { id: "ios", label: "iOS", caption: "Natywna aplikacja SwiftUI z udostępnianiem i edycją offline", cta: "Pobierz z App Store" },
        { id: "android", label: "Android", caption: "Google Play i podpisany APK z edycją offline", cta: "Pobierz z Google Play" },
        { id: "web", label: "Web", caption: "Pełna przestrzeń robocza w przeglądarce bez instalacji", cta: "Otwórz demo", badge: "DEMO" },
        { id: "clipper", label: "Clipper", caption: "Rozszerzenia Chrome, Edge i Firefox z parserami dla 20+ serwisów", cta: "Zainstaluj Web Clipper" },
      ],
      demoCta: "Wypróbuj demo",
      deployCta: "Wdróż z AI",
      migrationCta: "Migracja z innych aplikacji",
      migrationSub: "Import jednym kliknięciem z Evernote, Obsidian, Notion, SiYuan, flomo i Joplin",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Otwarta architektura" },
        { title: "Bez limitu urządzeń", sub: "Natywne aplikacje · Offline SQLite" },
        { title: "Zerowy koszt startu", sub: "Darmowy Cloudflare lub Docker" },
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
          "Drzewo notatników, lista notatek i szybki edytor nawet przy ponad 10 000 notatek oraz praca w wielu oknach na desktopie.",
          "Płynne przełączanie między WYSIWYG i Markdownem, szablony, zwijany konspekt i historia zmian.",
          "Nieskończone zagnieżdżanie folderów, tagi, wyszukiwanie pełnotekstowe i własna typografia.",
        ],
        caption: "Trzy panele · Edytor WYSIWYG i Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Natywna współpraca z AI",
        bullets: [
          "Wbudowane Remote MCP z uprawnieniami per notatnik oraz konektory Notion, Feishu Docs i IMAP.",
          "Desktopowy ACP łączy lokalnych agentów (Codex, Claude Code, Antigravity) bezpośrednio z bazą wiedzy.",
          "Panel boczny AI z własnym kluczem (OpenAI, Claude, Gemini) do podsumowań, korekty i tłumaczeń.",
        ],
        caption: "Lokalni agenci ACP i Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Notatki wizualne i publikacja",
        bullets: [
          "Tabele AI i formularze publiczne, tablice Excalidraw, mapy myśli, diagramy Mermaid, infografiki i plakaty.",
          "Kopiowanie jako sformatowany rich text z obrazami gotowe do wklejenia na blogi czy Substack.",
          "Publikacja całych notatników jako stron statycznych oraz eksport do PNG, Markdown, HTML i PDF.",
        ],
        caption: "Mapy myśli, plakaty i publikacja jednym kliknięciem",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Synchronizacja i pełna własność danych",
        bullets: [
          "Oficjalne aplikacje dla Web, macOS, Windows, Linux, iOS, Android i przeglądarek w 9 językach.",
          "Lokalny SQLite offline-first, harmonogram kopii zapasowych, szyfrowanie .edgeever.enc i WebDAV.",
          "Bezstratne archiwa ZIP (Markdown + załączniki) oraz migracja GUI z Evernote, Obsidian i Notion.",
        ],
        caption: "Natywna migracja i bezstratne kopie ZIP",
      },
    ],
    more: {
      heading: "I znacznie więcej",
      subheading: "Zaawansowane możliwości, które nie przeszkadzają podczas pisania, ale zawsze są pod ręką.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Kopiowanie rich text.", body: "Zachowuje formatowanie i obrazy przy wklejaniu do blogów i newsletterów." },
        { icon: "bx:bx-file", lead: "Duże załączniki z wznawianiem.", body: "Wysyłanie do 1 GiB, podgląd PDF/Word i automatyczny zapis po edycji w aplikacjach desktopowych." },
        { icon: "bx:bx-globe", lead: "Publikacja stron i linków.", body: "Publikuj notatniki jako statyczne witryny lub udostępniaj notatki z hasłem i datą wygaśnięcia." },
        { icon: "bx:bx-shield-quarter", lead: "Wiele kont i TOTP 2FA.", body: "Izolowane przestrzenie robocze, wewnętrzne udostępnianie tylko do odczytu i kontrola sesji." },
        { icon: "bx:bx-microphone", lead: "Transkrypcja audio i wideo AI.", body: "Lokalna ekstrakcja dźwięku podłączona bezpośrednio do modeli mowy zgodnych z OpenAI." },
      ],
      cards: {
        diagrams: { title: "Mapy myśli i diagramy AI", desc: "Generuj interaktywne mapy myśli i diagramy Mermaid z jednego polecenia." },
        clipper: { title: "Web Clipper dla 20+ serwisów", desc: "Dedykowane parsery dla X, Reddit, GitHub, YouTube, Medium, Substack, Feishu i innych." },
        tables: { title: "Tabele AI i formularze", desc: "Strukturalne tabele z widokami, filtrami, importem CSV/XLSX i formularzami bez logowania." },
        whiteboard: { title: "Tablice i plakaty", desc: "Wbudowana nieskończona tablica Excalidraw oraz edytowalne plakaty i infografiki AI." },
        plugins: { title: "Wtyczki i motywy bez kodu", desc: "Rozszerzaj aplikację przez @edgeever/plugin-api i synchronizuj deklaratywne motywy JSON." },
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
      heading: "Darmowe i samodzielne",
      subheading: "Bez subskrypcji i ukrytych ograniczeń. Ten sam kod open source tam, gdzie chcesz.",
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
      links: { github: "GitHub", telegram: "Telegram", roadmap: "Mapa drogowa", demo: "Demo na żywo" },
      techHeading: "Zbudowany na nowoczesnym, wydajnym stosie technologicznym",
    },
  },

  ru: {
    hero: {
      headlinePrefix: "Открытые облачные заметки ",
      headlineAccent: "с ИИ",
      headlineSuffix: "",
      subtitle:
        "Мгновенная синхронизация на всех устройствах в классическом трёхпанельном интерфейсе, визуальные заметки и нативные MCP / ACP. Бесплатно на Cloudflare или в Docker.",
      platforms: [
        { id: "macos", label: "macOS", caption: "Electron + Rust + локальный SQLite, многооконность и ACP", cta: "Скачать для macOS" },
        { id: "windows", label: "Windows", caption: "Клиент Windows x64 с локальным SQLite и автообновлением", cta: "Скачать для Windows" },
        { id: "linux", label: "Linux", caption: "Linux x64 AppImage Preview с офлайн-режимом и обновлениями", cta: "Скачать для Linux" },
        { id: "ios", label: "iOS", caption: "Нативное приложение SwiftUI с сохранением и офлайн-работой", cta: "Открыть в App Store" },
        { id: "android", label: "Android", caption: "Google Play и подписанный APK с офлайн-редактированием", cta: "Открыть в Google Play" },
        { id: "web", label: "Web", caption: "Полноценное рабочее пространство в браузере без установки", cta: "Открыть онлайн-демо", badge: "DEMO" },
        { id: "clipper", label: "Клиппер", caption: "Расширения Chrome, Edge и Firefox с парсерами 20+ сайтов", cta: "Установить Web Clipper" },
      ],
      demoCta: "Открыть онлайн-демо",
      deployCta: "Развернуть с ИИ",
      migrationCta: "Перенос из других сервисов",
      migrationSub: "Импорт в один клик из Evernote, Obsidian, Notion, SiYuan, flomo и Joplin",
      trustItems: [
        { title: "100% Open Source", sub: "AGPL-3.0 · Прозрачный код" },
        { title: "Без лимита устройств", sub: "Нативные клиенты · SQLite офлайн" },
        { title: "Бесплатный запуск", sub: "Cloudflare Free Tier или Docker" },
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
          "Дерево блокнотов, список и редактор остаются быстрыми даже при 10 000+ заметках, с многооконным режимом на десктопе.",
          "Мгновенное переключение между WYSIWYG и Markdown, шаблоны, сворачиваемое оглавление и история версий.",
          "Бесконечная вложенность папок, теги, полнотекстовый поиск и гибкая типографика.",
        ],
        caption: "Три панели · WYSIWYG и Markdown",
      },
      {
        id: "ai",
        tone: "purple",
        eyebrow: "MCP + ACP",
        title: "Нативная работа с ИИ-агентами",
        bullets: [
          "Встроенный Remote MCP с правами на уровне блокнотов и коннекторы для Notion, Feishu Docs и IMAP.",
          "Десктопный ACP подключает локальных агентов (Codex, Claude Code, Antigravity) прямо к вашей базе знаний.",
          "Боковая панель ИИ со своими ключами (OpenAI, Claude, Gemini) для резюме, редактуры и переводов.",
        ],
        caption: "Локальные агенты ACP и Remote MCP",
      },
      {
        id: "rich",
        tone: "sage",
        title: "Визуальные заметки и публикация",
        bullets: [
          "ИИ-таблицы и публичные формы, доски Excalidraw, интеллект-карты, диаграммы Mermaid, инфографика и постеры.",
          "Копирование с форматированием и изображениями для прямой вставки в блоги и Substack.",
          "Публикация целых блокнотов как статических сайтов и экспорт в PNG, Markdown, HTML и PDF.",
        ],
        caption: "Интеллект-карты, постеры и публикация",
      },
      {
        id: "sovereignty",
        tone: "amber",
        title: "Синхронизация и полный контроль",
        bullets: [
          "Официальные приложения для Web, macOS, Windows, Linux, iOS, Android и браузеров на 9 языках.",
          "Офлайн-зеркало SQLite, резервные копии по расписанию, шифрование .edgeever.enc и синхронизация WebDAV.",
          "ZIP-архивы без потерь (Markdown + вложения) и импорт из Evernote, Obsidian и Notion.",
        ],
        caption: "Перенос заметок и ZIP-бэкапы без потерь",
      },
    ],
    more: {
      heading: "И многое другое",
      subheading: "Продуманные инструменты, которые не отвлекают от текста, но всегда под рукой.",
      quickList: [
        { icon: "bx:bx-copy-alt", lead: "Копирование с оформлением.", body: "Сохраняет форматирование и картинки при вставке в блоги и рассылки." },
        { icon: "bx:bx-file", lead: "Большие вложения с докачкой.", body: "Загрузка до 1 GiB, предпросмотр PDF/Word и автосохранение после правки в локальных программах." },
        { icon: "bx:bx-globe", lead: "Публикация сайтов и ссылок.", body: "Публикуйте блокноты как статические сайты или делитесь заметками с паролем и сроком действия." },
        { icon: "bx:bx-shield-quarter", lead: "Мультиаккаунт и TOTP 2FA.", body: "Изолированные рабочие пространства, внутренний доступ только для чтения и управление сессиями." },
        { icon: "bx:bx-microphone", lead: "ИИ-расшифровка аудио и видео.", body: "Локальное извлечение аудио и прямая отправка в OpenAI-совместимые модели распознавания речи." },
      ],
      cards: {
        diagrams: { title: "ИИ-карты и диаграммы", desc: "Генерируйте интерактивные интеллект-карты и диаграммы Mermaid из текстового запроса." },
        clipper: { title: "Веб-клиппер для 20+ сайтов", desc: "Точные парсеры для X, Reddit, GitHub, YouTube, Medium, Substack, Feishu и других платформ." },
        tables: { title: "ИИ-таблицы и формы", desc: "Структурированные таблицы с представлениями, фильтрами, импортом CSV/XLSX и формами сбора." },
        whiteboard: { title: "Доски и постеры", desc: "Встроенный бесконечный холст Excalidraw, редактируемые постеры и ИИ-инфографика." },
        plugins: { title: "Плагины и темы без кода", desc: "Расширение через @edgeever/plugin-api и синхронизируемые JSON-темы оформления." },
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
      heading: "Бесплатно и на ваших серверах",
      subheading: "Без подписок и закрытых функций. Один и тот же открытый код в удобной вам инфраструктуре.",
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
      links: { github: "GitHub", telegram: "Telegram", roadmap: "Дорожная карта", demo: "Онлайн-демо" },
      techHeading: "Создан на основе современного и производительного технологического стека",
    },
  },
};
