<div align="center">
  <h1>
    <img src="assets/brand/edgeever-icon.svg" alt="EdgeEver logo" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>AI-native note-taking app & Notion/Obsidian/Evernote alternative. Instant all-platform sync, rich notes (tables, whiteboards, mind maps, diagrams, posters), external connectors, web clipper & MCP. Ready out of the box, or self-hosted on Cloudflare or Docker.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="GitHub Release asset downloads" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Docker Pulls" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="Featured｜HelloGitHub" /></a>
    <a href="#sponsor--support"><img src="https://img.shields.io/badge/Sponsor-EdgeEver-ea4aaa?logo=github-sponsors" alt="Sponsor & Support" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <a href="README.zh-CN.md">简体中文</a> | <a href="docs/readme/README.zh-TW.md">繁體中文</a> | <b>English</b> | <a href="docs/readme/README.es.md">Español</a> | <a href="docs/readme/README.de.md">Deutsch</a> | <a href="docs/readme/README.fr.md">Français</a> | <a href="docs/readme/README.ja.md">日本語</a> | <a href="docs/readme/README.pl-PL.md">Polski</a> | <a href="docs/readme/README.ru.md">Русский</a> | <a href="docs/readme/README.vi.md">Tiếng Việt</a> | <a href="docs/readme/README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 Start Free</a></strong> &nbsp;|&nbsp;
    <a href="#deployment">🛠️ Self-Host</a> &nbsp;|&nbsp;
    <a href="#all-platform-clients--browser-extension">📱 Clients &amp; Extension</a> &nbsp;|&nbsp;
    <a href="docs/note-migration-guide.en-US.md">📥 Migrate Notes</a> &nbsp;|&nbsp;
    <a href="https://t.me/+GvKYnL37feUwOTNl"><img src="assets/readme/community/telegram.svg" alt="Telegram" width="16" height="16" align="absmiddle" /> Telegram</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="assets/readme/edgeever-hero-v8-en.png" alt="EdgeEver Workspace Preview — Start Free" width="800" />
    </a>
  </p>
</div>

EdgeEver is a modern, open-source notes and knowledge base workspace. It preserves the classic, high-efficiency three-pane productivity workflow (Tree View · Note List · Editor) while offering an open data architecture and seamless AI Agent integration for complete ownership and smart productivity.

> [!TIP]
> **[Ready out of the box](https://app.edgeever.app/?ref=gh-readme-top)** — sign in and get instant sync across desktop, mobile, and web (2 active devices on Free, unlimited on Pro / Ultra), automatic updates, and cloud recovery backups.  
> 🎉 **New Year Early-Bird 25% Off** (through Jan 15, 2027): ~~$48~~ **$36/yr** ($3/mo, one-time annual pass with **zero auto-renewal** & 14-day full refund) · [View Pricing](https://edgeever.org/en/pricing/?ref=gh-readme-top)
>
> **Prefer to self-host?** Fully open source — deploy on your own Cloudflare account or VPS / NAS via Docker ([Deployment Guide](#deployment)). If EdgeEver is useful to you, consider giving it a ⭐ **Star**!

## Why EdgeEver

Many users of **note-taking apps and personal knowledge bases** simply want a **reliable, open, and fast** personal knowledge base. However, existing mainstream solutions all present tradeoffs:

* **Evernote**: Offers the smoothest, most seamless multi-device cloud sync experience. Yet as it evolved into a full-featured commercial suite, ads and add-ons multiplied while system overhead climbed. Meanwhile, free-tier quotas tightened, premium AI subscriptions grew expensive, and it remains difficult to integrate into modern self-hosted and private AI workflows.
* **Obsidian**: Open Markdown files, closed-source core. Official Sync requires an ongoing subscription tiered by storage and vault count, while third-party sync (iCloud, WebDAV, Git, etc.) is tedious and conflict-prone; constrained by local-directory file sync and mobile background limits, it struggles to match the seamless, invisible sync of cloud-native note apps (and lacks a full web workspace). Relying on local file scanning causes noticeable cold-start and search lag once notes reach the thousands or plugins pile up; storing attachments alongside notes bloats vaults, slows mobile sync, and leaves orphaned files behind. It also lacks an out-of-the-box cloud Remote MCP that lets cross-device AI agents directly read and write notes anytime. Combined with an IDE-like UI and plugin-tinkering learning curve, it feels overly heavy for users used to out-of-the-box, capture-anywhere cloud note apps.
* **Notion**: Combines docs, databases, and team collaboration in one place, yet it is completely closed-source and tightly locked into its official cloud with no self-hosting option. Its cloud-dependent block architecture leads to weak offline support and sluggish loading on long pages or large databases, while paid tiers and AI add-ons grow costly—making it overly heavy for personal knowledge bases that prioritize speed, offline reliability, and data ownership (rather than heavy real-time team wikis, EdgeEver focuses on fast personal knowledge workflows with native multi-dimensional tables and rich notes).
* **Joplin**: A veteran open-source three-pane note app, yet its UI design and editing experience feel stuck more than a decade in the past, lacking modern polish and fluidity. Fast official sync (Joplin Cloud) requires a paid subscription; free sync via WebDAV or cloud drives relies on file-by-file polling that becomes sluggish on mobile as notes and attachments grow, while self-hosting Joplin Server requires maintaining your own server with no zero-cost serverless option. It also lacks a full browser-based web workspace and native AI Agent capabilities (MCP/ACP).
* **Memos & Stream Notes**: Clean and simple, but their social-timeline layouts differ fundamentally from the structured productivity of a classic three-pane workflow.
* **SiYuan**: Powerful with self-hosting support, but its UI and interaction feel closer to heavy Obsidian-style PKMs than the intuitive three-pane experience of traditional commercial cloud note apps, and its granular "block-level" architecture also imposes noticeable cognitive overhead for quick daily capture and continuous prose writing. Furthermore, it lacks a true zero-cost serverless deployment tier, and multi-device sync relies on paid official subscriptions or paying extra to unlock S3/WebDAV sync features with your own storage.
* **AFFiNE**: Blending docs with infinite whiteboards, AFFiNE is the heavyweight aircraft carrier of the open-source world—yet for daily personal notes, most people want a nimble, zero-fuel electric scooter that is always ready. Like SiYuan above, it carries noticeable overhead for everyday writing, and its spatial canvas format further limits pure Markdown portability; for sync, the free cloud tier enforces storage, file-size, and history quotas (requiring a paid plan to expand), while self-hosting requires maintaining a multi-service stack such as PostgreSQL and Redis.

**EdgeEver fills this gap**: The entire stack is open source, delivering truly **seamless, low-latency, instant multi-device cloud sync** with full self-hosting freedom. It keeps the three-pane layout you know, stays silky-smooth and lightweight even with 10,000+ notes, and ships native AI agents with zero-cost deployment.

## All-Platform Clients & Browser Extension

### Client Downloads

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="assets/readme/platforms/macos.svg" alt="Download EdgeEver for macOS" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="Download EdgeEver for Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="assets/readme/platforms/tux.svg" alt="Download the EdgeEver Linux x86_64 AppImage Preview" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile"><img src="assets/readme/platforms/google-play.svg" alt="Download EdgeEver for Android from Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/us/app/edgeever/id6792625631"><img src="assets/readme/platforms/app-store.svg" alt="Download EdgeEver for iOS from the App Store" width="40" height="40" /></a>
</p>

> The iOS app requires an Apple ID from outside mainland China.

### Browser Web Clipper Extension

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="Install EdgeEver Web Clipper for Google Chrome" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="Install EdgeEver Web Clipper for Microsoft Edge" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="Install EdgeEver Web Clipper for Firefox" width="36" height="36" /></a>
</p>

- Extract clean Markdown from web articles, clip selected text and images, or capture custom webpage regions directly to your self-hosted instance—and adjust the target notebook and tags right in the popup after saving.
- Deep structured clipping for 20+ platforms: social (X, Xiaohongshu, Instagram, WeChat, Jike, Douban, Threads, Bluesky), communities & forums (Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard Forums, Figma Forum, Shopify Community, V2EX, Hacker News, Medium, Substack, Juejin, SSPAI), cloud docs (Feishu / Lark), and media/podcasts (Bilibili, YouTube, Xiaoyuzhou).

<a id="features"></a>
## Feature Matrix & Capabilities

An all-in-one workspace connecting inspiration capture, deep creation, and knowledge compounding (👉 **[Explore 20 step-by-step showcases with screenshots](docs/best-practices.md)**):

<p align="center">
  <img src="assets/readme/edgeever-table-hero-en.png" alt="EdgeEver Multi-Dimensional Table Core Capabilities Preview" width="800" />
  <br />
  <sub><em>Built directly with EdgeEver's native multi-dimensional table: 6 views (Grid, Gallery, Board, List, Calendar, Chart), formulas &amp; automations, row notes, and login-free public forms — ready for project tracking, content pipelines, CRM/ledgers, and personal databases.</em></sub>
</p>

| Module | Core Capabilities & Features |
| :--- | :--- |
| **Writing, Organizing & Search** | • **Immersive Dual-Mode Editor**: Resizable 3-pane workspace, focus-mode page width presets & zoom, and multi-window note editing on desktop; instant toggle between rich-text WYSIWYG and Markdown, built-in template gallery, math & chemical formulas, collapsible code blocks, table cell merge/split & native Excel/WPS table paste, regex find & replace, persistent outline folding, and revision history<br>• **Rich Embedded Blocks & Custom Typography**: Embed Excalidraw whiteboard blocks, external bookmark cards, internal note reference cards with heading anchors & validity checks, and Bilibili / YouTube / direct video playback directly inside notes; customize covers, chapter navigation, prose palettes, Polaroid frames, and spacing per notebook or note<br>• **Infinite Hierarchy & Smart Search**: Unlimited-depth folder trees, tags, default startup notebook, per-account exclusion of notebooks from All Notes, drag-and-drop sorting, batch merging/moving, and workspace URL sync, paired with Chinese word segmentation, relaxed full-text search across server and offline mirrors, and historical filters<br>• **Large Attachment Management & Native Edit Writeback**: Inline PDF & Word preview, native in-app video playback on mobile with QuickLook / Open-With external apps, batch attachment cleanup, and automatic writeback when editing attachments in native desktop apps; smart client-side image compression (preserving long-screenshot clarity) and 5 MiB resumable multipart uploads up to 1 GiB |
| **Multi-Modal Rich Notes & Visuals** | • **AI Multi-Dimensional Tables, Formulas, Automations & Public Forms**: Prompt-to-database generation with **6 built-in views (Grid, Board, Calendar, Gallery, List, and Chart)**; supports formula fields, automation rules, per-row property history, row notes (independent long-form pages per record), grouping, column summaries, multi-select batch actions, record detail drawers, select color palettes, CSV / XLSX import & export, native mobile views, and one-click login-free collection forms<br>• **Native Whiteboards & Inline Canvas Blocks (Excalidraw)**: Create standalone infinite-canvas whiteboard notes or embed interactive whiteboard blocks inside regular documents, with auto-save and PNG, SVG, and `.excalidraw` export<br>• **AI Mind Maps & Architecture Diagrams**: Interactive mind maps (supporting node images with proportional scaling and lightbox zoom) and live Mermaid flowcharts, sequence diagrams, and architecture diagrams with conversational AI generation<br>• **AI Infographics & Canvas Posters**: Conversational one-click generation of timelines, comparison matrices, and quadrant charts, plus native canvas poster notes—double-click to edit covers and social visual cards |
| **Omni-Channel Capture, Connectors & Migration** | • **Browser Clipping & 20+ Platform Parsers**: Extract clean articles, clip text/image selections, capture custom webpage regions, and adjust notebooks/tags after saving; purpose-built parsers for WeChat, Xiaohongshu, X, Instagram, Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard Forums, Figma Forum, Shopify Community, Feishu Docs, Bilibili, YouTube, and more<br>• **Open External Connector Protocol (`@edgeever/connectors`)**: Open connector contract, encrypted credential storage, bidirectional sync rules, conflict guards, linked source badges, and desktop scheduled execution—ready for custom providers or official connector packs<br>• **Mobile Share, Desktop Capture & WeChat Archiving**: Save photos, WeChat articles, and WeChat picture posts via the mobile share sheet; capture screen regions directly into notes via a global desktop shortcut; archive merged WeChat chat transcripts in one click with timestamps, quotes, and media<br>• **One-Click Third-Party, Word & Spreadsheet Migration**: Native GUI import for Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Markdown folders, Word (`.docx`) documents, and CSV / XLSX worksheets (as multi-dimensional tables) with full hierarchies and attachments |
| **Styled Publishing & Knowledge Sharing** | • **Standalone Knowledge Base Sites & Internal Sharing**: Publish entire notebooks as standalone static websites with folder tree navigation, time-based chapter sorting, and optional password protection in one click; share individual notes or entire notebooks read-only with other accounts on the same instance<br>• **Single-Note Share Links**: Share individual notes with custom slugs, passwords, expiry dates, view counters, wide reading mode, collapsible outlines, QR code downloads, and raw Markdown links<br>• **Copy as Rich Text**: Preserves formatting and images for pasting directly into WeChat, Zhihu, X Articles, Substack, blogs, and other editors<br>• **Curated Long-Image & Multi-Format Export**: Built-in long-image poster themes and Monogram avatars; export to high-res images, code cards, MD, HTML, PDF, or XLSX |
| **AI & Agent Collaboration** | • **Companion AI Assistant & BYOK**: Sidebar AI for summaries, proofreading, translations, and multi-part long-form continuations; guided setup for OpenAI, Anthropic, Gemini, and custom endpoints with encrypted custom headers and output budget controls<br>• **Native Agent Protocols (MCP & ACP)**: Built-in Remote MCP (global or per-notebook whitelist permissions, Markdown and multi-dimensional table view/formula/automation read/write, pre-signed attachment upload & read/download, infographics/diagrams/posters, and external connector management); desktop ACP connects directly to Codex, Claude Code, Antigravity, OpenCode, OpenClaw, DeepSeek Harness, CodeBuddy, WorkBuddy, Hermes Agent, Grok Build, and pi agent, with sidebar model and thinking-level controls<br>• **Built-In Voice Recording & Media Transcription**: Record audio directly on web and desktop with an auto-transcription toggle; client-side audio/video track extraction and chunked transcription, plus inline audio playback speed controls |
| **Plugins & Deep Customization** | • **Official Plugin Marketplace & Auto-Sync**: Built-in official plugin marketplace (with search, sorting, and community open-source submissions) plus one-click install from GitHub or a Manifest URL, automatically syncing installed plugins and enabled state across web and desktop via your workspace (includes official plugins such as `EdgeEver Tasks` and `EdgeEver AI Memory`)<br>• **Full-Featured Plugin API (`@edgeever/plugin-api`)**: Programmatic access to notes, templates, attachments, cross-note task queries, editor actions & custom embeds, sidebar navigation/panels/notifications, global commands, built-in AI (routable to local ACP agents on desktop), and desktop scheduled tasks<br>• **Codeless Themes**: Declarative JSON theme packages customizing the UI and rich-text code blocks (synced across desktop windows) |
| **Multi-Device Sync & Self-Hosted Foundation** | • **Cross-Platform Instant Sync, Offline-First & 9 UI Languages**: Official apps for Web, macOS, Windows, Linux, iOS, and Android with no device limits and 9 built-in UI languages across all platforms; mobile apps feature `/` slash menus, document outlines, swipeable notebook drawers, tap-to-edit at cursor, and native table views; smooth offline writing with incremental sync, backed by SQLite and lossless ZIP import & export<br>• **Zero-Cost Serverless & Docker Self-Hosting**: Run 100% free on Cloudflare (~150k short notes & ~50k images), or deploy the exact same codebase on a private VPS / NAS with Docker in one click<br>• **Storage Extension & Image Hosting**: S3-compatible object storage (OSS) per instance; direct uploads via PicGo / PicList on desktop and CloudFlare ImgBed on web and desktop<br>• **Desktop Auto-Backup & Enterprise Security**: Scheduled local backups (multi-snapshot retention, optional `.edgeever.enc` encryption, and WebDAV off-site sync for triple local + server + off-site protection); multi-account workspace isolation with internal read-only sharing, brute-force rate limiting, TOTP 2FA, and session management |

## More Than Notes

Beyond personal notes and a knowledge base, EdgeEver also scales on demand into:

- **An AI-Automated Content Foundation**: Combine native MCP / ACP, external connectors, scheduled plugins, and multi-format notes to drive an end-to-end workflow from intake and generation to human review and one-click publishing.
- **A Custom Business Workbench**: Use plugin-powered custom sidebars and workspace canvases to mix dashboards, multi-dimensional tables, and native docs for project management, lightweight CRM, or operations—with zero clutter when no workbench plugin is installed.

<a id="deployment"></a>
## Getting Started

Official Cloud and Self-Hosted run the **exact same feature set**, with lossless export and migration in both directions.

- **☁️ Official Hosted Cloud (Best for zero-setup convenience)**  
  Don't want to set up Cloudflare, add a card to enable R2, manage a custom domain, or maintain a VPS / NAS? Sign in and start writing immediately—with 10 GB (Pro) / 50 GB (Ultra) storage, an isolated public sharing domain, and managed cloud recovery backups (**paid users' data is never auto-deleted after expiry**).  
  Includes a permanent Free tier; New Year Early-Bird 25% Off (through Jan 15, 2027) from **$36/yr** (**one-time annual pass, zero auto-renewal**, 14-day full refund)—and the most direct way to sustain long-term open-source development.  
  👉 **[Start Free →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [View Pricing](https://edgeever.org/en/pricing/?ref=gh-readme-deploy)

- **🛠️ Open-Source Self-Hosting (Best if you already run your own stack)**  
  Already comfortable with Cloudflare + a custom domain, or have a VPS / NAS ready? Follow the guide below to deploy in a few minutes, keeping all data on your own infrastructure.

Cloudflare is the recommended zero-server deployment. Docker is available for users who prefer a VPS, NAS, or home server.

For Cloudflare, choose either of the following online deployment options:

### Option A: Deploy with an AI Agent (Recommended)

Copy the prompt below directly into an AI Agent (such as Codex, Claude Code, DeepSeek Harness, WorkBuddy, Antigravity, etc.). During execution, if access to GitHub or Cloudflare is required, review the requested permissions and follow the prompts to authorize access.

```text
Deploy EdgeEver entirely through GitHub and Cloudflare:
1. Fork https://github.com/tianma-if/edgeever.
2. Create D1 `edgeever` and R2 `edgeever-resources` in Cloudflare.
3. In Workers & Pages, select "Start with Hello World!" to create and deploy a placeholder Worker
   named `edgeever`. Do not connect a Git repository yet.
4. Add the user's chosen password as the runtime Secret `EDGE_EVER_AUTH_PASSWORD`
   under Settings → Variables and Secrets, and deploy the Secret (preferably at least
   32 characters). The username defaults to `admin`.
5. Only after the Secret is deployed, open this Worker's Settings → Builds → Connect
   and connect the Fork's `main` branch.
6. In this Worker's Settings → Builds → API token, select or create the Cloudflare API token used for deployment, with D1 read/edit permission for the target account.
7. In the Fork's GitHub repository, open Actions → Update deployed EdgeEver, enable the workflow if prompted, and select Run workflow on `main`. After confirming in Cloudflare that the corresponding build succeeded and deployment completed, verify `/api/health` and `/api/openapi.json`, then log in with the administrator
   username and password.
   This workflow will automatically sync future stable releases and fixes.
```

> Detailed requirements: [AI Agent Cloudflare Deployment](docs/agent-deploy-cloudflare.md).

### Option B: Manual Online Deployment

<details>
<summary>📖 Click to expand: 7-Step Web Manual Deployment Guide</summary>

Complete the following 7 web steps strictly in order:

1. **Fork the Repository**: Click **Fork** at the top right of GitHub to fork EdgeEver into your personal account (feel free to **Star** it too so you can easily find the official repo for updates).
2. **Create Cloudflare Resources**: Create D1 `edgeever` and R2 `edgeever-resources`.
3. **Create the Worker**: In Cloudflare Workers & Pages, select Create application → Start with Hello World! to create and deploy a placeholder Worker named `edgeever`. Do not connect a Git repository yet.
4. **Set the Administrator Password**: Under the Worker’s Settings → Variables and Secrets, add `EDGE_EVER_AUTH_PASSWORD` as type Secret and click Deploy. Its value is your chosen login password, preferably at least 32 characters. Complete this before connecting the Fork.
5. **Connect the Fork**: In the existing Worker’s Settings → Builds → Connect, select the Fork and production branch `main`.
6. **Configure Deployment Permissions**: In this Worker's Settings → Builds → API token, select or create the Cloudflare API token used for deployment, with D1 read/edit permission for the target account.
7. **Build & Verify**: In the Fork's GitHub repository, open Actions → Update deployed EdgeEver, enable the workflow if prompted, and select Run workflow on `main`. After confirming in Cloudflare that the corresponding build succeeded and deployment completed, confirm `/api/health` returns `200` and verify login. This workflow will automatically sync future stable releases and fixes.

> 📖 For full step-by-step instructions and configuration details, see the [Online Deployment Guide](docs/deploy-cloudflare-button.md).

</details>

<details>
<summary>📌 View Cloudflare Deployment Notes (Custom Domain & Free R2 Allowance)</summary>

> **Custom Domain & Access**: After deployment, you can directly use the default `*.workers.dev` domain assigned by Cloudflare, or attach your own custom domain in the Worker settings under **Settings → Domains & Routes**.
>
> **Cloudflare R2 Activation**: Although Cloudflare R2 offers a generous [free storage allowance](https://developers.cloudflare.com/r2/pricing/#free-tier) that note-taking workloads remain completely within, you must first activate an R2 subscription and add a payment method. **Visa / Mastercard** (with international online payments enabled) or **PayPal** are recommended (see [Cloudflare's supported payment methods](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods)).

</details>

### Option C: Docker on a VPS or NAS

Docker runs the same frontend, API routes, services, authentication, MCP implementation, and migrations as Cloudflare. The container uses SQLite with local files or S3-compatible attachment storage and supports `amd64` and `arm64`. See [Deploy EdgeEver with Docker](docs/deploy-docker.md) and [Self-hosting and Docker architecture](docs/self-hosting-architecture.md).

Use the GitHub-hosted installer and the official GHCR image:

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

The command pulls the latest image, generates an administrator password, and starts EdgeEver with Docker Compose.

See the [Docker deployment guide](docs/deploy-docker.md) for manual deployment and configuration.

After installation, updates run automatically each day by default. To update manually, run `~/edgeever/update.sh` on the deployment server.

---

## Advanced Configuration & Management

### Data Backup, Export & Migration

Whether for routine data backups, seamless cross-instance migration, or switching from existing note platforms, EdgeEver provides reliable, complete data mobility:

- **EdgeEver Native Backup & Restore**: In the app, go to **Profile** -> **Import and export** to export or import an EdgeEver ZIP archive at any time. The extracted `notes/` directory keeps clean plaintext Markdown files and attachments for local archival or direct reading, while internal structured metadata enables lossless full restoration across different EdgeEver instances. Importing preserves existing unrelated data on the target instance and automatically overwrites records with matching IDs.
- **Desktop Scheduled Auto-Backup & Off-Site Copy**: Under **Backup & Import** in the desktop app, you can enable scheduled local backups (weekly or monthly) with a custom folder, snapshot retention count, and automatic creation of standard ZIP or encrypted `.edgeever.enc` archives whenever content changes, plus automatic WebDAV uploads to a NAS or compatible storage after each local backup.
- **Smooth Migration from Third-Party Apps, Word & Spreadsheets**: Whether importing via the native one-click GUI (supporting complete notes, hierarchies, and attachments from Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, generic Markdown files/folders, Word (`.docx`) documents, and CSV / XLSX worksheets converted into multi-dimensional table notes) or migrating from Memos and other platforms via AI Agent & MCP, EdgeEver provides seamless, verified data mobility. See the [Third-Party Notes Migration Guide](docs/note-migration-guide.en-US.md).

### AI & MCP Protocol Integration

Create an API token in **Profile** -> **API / MCP** (supporting full read-only/read-write workspace access or granular per-notebook whitelist permissions) and copy the Remote MCP configuration in one click to let AI Agents such as Claude Code, Codex, OpenCode, DeepSeek Harness, and Antigravity securely manage your knowledge base within granted permissions. EdgeEver supports full CRUD for text notes (Markdown-first read/write with pre-signed atomic attachment uploads plus resource reading and downloads), multi-dimensional table notes (including views, formulas, and automation rules), visual diagram notes (mind maps, flowcharts, and architecture diagrams), infographic notes, and native poster notes. Agents can also manage notebook hierarchies, tags, attachments, revision history, note templates, AI instructions, and external connectors such as Notion and Feishu Docs.

For client setup, token access levels, troubleshooting and suggested rules for agents, see [Using EdgeEver with MCP clients](docs/mcp-guide.md).

> 💡 **Inspiration:**
> Make AI your true knowledge orchestrator and creative co-pilot—instantly turn concepts into interactive mind maps, flowcharts, architecture diagrams, and structured tables, while supplying private context to your AI Agents. Paired with EdgeEver’s powerful rich-text editing and elegant typography, AI-assisted content becomes beautifully structured, polished, and publication-ready knowledge assets.

### Multi-Account Login, Internal Sharing & Storage Management

Once deployed, a single instance supports multi-account login and read-only sharing between members.

The instance administrator can create, disable, permanently delete, or reset member accounts in **Profile** -> **User accounts**. Each member gets a fully isolated personal workspace by default (notebooks, notes, attachments, Trash, import/export, and MCP tokens), and can share individual notes or entire notebooks read-only with other members on the same instance via the **Shared with me** view. An intuitive storage usage dashboard provides real-time visibility into attachment storage consumed across the whole instance as well as per account.

### Storage Extension & Third-Party Image Hosting

- **OSS Object Storage**: Connect S3-compatible object storage to your instance to flexibly expand attachment storage.
- **PicGo / PicList**: The desktop app supports uploading images through a local or remote PicGo / PicList service to third-party or self-hosted image hosts.
- **CloudFlare ImgBed**: Both the desktop and web apps support uploading images directly to a self-hosted [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed) instance.

### Plugins and Themes

Web and desktop apps feature a built-in official plugin marketplace (with search, sorting, and one-click GitHub PR submission for community open-source extensions) alongside one-click install from GitHub or a Manifest URL, automatically syncing installed plugins, themes, and enabled state across web and desktop via your workspace (including official plugins such as `EdgeEver Tasks` and `EdgeEver AI Memory`). Developers can extend sidebar, editor, task-query, and AI capabilities (routable to local ACP agents on desktop) using `@edgeever/plugin-api` or author declarative JSON theme packs; see the [plugin development guide](docs/plugin-development.md) and [marketplace submission policy](docs/plugin-marketplace-policy.md).

---

## Developer Guide & Contributing

### Quick Start

```sh
bun install
bun run dev
```

Local development signs in automatically; fresh databases use `owner` / `edgeever-local-dev`. Log out to test the login screen.

### Architecture & Tech Stack

#### Tech Stack

- Bun workspace monorepo with Web, API, cross-platform clients, official site, connectors, and plugin API packages.
- Frontend: Vite, React, React Router, TanStack Query, Tailwind CSS, shadcn/ui, and Radix UI.
- Editor: TipTap / ProseMirror with Markdown support.
- Android app: Expo + React Native in `apps/mobile`, with SQLite local storage and incremental sync.
- iOS app: Native SwiftUI in `apps/ios` (iOS 17+), with a packaged TipTap EditorBundle, GRDB local mirror/outbox, and Android-aligned shell chrome.
- Native desktop app: Electron + Rust sidecar combines a consistent cross-platform experience with high-performance local data services; SQLite enables offline editing, incremental sync when back online, and local backups.
- Web clipper: Manifest V3, Mozilla Readability, and Turndown for Chrome, Microsoft Edge, and Firefox.
- Backend: one Hono/Zod business application with REST API and Remote MCP; Cloudflare uses Workers/D1/R2, while Docker uses Bun/SQLite/local files or S3.
- Official site: Astro static site in `apps/site`, deployable to Cloudflare Pages.

#### Project Structure

<details>
<summary>📁 Expand to view: Monorepo Project Structure</summary>

```text
apps/web          Vite + React frontend, offline drafts, and sync queue
apps/extension    Chrome/Edge/Firefox Manifest V3 web clipper
apps/api          Cloudflare Worker + Hono API, MCP endpoint
apps/mobile       Expo + React Native Android app
apps/ios          Native SwiftUI iOS app (TipTap EditorBundle, GRDB)
apps/desktop      Electron desktop shell, preload bridge, and native packaging
apps/site         Astro official website, deployable independently
packages/client   Shared API client for web and mobile apps
packages/connectors
                   Open external connector contracts, registry, and testing suite
packages/image-host
                   Third-party image host upload adapters (CloudFlare ImgBed, etc.)
packages/plugin-api
                   Plugin and theme development API contracts and manifest helpers
packages/public-network
                   Public network request validation and security policy helpers
packages/shared   Shared types, Zod schemas, i18n catalogs, image compression, and TipTap / Markdown conversion
packages/wrangler Workspace Cloudflare Wrangler CLI wrapper
crates/desktop-sidecar
                   Rust sidecar for local SQLite, offline data, backups, and resources
scripts           Wrangler wrapper, password hash, CLI, MCP stdio bridge, Evernote ENEX import
migrations        Shared append-only D1/SQLite database migrations
docs              Architecture, migration, and deployment docs
.github/workflows CI for web, mobile, iOS, desktop packaging, deployment, and releases
wrangler.toml     Cloudflare Workers, Assets, D1, R2 configuration
```

</details>

#### Data Storage Model

EdgeEver persists note content simultaneously across three formats to balance editing performance, open portability, and full-text search speed:

```text
content_json      TipTap/ProseMirror document, the editor source of truth
content_markdown  API, Agent, export, and external ecosystem interoperability
content_text      Full-text search, summary generation, and indexing
```

### Core Mechanisms & Design Decisions

- **Cross-Platform Silent Compression & Long-Screenshot Clarity**: To avoid consuming compute quota on serverless runtimes like Cloudflare Workers, image compression runs uniformly on Web, desktop, Android, and iOS clients before upload via shared policies in `packages/shared` (converting PNG/JPEG/WebP/AVIF to WebP; regular images capped at 2560px on the longest edge, while long screenshots and wide diagrams with aspect ratio > 2.5 are capped at 2048px on the shortest edge and 16 MP total pixels to keep text sharp; images under 100 KiB are skipped, and originals are kept when unscaled savings are under 15% or output is not smaller). REST API and MCP endpoints store client-supplied binaries directly without server-side transcoding.
- **Offline-First & Sync Timing**: Web and desktop clients automatically upload memo edits after 30 seconds of typing inactivity, and poll for remote changes every 5 minutes while visible; window refocus and manual refresh remain immediate. Configurable via `DEFERRED_MEMO_SYNC_DELAY_MS` and `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS` in [`apps/web/src/lib/workspace-refresh.ts`](apps/web/src/lib/workspace-refresh.ts).

### Contributing Code

Community contributions are warmly welcome! Please keep the following guidelines in mind:

- Please review the [Contribution Guide](CONTRIBUTING.md) before submitting code.
- **Deployment Isolation**: If your GitHub Fork is also used to deploy EdgeEver, keep its `main` branch clean and deployment-only. Create a dedicated branch from official `upstream/main` for features/fixes and pull requests; do not develop on or run Sync fork directly on the deployment `main`.

---

## Community and Feedback

- **Issues & Suggestions**: For bugs, feature requests, and deployment questions, please submit to [GitHub Issues](https://github.com/tianma-if/edgeever/issues) to help the community build searchable solutions.

### Telegram Community

Welcome to the EdgeEver community, bringing together developers and creators exploring vibe coding and AI. Join us to discuss cutting-edge AI productivity and best practices for personal knowledge bases.

👉 [Join the EdgeEver Telegram group](https://t.me/+GvKYnL37feUwOTNl)

## Related Projects

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) — An open-source cross-platform e-book reader by the same author with native MCP support that automatically syncs book excerpts and reading stats to EdgeEver.

## Friendly Links

- [LINUX DO](https://linux.do/) — A community for sharing technology and open-source projects.

## Sponsor & Support

**What if a passion-only project burns out and stops being maintained?**

EdgeEver's core software and self-hosting capabilities will **always remain free and open source under AGPL-3.0**, with no existing features removed and lossless native data export guaranteed. To sustainably fund full-time development across all platforms (Web, macOS, Windows, Linux, iOS, Android), we offer **[EdgeEver Official Cloud](https://edgeever.org/en/pricing/?ref=gh-readme-sponsor)** for users who prefer not to self-host (alongside upcoming optional creator add-ons like multi-platform publishing and curated visual/site templates).

**Subscribing to Official Cloud is the most direct way to support long-term open-source maintenance:**

- **[EdgeEver Official Cloud](https://app.edgeever.app/?ref=gh-readme-sponsor)** — zero setup and maintenance, one-time annual pass with no auto-renewal
- **[Support EdgeEver](docs/sponsor.md)** — Voluntary one-time donation via WeChat Pay or Alipay
- **[Sponsors & Partners](docs/partners.md)** — Infrastructure, developer tools, services, or community collaboration

## Acknowledgements

- EdgeEver's note-taking product design was also informed by the publicly available product experiences of mature note-taking tools such as [Evernote](https://evernote.com/) and [Notion](https://www.notion.com/). The related features were independently designed and implemented by EdgeEver.
- The product design of mind-map and visual-diagram notes was informed by the publicly available product experiences of [XMind](https://xmind.com/) and [ProcessOn](https://www.processon.com/). These features were independently designed and implemented by EdgeEver.
- EdgeEver's poster design workspace draws inspiration from [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design) by 向阳乔木 (joeseesun), and adapts its templates and typography engine under the MIT license.
- The visual themes and typography of EdgeEver's image-sharing cards were inspired by [Firefly Card (流光卡片)](https://fireflycard.shushiai.com/). Thank you for the design inspiration.
- EdgeEver's one-click WeChat publishing and featured article typography draw inspiration from [gzh-design-skill](https://github.com/isjiamu/gzh-design-skill) by isjiamu. Thank you for the layout and design inspiration.

## Trademark and Brand Use

The EdgeEver name, logo, and other brand identifiers distinguish the official project. Forks and modified versions may state that they are based on EdgeEver, but must not imply official status or mislead users. The open-source license does not grant trademark rights; other uses require prior written permission from the project maintainers. For full guidelines—including branding requirements when distributing modified clients or third-party integrations—see [TRADEMARK.md](TRADEMARK.md).

## Disclaimer

EdgeEver is an independent open-source note-taking application developed and maintained by individuals and the community. It is not affiliated with, authorized, sponsored, or endorsed by Evernote Corporation or its affiliates.

EdgeEver is self-hosted software. Except for official demo instances, project maintainers do not host, control, or review user content. Content stored or displayed by an instance is the responsibility of its users or operators and does not represent the maintainers' views.

Third-party and community plugins and themes are independently developed and maintained by their respective authors and are not affiliated with EdgeEver or its maintainers. Catalog listing does not constitute official endorsement or warranty; maintainers assume no liability for their security, legality, or risks—please verify the source before installing or enabling.

## Contributors

<!-- readme-contributors:start -->
<p align="left">
  <a href="https://github.com/tianma-if"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/5895871?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@tianma-if" /></a>
  <a href="https://github.com/sivdead"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/27731043?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@sivdead" /></a>
  <a href="https://github.com/dkoryto"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/2572180?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@dkoryto" /></a>
  <a href="https://github.com/yulei666"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/7358439?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@yulei666" /></a>
  <a href="https://github.com/thorufur"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/55167?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@thorufur" /></a>
  <a href="https://github.com/bhwa233"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/19898669?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@bhwa233" /></a>
  <a href="https://github.com/wzdnzd"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/8565764?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@wzdnzd" /></a>
  <a href="https://github.com/AdoShan"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/44154107?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@AdoShan" /></a>
  <a href="https://github.com/iceyy-y"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/141817597?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@iceyy-y" /></a>
  <a href="https://github.com/arsaboo"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/18319734?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@arsaboo" /></a>
  <a href="https://github.com/he-can"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/59432526?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@he-can" /></a>
  <a href="https://github.com/springeye"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/1314740?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@springeye" /></a>
  <a href="https://github.com/JeffordCong"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/223650196?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@JeffordCong" /></a>
  <a href="https://github.com/jayhemnani9910"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/193022578?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@jayhemnani9910" /></a>
  <a href="https://github.com/Bivectorfoil"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/25241304?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Bivectorfoil" /></a>
  <a href="https://github.com/syunnrai123"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/103012239?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@syunnrai123" /></a>
  <a href="https://github.com/hexwander"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/316436983?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@hexwander" /></a>
  <a href="https://github.com/akang943578"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/17521632?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@akang943578" /></a>
  <a href="https://github.com/lacioris"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/115477797?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@lacioris" /></a>
  <a href="https://github.com/yu7777777777"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/191663242?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@yu7777777777" /></a>
  <a href="https://github.com/tankle0"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/63094764?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@tankle0" /></a>
  <a href="https://github.com/renduoduo0725"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/154854619?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@renduoduo0725" /></a>
  <a href="https://github.com/Claniel"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/63687337?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Claniel" /></a>
  <a href="https://github.com/alyyasser"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/16476111?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@alyyasser" /></a>
  <a href="https://github.com/MadlyFX"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/4896705?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@MadlyFX" /></a>
  <a href="https://github.com/imanty"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/87907832?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@imanty" /></a>
  <a href="https://github.com/claude"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/81847?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@claude" /></a>
  <a href="https://github.com/CottonChou"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/17818375?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@CottonChou" /></a>
  <a href="https://github.com/Sergmay911"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/304439776?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Sergmay911" /></a>
  <a href="https://github.com/geekqq"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/53326015?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@geekqq" /></a>
  <a href="https://github.com/X77seven"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/171017641?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@X77seven" /></a>
  <a href="https://github.com/firefly293"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/63930363?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@firefly293" /></a>
  <a href="https://github.com/imgdown"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/348032096?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@imgdown" /></a>
  <a href="https://github.com/joelmitz"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/249616623?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@joelmitz" /></a>
  <a href="https://github.com/xinyang920"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/43229479?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@xinyang920" /></a>
  <a href="https://github.com/mookim-eth"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/97934198?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@mookim-eth" /></a>
  <a href="https://github.com/nzhdotme"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/9588882?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@nzhdotme" /></a>
  <a href="https://github.com/qq2514568380"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/45842347?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@qq2514568380" /></a>
  <a href="https://github.com/solider245"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/16922341?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@solider245" /></a>
  <a href="https://github.com/TMGT"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/20476177?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@TMGT" /></a>
  <a href="https://github.com/Shunamxiao"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/92215296?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Shunamxiao" /></a>
  <a href="https://github.com/lovefawn"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/978876?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@lovefawn" /></a>
  <a href="https://github.com/Z-DDV"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/122068983?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Z-DDV" /></a>
  <a href="https://github.com/DavidPivert"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/61420909?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@DavidPivert" /></a>
  <a href="https://github.com/flipcyde101"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/169501444?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@flipcyde101" /></a>
  <a href="https://github.com/Duskva"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/279686658?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Duskva" /></a>
  <a href="https://github.com/0xfelixli"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/81979996?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@0xfelixli" /></a>
  <a href="https://github.com/xfurqan0"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/177330917?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@xfurqan0" /></a>
  <a href="https://github.com/pingshengyanyuren-a11y"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/246292871?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@pingshengyanyuren-a11y" /></a>
  <a href="https://github.com/Malekabokhatwa"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/109158568?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Malekabokhatwa" /></a>
  <a href="https://github.com/Jeffropz"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/105774032?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Jeffropz" /></a>
  <a href="https://github.com/jingcjie"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/24523017?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@jingcjie" /></a>
  <a href="https://github.com/KaustubhRai-89"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/141454284?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@KaustubhRai-89" /></a>
  <a href="https://github.com/kvlshah"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/41369518?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@kvlshah" /></a>
  <a href="https://github.com/moamen-ui"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/23304602?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@moamen-ui" /></a>
  <a href="https://github.com/anhnt256"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/19179293?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@anhnt256" /></a>
  <a href="https://github.com/Golden007-prog"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/140976895?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Golden007-prog" /></a>
  <a href="https://github.com/QifUI"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/327037400?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@QifUI" /></a>
  <a href="https://github.com/tankle0613-creator"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/248853858?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@tankle0613-creator" /></a>
  <a href="https://github.com/Crowszzz"><img src="https://images.weserv.nl/?url=https://avatars.githubusercontent.com/u/75199133?v=4&h=96&w=96&fit=cover&mask=circle&maxage=7d" width="48" height="48" alt="@Crowszzz" /></a>
</p>
<!-- readme-contributors:end -->
