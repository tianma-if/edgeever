<div align="center">
  <h1>
    <img src="assets/brand/edgeever-icon.svg" alt="EdgeEver Logo" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>AI 原生笔记应用与 Notion / Obsidian / 印象笔记替代方案。支持全平台瞬时同步、多形态富笔记（多维表格、白板、思维导图、图表、海报）、外部连接器、网页剪藏与原生 MCP。开箱即用，亦可自托管于 Cloudflare 或 Docker。</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="GitHub Release 附件下载量" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Docker Pulls" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="Featured｜HelloGitHub" /></a>
    <a href="#赞助与支持"><img src="https://img.shields.io/badge/Sponsor-支持项目-ea4aaa?logo=github-sponsors" alt="赞助与支持" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <b>简体中文</b> | <a href="docs/readme/README.zh-TW.md">繁體中文</a> | <a href="README.md">English</a> | <a href="docs/readme/README.es.md">Español</a> | <a href="docs/readme/README.de.md">Deutsch</a> | <a href="docs/readme/README.fr.md">Français</a> | <a href="docs/readme/README.ja.md">日本語</a> | <a href="docs/readme/README.pl-PL.md">Polski</a> | <a href="docs/readme/README.ru.md">Русский</a> | <a href="docs/readme/README.vi.md">Tiếng Việt</a> | <a href="docs/readme/README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 免费使用</a></strong> &nbsp;|&nbsp;
    <a href="#部署">🛠️ 开源自托管</a> &nbsp;|&nbsp;
    <a href="#全平台客户端与浏览器插件">📱 客户端与插件</a> &nbsp;|&nbsp;
    <a href="docs/note-migration-guide.md">📥 笔记迁入</a> &nbsp;|&nbsp;
    <a href="#wechat-group"><img src="assets/readme/community/wechat.svg" alt="WeChat" width="16" height="16" align="absmiddle" /> 微信群</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="assets/readme/edgeever-hero-v8.png" alt="EdgeEver 产品工作区预览 — 点击免费使用" width="800" />
    </a>
  </p>
</div>

EdgeEver 是一款现代化的开源笔记与个人知识库工作区。它保留经典高效的三栏工作区体验（目录树 · 笔记列表 · 编辑写作），同时具备完全开放的数据架构与原生 AI Agent 联动能力，让个人知识沉淀更轻量、更自由。

> [!TIP]
> **[开箱即用](https://app.edgeever.app/?ref=gh-readme-top)** —— 无需服务器与技术配置，登录后即享电脑、手机、网页跨端实时同步（Free 免费版支持 2 台设备同时在线，Pro / Ultra 不限设备）、自动更新与云端防误删备份。  
> 🎉 **元旦早鸟 75 折**（至 2027-01-15）：~~¥128~~ **¥96/年** 起（约 ¥8/月，单次年付**绝不自动扣费**，支持微信支付与 14 天全额退款）· [查看方案与定价](https://edgeever.org/pricing/?ref=gh-readme-top)
>
> **偏爱自己掌控基础设施？** 全栈开源，支持自托管于个人 Cloudflare 账号或私有 VPS / NAS（[查看部署指南](#部署)）。如果 EdgeEver 对你有帮助，欢迎点个 ⭐ **Star**！

## 为什么做 EdgeEver

很多**笔记与个人知识库**的用户，核心需求只是一个**可靠、开放、响应迅速**的个人知识库。然而，当下的主流方案都各有痛点：

* **印象笔记**：拥有最无感、最丝滑的多端云同步体验。然而随着它演进为全功能商业套件，广告与附加功能渐多，系统开销也随之走高；加之免费版配额收紧、高级 AI 订阅昂贵，且难以灵活接入现代自托管与私有 AI 工作流。
* **Obsidian**：Markdown 开放，核心闭源；官方同步按容量与库数量持续订阅收费，第三方同步（iCloud / WebDAV / Git 等）繁琐且易冲突，受限于纯本地文件目录的同步机制与移动端后台限制，难以像云原生笔记那样丝滑无感同步（且缺少完整 Web 端）；依赖本地遍历扫描，笔记上千或插件增多后冷启动与检索明显卡顿；附件混存易膨胀、拖慢移动同步且删后难清理；缺少云端开箱即用、可供跨端 AI Agent 随时直连读写的 Remote MCP；加之类似 IDE 的交互与插件折腾生态上手门槛较高，对于习惯传统云笔记“开箱即用、随时随地随手记”的用户来说明显偏重。
* **Notion**：集文档、多维数据库与团队协作为一体，但完全闭源且深度绑定官方云端，无法自托管；云端块级架构也带来了离线体验薄弱、长文档与大库加载偏慢的问题，加上昂贵的付费档位与 AI 附加订阅，对追求轻快、离线可用、数据自主的个人知识库用户而言过于厚重（相比重型团队实时协作 Wiki，EdgeEver 专注个人高效知识沉淀，原生提供轻量多维表格与富形态笔记）。
* **Joplin**：老牌开源三栏笔记，但界面观感与编辑交互仿佛还停留在十几年前，缺乏现代软件的精致与流畅感；官方高速同步（Joplin Cloud）需付费订阅，免费同步若走 WebDAV 或网盘，受限于逐文件轮询，笔记与附件增多后（尤其在移动端）同步缓慢，而自建 Joplin Server 又必须自备服务器维护，缺少零成本 Serverless 方案；此外它没有可在浏览器即开即用的完整 Web 工作区，也缺乏原生 AI Agent（MCP/ACP）与多模态知识形态。
* **Memos / Flomo 等轻量笔记**：虽然简单好用，但流式卡片布局与习惯了经典“三栏工作流”的用户有着天然的交互习惯差异。
* **思源笔记**：功能深厚且支持开源自托管，但 UI 交互更贴近 Obsidian 式的重度知识库而非传统商业云笔记的直觉三栏体验，全面的“块级（Block）”架构也使得日常随手记录与连续排版书写的心智负担偏重；且缺少零服务器成本的 Serverless 部署形态，多端同步主要依赖官方付费订阅，或需额外付费解锁 S3/WebDAV 同步特性并自备存储。
* **AFFiNE**：主打文档与无限白板融合，堪称开源界的“重型航空母舰”；但多数个人用户日常要的其实是一台随叫随到、零油费、极其顺手的“电摩”。它与上面提到的思源笔记存在类似的日常使用负担，且白板形态不利于纯 Markdown 迁移；同步上，官方免费云受容量、单文件大小与版本历史等配额限制，扩容需付费订阅，自建则需运维 PostgreSQL、Redis 等多服务栈。

**EdgeEver 恰好填补了这一空白**：整栈开源，提供真正**零感知、低延迟的多端瞬时云同步**，且全部服务均可免费自托管；同时保留经典三栏布局与流畅排版，万条笔记常驻依然轻盈丝滑，原生支持接入 AI Agent，部署维护零门槛、零费用。

## 全平台客户端与浏览器插件

### 客户端下载

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="assets/readme/platforms/macos.svg" alt="下载 macOS 客户端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="assets/readme/platforms/windows.svg" alt="下载 Windows 客户端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="assets/readme/platforms/tux.svg" alt="下载 Linux x86_64 AppImage 预览版" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile"><img src="assets/readme/platforms/google-play.svg" alt="从 Google Play 下载 Android 客户端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/us/app/edgeever/id6792625631"><img src="assets/readme/platforms/app-store.svg" alt="从 App Store 下载 iOS 客户端" width="40" height="40" /></a>
</p>

> iOS 客户端需要使用非中国大陆区 Apple ID 下载。

### 浏览器网页裁剪插件

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="为 Google Chrome 安装 EdgeEver 网页裁剪插件" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="为 Microsoft Edge 安装 EdgeEver 网页裁剪插件" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/zh-CN/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="为 Firefox 安装 EdgeEver 网页裁剪插件" width="36" height="36" /></a>
</p>

- 支持提取网页正文为纯净 Markdown，或划选文字与图片、框选网页区域精准保存，直传自托管实例；保存后可在弹窗中直接调整目标笔记本与标签。
- 深度适配 20+ 主流平台的结构化剪藏：覆盖社交（X、小红书、Instagram、微信公众号、即刻、豆瓣、Threads、Bluesky）、社区与论坛（知乎、Reddit、GitHub、LINUX DO、小众软件论坛、美卡论坛、暴雪论坛、Figma 论坛、Shopify 社区、V2EX、Hacker News、Medium、Substack、掘金、少数派）、云文档（飞书 / Lark）、音视频与播客（Bilibili、YouTube、小宇宙）等。

<a id="features"></a>
## 核心功能与场景矩阵

一站式连接「灵感捕获 · 深度创作 · 知识沉淀」的全能工作区（👉 **[查看 20 个实机案例演示与最佳实践](docs/best-practices.zh-CN.md)**）：

<p align="center">
  <img src="assets/readme/edgeever-table-hero.png" alt="EdgeEver 多维表格核心能力全景预览" width="800" />
  <br />
  <sub><em>上图即由 EdgeEver 原生多维表格构建：支持 6 种视图（表格 / 画廊 / 看板 / 列表 / 日历 / 图表）、公式与自动化、行笔记及免登录公开表单，同样适用于项目管理、内容选题库、台账与个人知识库。</em></sub>
</p>

| 模块 | 核心功能与特性 |
| :--- | :--- |
| **写作、整理与检索** | • **沉浸式双模编辑器**：可调三栏工作区、专注模式页宽/缩放与桌面端多窗口独立开篇；富文本与 Markdown 瞬时切换，内置模板库、数学/化学公式、可折叠代码块、单元格合并与 Excel/WPS 表格直粘、正则查找替换、大纲折叠记忆及版本历史回溯<br>• **富媒体嵌块与自定义排版**：正文内支持嵌入 Excalidraw 白板块、外部书签卡片、带章节锚点与有效性校验的笔记引用卡片，以及 Bilibili / YouTube / 直链视频播放；支持按笔记本或单篇定制封面、章节导航、正文配色、拍立得画框与字号行距<br>• **多层级目录与中文分词检索**：无限层级目录树、标签体系、默认启动笔记本、按账号从「全部笔记」隐藏指定笔记本、拖拽排序、批量合并/移动与工作区 URL 同步，配合服务端及离线镜像中文分词检索、宽松匹配与历史过滤<br>• **大附件管理与本机编辑回存**：笔记内预览 PDF / Word、移动端原生视频直放与 QuickLook / 外部应用打开、附件批量清理、桌面端本机编辑自动回存；全端图片智能压缩（保护长截图清晰度）与 5 MiB 分片断点续传（最大 1 GiB） |
| **多形态富笔记与可视化** | • **AI 多维表格、公式自动化与公开表单**：一句话生成结构化业务表，内置表格、看板、日历、画廊、列表、图表 6 种视图；支持公式字段、自动化规则、单行属性变更历史、行笔记（每行独立展开长文）、分组、列统计汇总、多选批量操作、记录详情抽屉、单选色卡、CSV / XLSX 导入导出与移动端原生浏览，并可一键发布免登录收集表单<br>• **原生白板与正文内嵌画布（Excalidraw）**：既可创建独立无限画布白板笔记，也可在普通文档内直接插入白板块，自动保存并支持导出 PNG、SVG 与 `.excalidraw`<br>• **AI 思维导图与架构图表**：支持交互式思维导图（含节点插图、等比缩放与放大预览）及 Mermaid 流程图、时序图、架构图实时渲染与 AI 对话生成<br>• **AI 智能信息图与画布海报**：对话式一键生成时间线、对比矩阵、四象限图等结构化视觉图表；内置原生画布海报笔记，双击即改封面与社交视觉卡片 |
| **全渠道采集、连接与迁移** | • **浏览器剪藏与 20+ 平台适配**：支持网页正文提取、划选图文、区域框选及保存后改笔记本/标签，深度适配微信公众号、小红书、X、Instagram、知乎、Reddit、GitHub、LINUX DO、小众软件论坛、美卡论坛、暴雪论坛、Figma 论坛、Shopify 社区、飞书云文档、Bilibili、YouTube 等<br>• **开放外部连接器协议（`@edgeever/connectors`）**：提供开放的连接器契约、服务端加密凭证、双向同步规则、冲突保护、笔记来源徽标与桌面端定时执行底座，支持接入自定义连接器或后续官方连接器权益包<br>• **移动端分享、桌面截图与微信归档**：手机系统分享转存图片、公众号文章与图集；桌面端全局快捷键框选截图直存；合并转发微信聊天记录一键转为保留时间轴、引用与多媒体的结构化笔记<br>• **第三方笔记、Word 与表格一键迁入**：图形界面原生导入印象笔记、Obsidian、Notion、思源笔记、flomo、Joplin、Markdown 目录、Word（`.docx`）文档及 CSV / XLSX 工作表（转为多维表格），完整保留层级与附件 |
| **排版分发与知识共享** | • **独立知识库站点与实例内共享**：一键将整个笔记本发布为带目录树导航的独立静态站点（支持按时间排序章节与密码保护）；同一实例内支持向其他成员账号只读共享单篇笔记或整本笔记本<br>• **单篇笔记外链分享**：支持自定义短链、访问密码、有效期、阅读统计、宽屏阅读、折叠大纲、二维码下载与 Raw Markdown 直链<br>• **带排版复制**：保留当前排版样式与图片，可直接粘贴到微信公众号、知乎、X 文章、博客等编辑器<br>• **高颜值长图与多格式导出**：内置多款质感长图主题与 Monogram 头像，支持导出高清长图、代码卡片及标准 MD / HTML / PDF / XLSX |
| **AI 与 Agent 协同** | • **伴随式 AI 助手与 BYOK**：侧边栏选区/全文总结、润色、翻译与超长文自动分段续写；向导式接入 OpenAI、Anthropic、Gemini 等兼容服务，支持加密自定义请求头与输出预算控制<br>• **原生 Agent 协议（MCP & ACP）**：内置 Remote MCP（支持全局或按笔记本白名单精细化授权、Markdown 与多维表格视图/公式/自动化完整读写、附件预签名上传与读取下载、信息图/图表/海报及外部连接器管理）；桌面端内置 ACP 支持直连 Codex、Claude Code、Antigravity、OpenCode、OpenClaw、DeepSeek Harness、CodeBuddy、WorkBuddy、Hermes Agent、Grok Build、pi agent 协同创作，可在侧边栏切换模型与思考强度<br>• **内置录音与音视频转文字**：Web 与桌面端支持直接录音并开启自动转写；支持客户端提取音视频音轨切片转写，以及内联音频倍速播放 |
| **插件与深度定制** | • **官方插件市场与自动同步**：内置官方插件市场（支持搜索、排序与社区开源插件投稿），同时支持从 GitHub 或 Manifest 地址一键安装，已安装插件及启停状态随工作区在 Web 与桌面端自动同步（内置 `EdgeEver Tasks`、`EdgeEver AI Memory` 等官方插件）<br>• **全能力插件 API（`@edgeever/plugin-api`）**：开放笔记/模板/附件读写、跨笔记任务查询、编辑器交互与内嵌块（Embeds）、侧边栏导航/面板/通知/全局命令、内置 AI 调用（桌面端可路由至本地 ACP Agent）及桌面定时任务<br>• **无代码主题**：支持纯声明式 JSON 主题包定制界面与富文本代码块样式（桌面多窗口自动同步） |
| **多端同步与自托管底座** | • **全平台瞬时同步、离线优先与多语言**：覆盖 Web / macOS / Windows / Linux / iOS / Android 且无设备数限制，全端内置 9 种界面语言；移动端支持 `/` 斜杠菜单、文档大纲、手势抽屉、点哪编哪与原生多维表格浏览；断网流畅写作、联网增量同步，基于 SQLite 与无损 ZIP 导入导出<br>• **零成本 Serverless 与 Docker 自托管**：100% 运行于 Cloudflare 免费配额（约 15 万条短笔记与 5 万张图片），或使用同一套代码在私有 VPS / NAS 上通过 Docker 一键部署<br>• **存储扩展与第三方图床**：实例支持挂载 S3 兼容对象存储（OSS）；支持桌面端 PicGo / PicList 及网页与桌面端 CloudFlare ImgBed 图床直传<br>• **桌面端自动灾备与企业级安全**：本地定时备份（多快照、可选 `.edgeever.enc` 密码加密与 WebDAV 异地同步，形成本地 + 服务端 + 异地三保险）；单实例多账号空间隔离与成员只读共享、防暴力破解限流、TOTP 2FA 与会话管理 |

## 不只是笔记

除了个人笔记与知识库，EdgeEver 还可按需扩展为：

- **AI 自动化内容底座**：结合原生 MCP / ACP、外部连接器、定时插件与多形态富笔记，串联「素材沉淀 → 自动生成 → 人工审校 → 一键发布」的完整工作流。
- **自定义业务工作台**：通过插件的自定义侧边栏与工作台画布，混排仪表盘、多维表格与原生文档，按需搭建项目管理、轻量 CRM、运营看板等工作台（未安装插件时零干扰）。

<a id="部署"></a>
## 开始使用

EdgeEver 的核心功能在官方云与自托管版本中 **100% 一致**，且数据随时可无损双向迁移。

- **☁️ 直接用官方托管云（适合想零门槛上手的用户）**  
  不想注册 Cloudflare、绑卡开通 R2、折腾个人域名，也不想维护 VPS / NAS？官方云登录即用，免去一切前期配置与后续杂事，内置 10 GB（Pro）/ 50 GB（Ultra）附件空间、独立公开分享域与云端防误删恢复，付费用户到期**永不自动删数据**。  
  提供永久 Free 免费版；元旦早鸟 75 折（至 2027-01-15）**¥96/年** 起（单次年付**绝不自动续费**，14 天全额退款），同时也是支持开源项目长期维护最直接的方式。  
  👉 **[免费开始使用 →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [查看方案与定价](https://edgeever.org/pricing/?ref=gh-readme-deploy)

- **🛠️ 自己开源自托管（适合已有云账号或服务器的用户）**  
  如果你已经熟悉 Cloudflare + 个人域名，或者手头有现成的 VPS / NAS，按下方指南花几分钟完成首次部署即可，数据完全留在你自己的基础设施中。

Cloudflare 是推荐的零服务器部署方式；希望使用 VPS、NAS 或家庭服务器的用户也可以选择 Docker。

Cloudflare 在线部署可以选择以下两种方式之一：

### 方案一：交给 AI Agent 部署（推荐）

将下方提示词直接复制发送给 AI Agent（如 Codex、Claude Code、DeepSeek Harness、WorkBuddy、Antigravity 等）。执行过程中，如需访问 GitHub 或 Cloudflare，请确认权限范围并按提示完成授权。

```text
请全程通过 GitHub 和 Cloudflare 在线部署 EdgeEver：
1. Fork https://github.com/tianma-if/edgeever。
2. 在 Cloudflare 中创建 D1 `edgeever` 与 R2 `edgeever-resources`。
3. 在 Workers & Pages 中选择「Start with Hello World!」，创建并部署名为 `edgeever` 的占位 Worker。
   此时暂不连接 Git 仓库。
4. 在该 Worker 的 Settings → Variables and Secrets 中添加运行时 Secret
   `EDGE_EVER_AUTH_PASSWORD`，值为用户指定的登录密码（建议至少 32 个字符），并点击 Deploy。
   管理员用户名默认为 `admin`。
5. 确认 Secret 已部署后，在该 Worker 的 Settings → Builds → Connect 中连接 Fork 的
   `main` 分支。
6. 在该 Worker 的 Settings → Builds → API token 中选择或创建用于部署的
   Cloudflare API Token，并确保它具备目标账户的 D1 读取和编辑权限。
7. 在 Fork 的 GitHub 仓库中进入 Actions → Update deployed EdgeEver，按提示启用工作流，
   选择 `main` 分支并点击 Run workflow。在 Cloudflare 确认对应构建成功、部署完成后，验证 `/api/health` 和 `/api/openapi.json`，
   再用管理员用户名和密码验证登录。
   后续由该工作流自动同步正式版本，持续获得功能更新和问题修复。
```

> 详细约定与要求请查看：[AI Agent 在线部署约定](docs/agent-deploy-cloudflare.zh-CN.md)。

### 方案二：手动在线部署

<details>
<summary>📖 展开查看：网页端 7 步手动部署流程</summary>

请严格按以下顺序，在网页端完成 7 步配置：

1. **Fork 仓库**：在 GitHub 点击右上角 **Fork**，将项目 Fork 到您的个人账户下（也欢迎顺手点个 **Star**，方便后续找回官方仓库查看更新）。
2. **创建 Cloudflare 资源**：创建 D1 `edgeever` 与 R2 `edgeever-resources`。
3. **创建 Worker**：在 Cloudflare Workers & Pages 中打开 Create application，选择「Start with Hello World!」，创建并部署名为 `edgeever` 的占位 Worker。此时暂不连接 Git 仓库。
4. **设置管理员密码**：在该 Worker 的 Settings → Variables and Secrets 中，选择 Secret 类型，添加 `EDGE_EVER_AUTH_PASSWORD` 并点击 Deploy。值为您指定的登录密码，建议至少 32 个字符。完成后再连接 Fork。
5. **连接 Fork**：在已有 Worker 的 Settings → Builds → Connect 中选择 Fork 和生产分支 `main`。
6. **配置部署权限**：在该 Worker 的 Settings → Builds → API token 中选择或创建用于部署的 Cloudflare API Token，并确保它具备目标账户的 D1 读取和编辑权限。
7. **构建并验证**：在 Fork 的 GitHub 仓库中进入 Actions → Update deployed EdgeEver，按提示启用工作流， 选择 `main` 分支并点击 Run workflow。在 Cloudflare 确认对应构建成功、部署完成后，确认 `/api/health` 返回 `200`，并验证登录。后续由该工作流自动同步正式版本，持续获得功能更新和问题修复。

> 📖 包含具体参数与构建命令的详细步骤，请查看 [在线部署完整文档](docs/deploy-cloudflare-button.zh-CN.md)。

</details>

<details open>
<summary>📌 Cloudflare 部署须知（自定义域名、国内免代理加速与 R2 免费额度）</summary>

> **域名与访问**：实例部署完成后，可以直接使用 Cloudflare 默认分配的 `*.workers.dev` 域名访问，也可以在 Worker 的 **Settings → Domains & Routes** 中绑定自己的自定义域名（强烈建议绑定自定义域名以保障国内直连稳定性并提升访问速度）。中国大陆用户若希望进一步免代理加速访问，可参考社区实践整理的 [中国大陆免代理访问加速指南](docs/china-access-acceleration.zh-CN.md)。
>
> **Cloudflare R2 开通**：虽然 Cloudflare R2 存储提供了足够慷慨、在笔记场景中完全不会超量的[免费存储额度](https://developers.cloudflare.com/r2/pricing/#free-tier)，但需先开通 R2 subscription 并绑定付款方式。建议优先使用支持境外线上支付的 **Visa / Mastercard** 银行卡或 **PayPal**（完整列表见 [Cloudflare 官方付款方式文档](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods)）。

</details>

### 方案三：在 VPS 或 NAS 上使用 Docker

Docker 与 Cloudflare 共用同一套前端、API 路由、业务服务、鉴权、MCP 实现和 migration。容器使用 SQLite，并支持本地文件或 S3 兼容附件存储，提供 `amd64` 与 `arm64` 镜像。详见[使用 Docker 部署 EdgeEver](docs/deploy-docker.zh-CN.md)和[自托管与 Docker 架构](docs/self-hosting-architecture.zh-CN.md)。

使用 GitHub 托管的安装脚本和官方 GHCR 镜像：

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

该命令会自动拉取最新镜像、生成管理员密码，并使用 Docker Compose 启动 EdgeEver。手动部署与配置说明见 [Docker 部署文档](docs/deploy-docker.zh-CN.md)。

安装后默认每日自动更新。如需手动更新，请在部署服务器上运行 `~/edgeever/update.sh`。

> 💡 **网络提示**：官方镜像托管于 GitHub（GHCR）。若在部分网络环境下遇到拉取缓慢或超时，请在部署前自行配置可用的网络代理或可信的镜像加速服务。

---

## 进阶配置与管理

### 数据导入导出与备份

无论是日常数据备份、跨实例无缝迁移，还是从已有笔记平台迁入，EdgeEver 均提供完整可靠的数据流转方案：

- **EdgeEver 原生备份与还原**：在应用内进入 **个人中心** -> **导入与导出**，可随时导出或导入 EdgeEver ZIP 档案包。解压后的 `notes/` 目录保留清晰的纯文本 Markdown 文件与附件，可直接用于本地归档或独立阅读；内部结构化元数据则支持在不同 EdgeEver 实例间无损全量还原。导入时保留目标实例的既有数据，同 ID 内容自动覆盖更新。
- **桌面端定时自动备份与异地副本**：在桌面客户端的 **备份与导入** 设置中支持开启本地定时自动备份，可自定义备份目录、周期（每周 / 每月）与快照保留份数，内容有变更时自动生成标准 ZIP 或 `.edgeever.enc` 加密归档；同时支持配置 WebDAV 异地副本，每次本地备份完成后自动上传至 NAS 或兼容存储。
- **第三方笔记、Word 与表格平滑迁入**：无论是通过 Web/桌面端图形界面原生一键导入（支持印象笔记/Evernote、Obsidian、Notion、思源笔记/SiYuan、flomo、Joplin、通用 Markdown 文件与目录、Word（`.docx`）文档，以及 CSV / XLSX 工作表转为多维表格笔记），还是借助 AI Agent (MCP) 协同迁入 Memos 等知识库，EdgeEver 均提供无缝、可验证的迁移能力。详见 [第三方笔记平滑迁入 EdgeEver 完整指南](docs/note-migration-guide.md)。

### AI 与 MCP 协议互联

在 **个人中心** -> **API / MCP** 中创建 API Token（支持全局只读/完全访问，或按笔记本白名单精细化授权）并一键复制 Remote MCP 配置，即可让 Claude Code、Codex、OpenCode、DeepSeek Harness、Antigravity 等 AI Agent 在授权范围内安全管理你的知识库。系统支持文本笔记（默认以 Markdown 读写，支持附件预签名上传原子绑定与读取下载）、多维表格笔记（含视图、公式与自动化规则）、图表笔记（思维导图、流程图与架构图）、信息图笔记与原生海报笔记的完整增删改查；Agent 还可管理笔记本目录、标签、附件、历史版本、笔记模板、AI 指令，以及配置和触发 Notion、飞书文档等外部连接器同步。

客户端配置、Token 权限、问题排查和 Agent 工作规则示例，请参阅 [在 MCP 客户端与 AI Agent 中使用 EdgeEver](docs/mcp-guide.zh-CN.md)。

> 💡 **场景启发：**
> 让 AI 真正成为你的知识管家与创作外脑——不仅能将方案秒级生成为可交互的思维导图、流程图、架构图与多维表格，还能为 AI Agent 提供私有知识上下文。依托 EdgeEver 强大的富文本编辑与精美排版能力，AI 协同沉淀的不再是冰冷文本，而是结构工整、排版优雅、随时可一键分发的高品质知识资产。

### 多账号登录、内部共享与存储管理

部署完成后，单个实例支持多账号登录与成员间只读共享。

实例管理员可以在 **个人中心** -> **账号管理** 中创建、停用、永久删除成员账号或重置密码。每个成员默认拥有完全隔离的个人空间（包括笔记本、笔记、附件、回收站、导入导出和 MCP Token 等），同时可将单篇笔记或整本笔记本以只读方式共享给同实例的其他成员，在「与我共享」视图中统一浏览。系统同时提供直观的存储用量面板，可实时掌握实例整体与各账号的附件存储占用明细。

### 存储扩展与第三方图床

- **OSS 对象存储**：支持为实例接入兼容 S3 API 的对象存储，灵活扩展附件存储空间。
- **PicGo / PicList 图床**：桌面端支持对接本地或远程 PicGo / PicList 服务，将图片上传至第三方或自建图床。
- **CloudFlare ImgBed**：桌面端与网页端均支持直连自建 [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed) 上传图片。

### 插件与个性化主题

Web 与桌面端内置官方插件市场（支持搜索、排序与通过 GitHub PR 一键提交社区开源插件），同时支持从 GitHub 或 Manifest 地址一键安装功能插件与个性化主题，已安装扩展及启停状态随工作区在 Web 与桌面端自动同步（内置 `EdgeEver Tasks`、`EdgeEver AI Memory` 等官方插件）。开发者可使用 `@edgeever/plugin-api` 扩展侧边栏、编辑器、任务查询与 AI 能力（桌面端支持路由至本地 ACP Agent），或编写纯声明式 JSON 主题包，详见[插件开发文档](docs/plugin-development.zh-CN.md)与[官方插件市场上架政策](docs/plugin-marketplace-policy.zh-CN.md)。

---

## 开发者指南与贡献

### 快速开始

```sh
bun install
bun run dev
```

本地开发默认自动登录，首次账号为 `owner` / `edgeever-local-dev`；测试登录页可主动退出登录。

### 架构设计与技术栈

#### 技术栈选型

- Bun workspace monorepo，包含 Web、API、全端客户端、官网、连接器与插件 API 等共享包。
- 前端：Vite、React、React Router、TanStack Query，UI 基于 Tailwind CSS、shadcn/ui、Radix UI。
- 编辑器：TipTap / ProseMirror，支持 Markdown。
- Android App：`apps/mobile` 中的 Expo + React Native，采用 SQLite 本地存储与增量同步。
- iOS App：`apps/ios` 中的原生 SwiftUI（iOS 17+），内置 TipTap EditorBundle、GRDB 本地镜像/outbox，界面与 Android 壳层对齐。
- 原生桌面端：Electron + Rust sidecar，兼顾跨平台一致体验与高性能本地数据服务；基于 SQLite 支持离线编辑、联网后增量同步与本地备份。
- 网页裁剪：Manifest V3、Mozilla Readability、Turndown，支持 Chrome、Microsoft Edge 与 Firefox。
- 后端：一套基于 Hono/Zod 的业务应用，提供 REST API 与 Remote MCP；Cloudflare 使用 Workers/D1/R2，Docker 使用 Bun/SQLite/本地文件或 S3。
- 官网：Astro 静态站点，位于 `apps/site`，可独立构建并部署到 Cloudflare Pages。

#### 目录结构

<details>
<summary>📁 展开查看：Monorepo 项目目录结构</summary>

```text
apps/web          Vite + React 前端、离线草稿与同步队列
apps/extension    Chrome/Edge/Firefox Manifest V3 网页裁剪插件
apps/api          Cloudflare Worker + Hono API、MCP endpoint
apps/mobile       Expo + React Native Android App
apps/ios          原生 SwiftUI iOS App（TipTap EditorBundle、GRDB）
apps/desktop      Electron 桌面端壳层、preload bridge 与原生打包配置
apps/site         Astro 官方网站，可独立部署
packages/client   Web 与移动端共享的 API Client
packages/connectors
                   开放外部连接器契约、注册表与测试套件
packages/image-host
                   第三方图床上传适配（CloudFlare ImgBed 等）
packages/plugin-api
                   插件与主题开发 API 契约与 Manifest 辅助工具
packages/public-network
                   公网请求安全校验与网络策略模块
packages/shared   共享类型、Zod schema、多语言字典、图片压缩与 TipTap / Markdown 转换
packages/wrangler Cloudflare Wrangler CLI 工作区封装
crates/desktop-sidecar
                   Rust sidecar，负责本地 SQLite、离线数据、备份与资源服务
scripts           Wrangler 封装、密码 hash、CLI、MCP stdio bridge、Evernote ENEX 导入
migrations        D1/SQLite 共用、只增不改的数据库 migration
docs              架构、迁移与部署文档
.github/workflows Web、移动端、iOS、桌面端打包、部署与 Release 的 CI
wrangler.toml     Cloudflare Workers、Assets、D1、R2 配置
```

</details>

#### 数据存储模型

EdgeEver 在数据库中同时保存三种内容形态，以兼顾编辑性能、开放性与全库检索效率：

```text
content_json      TipTap/ProseMirror 文档，编辑器权威格式
content_markdown  API、Agent、导入导出与外部生态消费格式
content_text      全文搜索、摘要与快速索引使用
```

### 核心机制与设计决策

- **全端静默压缩与长图保真**：为避免在 Serverless（如 Cloudflare Worker）上执行图片转码消耗计算额度，图片压缩统一放在 Web、桌面端、Android 与 iOS 客户端上传前完成（由 `packages/shared` 共享策略：PNG/JPEG/WebP/AVIF 转 WebP；常规图片最长边限制 2560px，宽高比大于 2.5 的长截图/宽图改为限制短边 2048px 与 16 MP 总像素以保护文字清晰度；跳过小于 100 KiB 的小图，无缩放且体积节省不足 15% 或压缩后未变小时保留原图）。服务端 REST API 与 MCP 接口直接入库客户端传输的原始内容。
- **离线优先与同步时序**：Web 与桌面端会在用户停止编辑 30 秒后自动上传增量，并在前台页面可见时每 5 分钟拉取一次云端变更；窗口重聚焦或手动刷新时立即同步。开发者可在 [`apps/web/src/lib/workspace-refresh.ts`](apps/web/src/lib/workspace-refresh.ts) 中调整相关时序常量（`DEFERRED_MEMO_SYNC_DELAY_MS` 与 `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS`）。

### 参与代码贡献

我们非常欢迎社区贡献！贡献前请留意以下约定：

- 提交代码前请仔细阅读 [贡献代码须知](CONTRIBUTING.zh-CN.md)。
- **分支与部署隔离**：如果您的 GitHub Fork 同时用于在线部署 EdgeEver，请将 `main` 分支严格保留为只读部署分支；请从官方 `upstream/main` 创建新分支进行功能开发并提交 Pull Request，严禁在部署用的 `main` 分支上直接修改代码或执行 Sync fork。

---

## 社区与反馈

- **问题反馈与功能建议**：遇到 Bug、功能建议或部署疑问，请优先提交 [GitHub Issues](https://github.com/tianma-if/edgeever/issues)，方便社区沉淀并检索解决方案。

<hr>

<h3 id="wechat-group">微信交流群</h3>

欢迎加入 **天马 AI 交流群**，这里聚集了大量 Vibe Coding 与 AI 玩家，一起交流前沿 AI 生产力、个人知识管理与内容创作实践。

> 扫描下方二维码或添加微信 `m1245207870`（备注“EdgeEver 进群”），群主将手动邀请入群。

<p align="center">
  <img src="assets/wechat-group-qr.jpg" alt="微信联系人二维码" width="260" />
</p>

## 相关项目

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) —— 同作者开发的开源跨平台电子书阅读器，支持原生 MCP，可将书摘与阅读统计自动同步到 EdgeEver。

## 友情链接

- [LINUX DO](https://linux.do/) —— 技术交流与开源项目分享社区。

## 赞助与支持

**纯靠用爱发电，哪天项目突然停止维护怎么办？**

EdgeEver 的核心产品与自托管能力将**始终保持 AGPL-3.0 开源免费，绝不回收或阉割已有功能，并永久支持原生数据无损迁出**。与此同时，为了支撑全平台客户端（Web、macOS、Windows、Linux、iOS、Android）与生态的长期全职投入，我们推出了**可选的 [EdgeEver 官方托管云](https://edgeever.org/pricing/?ref=gh-readme-sponsor)**（未来还将提供多平台分发、高定主题/模板等可选增值套件）。

如果你希望项目走得更稳更远，**选择官方托管云就是对开源主仓最直接、最可持续的支持**：

- **[EdgeEver 官方托管云](https://app.edgeever.app/?ref=gh-readme-sponsor)** —— 开箱即用，省去一切部署与运维（单次年付，不自动续费）
- **[自愿赞助 EdgeEver](docs/sponsor.zh-CN.md)** —— 通过微信支付或支付宝一次性打赏支持
- **[赞助商与合作伙伴](docs/partners.zh-CN.md)** —— 基础设施、开发工具、服务或社区合作

## 致谢

- EdgeEver 的笔记产品设计也参考了 [Evernote（印象笔记）](https://evernote.com/)、[Notion](https://www.notion.com/) 等成熟笔记工具的公开产品体验。相关功能由 EdgeEver 独立设计与实现。
- 思维导图与可视化图表笔记的产品设计参考了 [XMind](https://xmind.com/) 和 [ProcessOn](https://www.processon.com/) 等图表工具的公开产品体验。相关功能由 EdgeEver 独立设计与实现。
- EdgeEver 的海报设计工作台借鉴了向阳乔木（joeseesun）的 [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design)，并基于其 MIT 开源许可改编了模板与字体排版引擎。
- EdgeEver 图片分享卡片的主题视觉与排版参考了 [流光卡片](https://fireflycard.shushiai.com/)，感谢其设计带来的启发。
- EdgeEver 的微信公众号一键排版与精选文章视觉样式参考了 [gzh-design-skill](https://github.com/isjiamu/gzh-design-skill)，感谢其在公众号排版与视觉设计上的启发。

## 商标与品牌使用

EdgeEver 名称、Logo 及其他品牌标识用于识别官方项目。Fork 或修改版可以说明其“基于 EdgeEver”，但不得暗示官方身份或误导用户。开源许可不授予商标权利；其他使用须事先取得项目维护者的书面许可。完整细则（含分发修改版客户端与第三方集成的品牌隔离要求）请参阅 [商标与品牌使用规范](TRADEMARK.zh-CN.md)。

## 免责声明

EdgeEver 是一款完全独立的开源笔记软件，由个人和社区自主开发维护。本项目与 Evernote®（印象笔记）及其关联公司不存在任何商业合作、授权、赞助或隶属关系。

EdgeEver 是自托管软件。除官方演示实例外，项目维护者不托管、控制或审核用户内容。实例中存储或展示的内容由用户或实例运营者负责，不代表项目维护者的立场。

第三方及社区插件与主题由各自作者独立开发和维护，与 EdgeEver 及项目维护者无隶属关系。目录收录不构成官方背书或担保，项目维护者不对其安全性、合法性及使用风险承担责任，安装或启用前请自行核实来源。

## 贡献者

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
