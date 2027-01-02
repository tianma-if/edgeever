<div align="center">
  <h1>
    <img src="../../assets/brand/edgeever-icon.svg" alt="EdgeEver Logo" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>AI 原生筆記應用與 Notion / Obsidian / Evernote 替代方案。支援全平台瞬時同步、多形態富筆記（多維表格、白板、心智圖、圖表、海報）、外部連接器、網頁擷取與原生 MCP。開箱即用，亦可自託管於 Cloudflare 或 Docker。</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="GitHub Release 附件下載量" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Docker Pulls" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="Featured｜HelloGitHub" /></a>
    <a href="#贊助與支持"><img src="https://img.shields.io/badge/Sponsor-支持專案-ea4aaa?logo=github-sponsors" alt="贊助與支持" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <a href="../../README.zh-CN.md">简体中文</a> | <b>繁體中文</b> | <a href="../../README.md">English</a> | <a href="README.es.md">Español</a> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a> | <a href="README.ja.md">日本語</a> | <a href="README.pl-PL.md">Polski</a> | <a href="README.ru.md">Русский</a> | <a href="README.vi.md">Tiếng Việt</a> | <a href="README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 免費使用</a></strong> &nbsp;|&nbsp;
    <a href="#部署">🛠️ 開源自託管</a> &nbsp;|&nbsp;
    <a href="#全平台用戶端與瀏覽器外掛">📱 用戶端與外掛</a> &nbsp;|&nbsp;
    <a href="../note-migration-guide.md">📥 筆記遷入</a> &nbsp;|&nbsp;
    <a href="#wechat-group"><img src="../../assets/readme/community/wechat.svg" alt="WeChat" width="16" height="16" align="absmiddle" /> 微信群</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="../../assets/readme/edgeever-hero-v8.png" alt="EdgeEver 產品工作區預覽 — 點擊免費使用" width="800" />
    </a>
  </p>
</div>

EdgeEver 是一款現代化的開源筆記與個人知識庫工作區。它延續經典高效的三欄工作區體驗（目錄樹 · 筆記列表 · 編輯寫作），同時具備完全開放的資料架構與原生 AI Agent 聯動能力，讓個人知識沉澱更輕量、更自由。

> [!TIP]
> **[開箱即用](https://app.edgeever.app/?ref=gh-readme-top)** —— 無需伺服器與技術設定，登入後即享電腦、手機、網頁跨裝置即時同步（Free 免費版支援 2 台裝置同時在線，Pro / Ultra 不限裝置）、自動更新與雲端防誤刪備份。  
> 🎉 **新年早鳥 75 折**（至 2027-01-15）：~~$48~~ **$36/年**（或 ~~¥128~~ **¥96/年**）起，單次年付**絕不自動扣費**，享 14 天全額退款 · [查看方案與定價](https://edgeever.org/pricing/?ref=gh-readme-top)
>
> **偏愛自己掌控基礎設施？** 全端開源，支援自託管於個人 Cloudflare 帳號或私有 VPS / NAS（[查看部署指南](#部署)）。如果 EdgeEver 對你有幫助，歡迎點個 ⭐ **Star**！

## 為什麼做 EdgeEver

很多**筆記與個人知識庫**的使用者，核心需求只是一個**可靠、開放、回應迅速**的個人知識庫。然而，當下的主流方案都各有痛點：

* **印象筆記 / Evernote**：擁有最無感、最絲滑的多端雲端同步體驗。然而隨著它演進為全功能商業套件，廣告與附加功能漸多，系統開銷也隨之走高；加之免費版配額收緊、高級 AI 訂閱昂貴，且難以靈活接入現代自託管與私有 AI 工作流。
* **Obsidian**：Markdown 開放，核心閉源；官方同步按容量與儲存庫數量持續訂閱收費，第三方同步（iCloud / WebDAV / Git 等）繁瑣且易衝突，受限於純本地檔案目錄的同步機制與行動端背景限制，難以像雲原生筆記那樣絲滑無感同步（且缺少完整 Web 端）；依賴本地遍歷掃描，筆記上千或外掛增多後冷啟動與檢索明顯卡頓；附件混存易膨脹、拖慢行動同步且刪後難清理；缺少雲端開箱即用、可供跨端 AI Agent 隨時直連讀寫的 Remote MCP；加之類似 IDE 的互動與外掛折騰生態上手門檻較高，對於習慣傳統雲端筆記「開箱即用、隨時隨地隨手記」的使用者來說明顯偏重。
* **Notion**：集文件、多維資料庫與團隊協作為一體，但完全閉源且深度綁定官方雲端，無法自行託管；雲端區塊級架構也帶來了離線體驗薄弱、長文件與大資料庫載入偏慢的問題，加上昂貴的付費方案與 AI 附加訂閱，對追求輕快、離線可用、資料自主的個人知識庫使用者而言過於厚重（相比重型團隊即時協作 Wiki，EdgeEver 專注於個人高效知識沉澱，原生提供輕量多維表格與富形態筆記）。
* **Joplin**：老牌開源三欄筆記，但介面觀感與編輯互動彷彿還停留在十幾年前，缺乏現代軟體的精緻與流暢感；官方高速同步（Joplin Cloud）需付費訂閱，免費同步若走 WebDAV 或雲端硬碟，受限於逐檔輪詢，筆記與附件增多後（尤其在行動端）同步緩慢，而自建 Joplin Server 又必須自備伺服器維護，缺少零成本 Serverless 方案；此外它沒有可在瀏覽器即開即用的完整 Web 工作區，也缺乏原生 AI Agent（MCP/ACP）與多模態知識型態。
* **Memos / Flomo 等輕量筆記**：雖然簡單好用，但時間軸卡片版面與習慣了經典「三欄工作流程」的使用者有著天然的互動習慣差異。
* **思源筆記**：功能深厚且支援開源自託管，但 UI 互動更貼近 Obsidian 式的重度知識庫而非傳統商業雲端筆記的直覺三欄體驗，全盤的「區塊級（Block）」架構也使得日常隨手記錄與連續排版書寫的心智負擔偏重；且缺少零伺服器成本的 Serverless 部署型態，多端同步主要依賴官方付費訂閱，或需額外付費解鎖 S3/WebDAV 同步特性並自備儲存。
* **AFFiNE**：主打文件與無限白板融合，堪稱開源界的「重型航空母艦」；但多數個人使用者日常要的其實是一台隨叫隨到、零油費、極其順手的「電動機車」。它與上面提到的思源筆記存在類似的日常使用負擔，且白板型態不利於純 Markdown 遷移；同步上，官方免費雲端受容量、單檔大小與版本歷史等配額限制，擴容需付費訂閱，自建則需維運 PostgreSQL、Redis 等多服務堆疊。

**EdgeEver 恰好填補了這一空白**：全端開源，提供真正**零感知、低延遲的多端瞬時雲端同步**，且全部服務均可免費自行託管；同時保留經典三欄版面與流暢排版，萬條筆記常駐依然輕盈絲滑，原生支援接入 AI Agent，部署維護零門檻、零費用。

## 全平台用戶端與瀏覽器外掛

### 用戶端下載

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/macos.svg" alt="下載 macOS 用戶端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="下載 Windows 用戶端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/tux.svg" alt="下載 Linux x86_64 AppImage 預覽版" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile&hl=zh-TW"><img src="../../assets/readme/platforms/google-play.svg" alt="從 Google Play 下載 Android 用戶端" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/tw/app/edgeever/id6792625631"><img src="../../assets/readme/platforms/app-store.svg" alt="從 App Store 下載 iOS 用戶端" width="40" height="40" /></a>
</p>

> iOS 用戶端需要使用非中國大陸區 Apple ID 下載。

### 瀏覽器網頁擷取外掛

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="為 Google Chrome 安裝 EdgeEver 網頁擷取外掛" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="為 Microsoft Edge 安裝 EdgeEver 網頁擷取外掛" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/zh-TW/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="為 Firefox 安裝 EdgeEver 網頁擷取外掛" width="36" height="36" /></a>
</p>

- 支援一鍵擷取網頁內文為純淨 Markdown，或選取文字與圖片、框選網頁區域精準儲存，直傳自託管執行個體；儲存後可在彈窗中直接調整目標筆記本與標籤。
- 深度適配 20+ 主流平台結構化擷取：涵蓋社群（X、小紅書、Instagram、微信公眾號、即刻、豆瓣、Threads、Bluesky）、社群與論壇（知乎、Reddit、GitHub、LINUX DO、小眾軟體論壇、美卡論壇、暴雪論壇、Figma 論壇、Shopify 社群、V2EX、Hacker News、Medium、Substack、掘金、少數派）、雲端文件（飛書 / Lark）及影音播客（Bilibili、YouTube、小宇宙）等。

<a id="features"></a>
## 核心功能與場景矩陣

一站式連結「靈感擷取 · 深度創作 · 知識沉澱」的全能工作區（👉 **[查看 20 個實機案例展示與最佳實踐](../best-practices.zh-CN.md)**）：

<p align="center">
  <img src="../../assets/readme/edgeever-table-hero.png" alt="EdgeEver 多維表格核心能力全景預覽" width="800" />
  <br />
  <sub><em>上圖即由 EdgeEver 原生多維表格建構：支援 6 種檢視（表格 / 畫廊 / 看板 / 清單 / 行事曆 / 圖表）、公式與自動化、列筆記及免登入公開表單，同樣適用於專案管理、內容選題庫、帳務清單與個人知識庫。</em></sub>
</p>

| 模組 | 核心功能與特性 |
| :--- | :--- |
| **寫作、整理與檢索** | • **沉浸式雙模編輯器**：可調三欄工作區、專注模式頁寬/縮放與桌面端多視窗獨立開啟筆記；富文字與 Markdown 瞬時切換，內建範本庫、數學/化學公式、可摺疊程式碼區塊、儲存格合併與 Excel/WPS 表格直貼、正則尋找取代、大綱摺疊記憶及版本歷程回溯<br>• **富媒體嵌塊與自訂排版**：內文支援嵌入 Excalidraw 白板區塊、外部書籤卡片、帶章節錨點與有效性校驗的筆記引用卡片，以及 Bilibili / YouTube / 直連影片播放；支援依筆記本或單篇自訂封面、章節導覽、內文配色、拍立得畫框與字級行距<br>• **多層級目錄與中文分詞檢索**：無限層級目錄樹、標籤體系、預設啟動筆記本、依帳號從「全部筆記」隱藏指定筆記本、拖放排序、批次合併/移動與工作區 URL 同步，搭配伺服端及離線鏡像中文分詞檢索、寬鬆匹配與歷史篩選<br>• **大附件管理與本機編輯回存**：筆記內預覽 PDF / Word、行動端原生影片直放與 QuickLook / 外部應用程式開啟、附件批次清理、桌面端本機編輯自動回存；全端圖片智慧壓縮（保護長截圖清晰度）與 5 MiB 分塊斷點續傳（最大 1 GiB） |
| **多形態富筆記與視覺化** | • **AI 多維表格、公式自動化與公開表單**：一句話產生結構化業務表，內建表格、看板、日曆、畫廊、列表、圖表 6 種視圖；支援公式欄位、自動化規則、單列屬性變更歷程、列筆記（每列獨立展開長文）、分組、欄位統計彙總、多選批次操作、記錄詳情抽屜、單選色卡、CSV / XLSX 匯入匯出與行動端原生瀏覽，並可一鍵發布免登入收集表單<br>• **原生白板與內文嵌入畫布（Excalidraw）**：既可建立獨立無限畫布白板筆記，也可在一般文件中直接插入白板區塊，自動儲存並支援匯出 PNG、SVG 與 `.excalidraw`<br>• **AI 心智圖與架構圖表**：支援互動式心智圖（含節點插圖、等比縮放與放大預覽）及 Mermaid 流程圖、循序圖、架構圖即時繪製與 AI 對話產生<br>• **AI 智慧資訊圖與畫布海報**：對話式一鍵產生時間線、對比矩陣、四象限圖等結構化視覺圖表；內建原生畫布海報筆記，按兩下即改封面與社群視覺卡片 |
| **全渠道採集、連接與遷移** | • **瀏覽器擷取與 20+ 平台適配**：支援網頁內文提取、選取圖文、區域框選及儲存後調整筆記本/標籤，深度適配微信公眾號、小紅書、X、Instagram、知乎、Reddit、GitHub、LINUX DO、小眾軟體論壇、美卡論壇、暴雪論壇、Figma 論壇、Shopify 社群、飛書雲端文件、Bilibili、YouTube 等<br>• **開放外部連接器協議（`@edgeever/connectors`）**：提供開放的連接器契約、服務端加密憑證、雙向同步規則、衝突保護、筆記來源徽章與桌面端定時執行底座，支援接入自訂連接器或後續官方連接器權益包<br>• **行動端分享、桌面截圖與微信歸檔**：手機系統分享轉存圖片、公眾號文章與圖集；桌面端全域快捷鍵框選螢幕截圖直存；合併轉發微信聊天記錄一鍵轉為保留時間軸、引用與多媒體的結構化筆記<br>• **第三方筆記、Word 與表格一鍵遷入**：圖形介面原生匯入 Evernote（印象筆記）、Obsidian、Notion、思源筆記、flomo、Joplin、Markdown 目錄、Word（`.docx`）文件及 CSV / XLSX 工作表（轉為多維表格），完整保留層級與附件 |
| **排版分發與知識共享** | • **獨立知識庫網站與實例內共享**：一鍵將整個筆記本公開發布為帶目錄樹導覽的獨立靜態網站（支援依時間排序章節與密碼保護）；同一實例內支援向其他成員帳號唯讀共享單篇筆記或整本筆記本<br>• **單篇筆記外鏈分享**：支援自訂短網址、存取密碼、有效期限、閱讀統計、寬螢幕閱讀、摺疊大綱、QR Code 下載與 Raw Markdown 直連<br>• **帶排版複製**：保留目前排版樣式與圖片，可直接貼上到微信公眾號、知乎、X 文章、部落格等編輯器<br>• **高質感長圖與多格式匯出**：內建多款質感長圖主題與 Monogram 頭像，支援匯出高畫質長圖、程式碼卡片及標準 MD / HTML / PDF / XLSX |
| **AI 與 Agent 協同** | • **伴隨式 AI 助手與 BYOK**：側邊欄選取範圍/全文摘要、潤色、翻譯與超長文自動分段續寫；精靈式接入 OpenAI、Anthropic、Gemini 等相容服務，支援加密自訂請求標頭與輸出預算控制<br>• **原生 Agent 協定（MCP & ACP）**：內建 Remote MCP（支援全域或依筆記本白名單精細化授權、Markdown 與多維表格視圖/公式/自動化完整讀寫、附件預簽章上傳與讀取下載、資訊圖/圖表/海報及外部連接器管理）；桌面端內建 ACP 支援直連 Codex、Claude Code、Antigravity、OpenCode、OpenClaw、DeepSeek Harness、CodeBuddy、WorkBuddy、Hermes Agent、Grok Build、pi agent 協同創作，可在側邊欄切換模型與思考強度<br>• **內建錄音與影音轉文字**：Web 與桌面端支援直接錄音並開啟自動轉寫；支援用戶端提取影音音軌切片轉寫，以及內嵌音訊倍速播放 |
| **外掛與深度自訂** | • **官方外掛市集與自動同步**：內建官方外掛市集（支援搜尋、排序與社群開源外掛投稿），同時支援從 GitHub 或 Manifest 網址一鍵安裝，已安裝外掛與啟停狀態隨工作區在 Web 與桌面端自動同步（內建 `EdgeEver Tasks`、`EdgeEver AI Memory` 等官方外掛）<br>• **全能力外掛 API（`@edgeever/plugin-api`）**：開放筆記/範本/附件讀寫、跨筆記任務查詢、編輯器互動與內嵌區塊（Embeds）、側邊欄導覽/面板/通知/全域指令、內建 AI 呼叫（桌面端可路由至本機 ACP Agent）及桌面定時任務<br>• **無程式碼主題**：支援純宣告式 JSON 主題包自訂介面與富文字程式碼區塊樣式（桌面多視窗自動同步） |
| **多端同步與自託管底座** | • **全平台瞬時同步、離線優先與多語言**：涵蓋 Web / macOS / Windows / Linux / iOS / Android 且無裝置數限制，全端內建 9 種介面語言；行動端支援 `/` 斜線選單、文件大綱、手勢抽屜、點哪編哪與原生多維表格瀏覽；斷網流暢寫作、連網增量同步，基於 SQLite 與無損 ZIP 匯入匯出<br>• **零成本 Serverless 與 Docker 自託管**：100% 執行於 Cloudflare 免費配額（約 15 萬條短筆記與 5 萬張圖片），或使用同一套程式碼在私有 VPS / NAS 上透過 Docker 一鍵部署<br>• **儲存擴充與第三方圖床**：實例支援掛載 S3 相容物件儲存（OSS）；支援桌面端 PicGo / PicList 及網頁與桌面端 CloudFlare ImgBed 圖床直傳<br>• **桌面端自動災備與企業級安全**：本機定時備份（多快照、可選 `.edgeever.enc` 密碼加密與 WebDAV 異地同步，形成本機 + 伺服端 + 異地三重保險）；單一實例多帳號空間隔離與成員唯讀共享、防暴力破解限流、TOTP 2FA 與工作階段管理 |

## 不只是筆記

除了個人筆記與知識庫，EdgeEver 還可依需求擴充為：

- **AI 自動化內容底座**：結合原生 MCP / ACP、外部連接器、定時外掛與多形態富筆記，串聯「素材沉澱 → 自動生成 → 人工審校 → 一鍵發布」的完整工作流。
- **自訂業務工作台**：透過外掛的自訂側邊欄與工作台畫布，混排儀表板、多維表格與原生文件，依需求搭建專案管理、輕量 CRM、營運看板等工作台（未安裝外掛時零干擾）。

<a id="部署"></a>
## 開始使用

EdgeEver 的核心功能在官方雲與自託管版本中 **100% 一致**，且資料隨時可無損雙向遷移。

- **☁️ 直接用官方託管雲（適合想零門檻上手的使用者）**  
  不想註冊 Cloudflare、綁卡開通 R2、折騰個人網域，也不想維護 VPS / NAS？官方雲登入即用，免去一切前期設定與後續雜事，內建 10 GB（Pro）/ 50 GB（Ultra）附件空間、獨立公開分享網域與雲端防誤刪恢復，付費使用者到期**永不自動刪資料**。  
  提供永久 Free 免費版；新年早鳥 75 折（至 2027-01-15）**$36/年**（或 **¥96/年**）起（單次年付**絕不自動續費**，14 天全額退款），同時也是支持開源專案長期維護最直接的方式。  
  👉 **[免費開始使用 →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [查看方案與定價](https://edgeever.org/pricing/?ref=gh-readme-deploy)

- **🛠️ 自己開源自託管（適合已有雲端帳號或伺服器的使用者）**  
  如果你已經熟悉 Cloudflare + 個人網域，或者手頭有現成的 VPS / NAS，按下方指南花幾分鐘完成首次部署即可，資料完全留在你自己的基礎設施中。

Cloudflare 是建議的零伺服器部署方式；希望使用 VPS、NAS 或家用伺服器的使用者也可以選擇 Docker。

Cloudflare 線上部署可以選擇以下兩種方式之一：

### 方案一：交給 AI Agent 部署（建議）

將下方提示詞直接複製傳送給 AI Agent（如 Codex、Claude Code、DeepSeek Harness、WorkBuddy、Antigravity 等）。執行過程中，如需存取 GitHub 或 Cloudflare，請確認權限範圍並依提示完成授權。

```text
請全程透過 GitHub 和 Cloudflare 線上部署 EdgeEver：
1. Fork https://github.com/tianma-if/edgeever。
2. 在 Cloudflare 中建立 D1 `edgeever` 與 R2 `edgeever-resources`。
3. 在 Workers & Pages 中選擇「Start with Hello World!」，建立並部署名為 `edgeever` 的預留 Worker。
   此時先不要連接 Git 儲存庫。
4. 在該 Worker 的 Settings → Variables and Secrets 中新增執行時 Secret
   `EDGE_EVER_AUTH_PASSWORD`，值為使用者指定的登入密碼（建議至少 32 個字元），並點選 Deploy。
   管理員使用者名稱預設為 `admin`。
5. 確認 Secret 已部署後，在該 Worker 的 Settings → Builds → Connect 中連接 Fork 的
   `main` 分支。
6. 在該 Worker 的 Settings → Builds → API token 中選擇或建立用於部署的
   Cloudflare API Token，並確認它具備目標帳戶的 D1 讀取及編輯權限。
7. 在 Fork 的 GitHub 儲存庫中進入 Actions → Update deployed EdgeEver，依提示啟用工作流程，
   選擇 `main` 分支並點選 Run workflow。在 Cloudflare 確認對應建置成功、部署完成後，驗證 `/api/health` 和 `/api/openapi.json`，
   再用管理員使用者名稱和密碼驗證登入。
   後續由該工作流程自動同步正式版本，持續獲得功能更新與問題修復。
```

> 詳細約定與要求請查看：[AI Agent 線上部署約定](../agent-deploy-cloudflare.zh-CN.md)。

### 方案二：手動線上部署

<details>
<summary>📖 展開查看：網頁端 7 步手動部署流程</summary>

請嚴格依照以下順序，在網頁端完成 7 步設定：

1. **Fork 儲存庫**：在 GitHub 點選右上角 **Fork**，將專案 Fork 到您的個人帳戶下（也歡迎順手點個 **Star**，方便日後找回官方儲存庫查看更新）。
2. **建立 Cloudflare 資源**：建立 D1 `edgeever` 與 R2 `edgeever-resources`。
3. **建立 Worker**：在 Cloudflare Workers & Pages 中開啟 Create application，選擇「Start with Hello World!」，建立並部署名為 `edgeever` 的預留 Worker。此時先不要連接 Git 儲存庫。
4. **設定管理員密碼**：在該 Worker 的 Settings → Variables and Secrets 中，選擇 Secret 類型，新增 `EDGE_EVER_AUTH_PASSWORD` 並點選 Deploy。值為您指定的登入密碼，建議至少 32 個字元。完成後再連接 Fork。
5. **連接 Fork**：在既有 Worker 的 Settings → Builds → Connect 中選擇 Fork 和正式環境分支 `main`。
6. **設定部署權限**：在該 Worker 的 Settings → Builds → API token 中選擇或建立用於部署的 Cloudflare API Token，並確認它具備目標帳戶的 D1 讀取及編輯權限。
7. **建置並驗證**：在 Fork 的 GitHub 儲存庫中進入 Actions → Update deployed EdgeEver，依提示啟用工作流程， 選擇 `main` 分支並點選 Run workflow。在 Cloudflare 確認對應建置成功、部署完成後，確認 `/api/health` 回傳 `200`，並驗證登入。後續由該工作流程自動同步正式版本，持續獲得功能更新與問題修復。

> 📖 包含具體參數與建置指令的詳細步驟，請查看 [線上部署完整文件](../deploy-cloudflare-button.zh-CN.md)。

</details>

<details>
<summary>📌 查看 Cloudflare 部署須知（自訂網域綁定與 R2 免費額度）</summary>

> **網域與存取**：實例部署完成後，可以直接使用 Cloudflare 預設分配的 `*.workers.dev` 網域存取，也可以在 Worker 設定中的 **Settings → Domains & Routes** 綁定自己的自訂網域。
>
> **Cloudflare R2 開通**：雖然 Cloudflare R2 儲存提供了足夠寬裕、在筆記場景中完全不會超量的[免費儲存額度](https://developers.cloudflare.com/r2/pricing/#free-tier)，但需先開通 R2 subscription 並綁定付款方式。建議優先使用支援海外線上支付的 **Visa / Mastercard** 卡片或 **PayPal**（完整清單請參閱 [Cloudflare 官方付款方式文件](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods)）。

</details>

### 方案三：在 VPS 或 NAS 上使用 Docker

Docker 與 Cloudflare 共用同一套前端、API 路由、業務服務、鑑權、MCP 實作和 migration。容器使用 SQLite，並支援本機檔案或 S3 相容附件儲存，提供 `amd64` 與 `arm64` 映像。詳見[使用 Docker 部署 EdgeEver](../deploy-docker.zh-CN.md)和[自行託管與 Docker 架構](../self-hosting-architecture.zh-CN.md)。

使用 GitHub 託管的安裝指令碼和官方 GHCR 映像：

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

此指令會自動拉取最新映像、產生管理員密碼，並使用 Docker Compose 啟動 EdgeEver。手動部署與設定說明見 [Docker 部署文件](../deploy-docker.zh-CN.md)。

安裝後預設每日自動更新。如需手動更新，請在部署伺服器上執行 `~/edgeever/update.sh`。

> 💡 **網路提示**：官方映像檔託管於 GitHub（GHCR）。若在部分網路環境下遇到拉取緩慢或逾時，請在部署前自行設定可用的網路代理或可信的映像檔加速服務。

---

## 進階設定與管理

### 資料匯入匯出與備份

無論是日常資料備份、跨實例無縫遷移，還是從既有筆記平台遷入，EdgeEver 均提供完整可靠的資料流轉方案：

- **EdgeEver 原生備份與還原**：在應用程式內進入 **個人中心** -> **匯入與匯出**，可隨時匯出或匯入 EdgeEver ZIP 封存檔。解壓縮後的 `notes/` 目錄保留清晰的純文字 Markdown 檔案與附件，可直接用於本機封存或獨立閱讀；內部結構化中繼資料則支援在不同 EdgeEver 實例間無損完整還原。匯入時保留目標實例的既有資料，同 ID 內容自動覆蓋更新。
- **桌面端定時自動備份與異地副本**：在桌面用戶端的 **備份與匯入** 設定中支援開啟本機定時自動備份，可自訂備份目錄、週期（每週 / 每月）與快照保留份數，內容有變更時自動產生標準 ZIP 或 `.edgeever.enc` 加密封存；同時支援設定 WebDAV 異地副本，每次本機備份完成後自動上傳至 NAS 或相容儲存空間。
- **第三方筆記、Word 與表格平滑遷入**：無論是透過 Web/桌面端圖形介面原生一鍵匯入（支援 Evernote/印象筆記、Obsidian、Notion、思源筆記/SiYuan、flomo、Joplin、通用 Markdown 檔案與目錄、Word（`.docx`）文件，以及 CSV / XLSX 工作表轉為多維表格筆記），還是借助 AI Agent (MCP) 協同遷入 Memos 等知識庫，EdgeEver 均提供無縫、可驗證的遷移能力。詳見 [第三方筆記平滑遷入 EdgeEver 完整指南](../note-migration-guide.md)。

### AI 與 MCP 協定互聯

在 **個人中心** -> **API / MCP** 中建立 API Token（支援全域唯讀/完全存取，或依筆記本白名單精細化授權）並一鍵複製 Remote MCP 設定，即可讓 Claude Code、Codex、OpenCode、DeepSeek Harness、Antigravity 等 AI Agent 在授權範圍內安全管理你的知識庫。系統支援文字筆記（預設以 Markdown 讀寫，支援附件預簽章上傳原子綁定與讀取下載）、多維表格筆記（含視圖、公式與自動化規則）、圖表筆記（心智圖、流程圖與架構圖）、資訊圖筆記與原生海報筆記的完整增刪改查；Agent 還可管理筆記本目錄、標籤、附件、歷史版本、筆記範本、AI 指令，以及設定和觸發 Notion、飛書文件等外部連接器同步。

用戶端設定、Token 權限、問題排查與 Agent 工作規則範例，請參閱 [在 MCP 用戶端與 AI Agent 中使用 EdgeEver](../mcp-guide.zh-CN.md)（簡體中文）。

> 💡 **情境啟發：**
> 讓 AI 真正成為你的知識管家與創作外腦——不僅能將方案秒級產生為可互動的心智圖、流程圖、架構圖與多維表格，還能為 AI Agent 提供私有脈絡。憑藉 EdgeEver 強大的富文字編輯與精美排版能力，AI 協同沉澱的不再是冰冷文字，而是結構工整、排版優雅、隨時可一鍵分發的高品質知識資產。

### 多帳號登入、內部共享與儲存管理

部署完成後，單一實例支援多帳號登入與成員間唯讀共享。

實例管理員可以在 **個人中心** -> **帳號管理** 中建立、停用、永久刪除成員帳號或重設密碼。每個成員預設擁有完全隔離的個人空間（包括筆記本、筆記、附件、回收筒、匯入匯出和 MCP Token 等），同時可將單篇筆記或整本筆記本以唯讀方式共享給同實例的其他成員，在「與我共享」視圖中統一瀏覽。系統同時提供直觀的儲存用量面板，可即時掌握實例整體與各帳號的附件儲存占用明細。

### 儲存擴充與第三方圖床

- **OSS 物件儲存**：支援為實例接入相容 S3 API 的物件儲存，靈活擴充附件儲存空間。
- **PicGo / PicList 圖床**：桌面端支援對接本機或遠端 PicGo / PicList 服務，將圖片上傳至第三方或自建圖床。
- **CloudFlare ImgBed**：桌面端與網頁端均支援直連自建 [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed) 上傳圖片。

### 外掛與個人化主題

Web 與桌面版內建官方外掛市集（支援搜尋、排序與透過 GitHub PR 一鍵提交社群開源外掛），同時支援從 GitHub 或 Manifest 網址一鍵安裝功能外掛與個人化主題，已安裝擴充與啟停狀態隨工作區在 Web 與桌面端自動同步（內建 `EdgeEver Tasks`、`EdgeEver AI Memory` 等官方外掛）。開發者可使用 `@edgeever/plugin-api` 擴充側邊欄、編輯器、任務查詢與 AI 能力（桌面端支援路由至本機 ACP Agent），或編寫純宣告式 JSON 主題包，詳情參閱[外掛開發文件](../plugin-development.zh-CN.md)與[官方外掛市集上架政策](../plugin-marketplace-policy.zh-CN.md)。

---

## 開發者指南與貢獻

### 快速開始

```sh
bun install
bun run dev
```

本機開發預設自動登入，首次帳號為 `owner` / `edgeever-local-dev`；測試登入頁可主動登出。

### 架構設計與技術棧

#### 技術棧選型

- Bun workspace monorepo，包含 Web、API、全端用戶端、官網、連接器與外掛 API 等共享套件。
- 前端：Vite、React、React Router、TanStack Query，UI 基於 Tailwind CSS、shadcn/ui、Radix UI。
- 编辑器：TipTap / ProseMirror，支援 Markdown。
- Android App：`apps/mobile` 中的 Expo + React Native，採用 SQLite 本機儲存與增量同步。
- iOS App：`apps/ios` 中的原生 SwiftUI（iOS 17+），內建 TipTap EditorBundle、GRDB 本機鏡像／outbox，介面與 Android 殼層對齊。
- 原生桌面版：Electron + Rust sidecar，兼顧跨平台一致體驗與高效能本機資料服務；基於 SQLite 支援離線編輯、連網後增量同步與本機備份。
- 網頁擷取：Manifest V3、Mozilla Readability、Turndown，支援 Chrome、Microsoft Edge 與 Firefox。
- 後端：一套基於 Hono/Zod 的業務應用，提供 REST API 與 Remote MCP；Cloudflare 使用 Workers/D1/R2，Docker 使用 Bun/SQLite/本機檔案或 S3。
- 官網：Astro 靜態網站，位於 `apps/site`，可獨立建置並部署到 Cloudflare Pages。

#### 目錄結構

<details>
<summary>📁 展開查看：Monorepo 專案目錄結構</summary>

```text
apps/web          Vite + React 前端、離線草稿與同步佇列
apps/extension    Chrome/Edge/Firefox Manifest V3 網頁擷取擴充功能
apps/api          Cloudflare Worker + Hono API、MCP endpoint
apps/mobile       Expo + React Native Android App
apps/ios          原生 SwiftUI iOS App（TipTap EditorBundle、GRDB）
apps/desktop      Electron 桌面版殼層、preload bridge 與原生打包設定
apps/site         Astro 官方網站，可獨立部署
packages/client   Web 與行動端共享的 API Client
packages/connectors
                   開放外部連接器契約、註冊表與測試套件
packages/image-host
                   第三方圖床上傳適配（CloudFlare ImgBed 等）
packages/plugin-api
                   外掛與主題開發 API 契約與 Manifest 輔助工具
packages/public-network
                   公網請求安全校驗與網路策略模組
packages/shared   共享型別、Zod schema、多語言字典、圖片壓縮與 TipTap / Markdown 內容轉換
packages/wrangler Cloudflare Wrangler CLI 工作區封裝
crates/desktop-sidecar
                   Rust sidecar，負責本機 SQLite、離線資料、備份與資源服務
scripts           Wrangler 封裝、密碼雜湊、CLI、MCP stdio bridge、Evernote ENEX 匯入
migrations        D1/SQLite 共用、只增不改的資料庫 migration
docs              架構、遷移與部署文件
.github/workflows Web、行動端、iOS、桌面版打包、部署與 Release 的 CI
wrangler.toml     Cloudflare Workers、Assets、D1、R2 設定
```

</details>

#### 資料儲存模型

EdgeEver 在資料庫中同時保存三種內容形態，以兼顧編輯效能、開放性與全庫檢索效率：

```text
content_json      TipTap/ProseMirror 文件，編輯器權威格式
content_markdown  API、Agent、匯入匯出與外部生態取用格式
content_text      全文搜尋、摘要與快速索引使用
```

### 核心機制與設計決策

- **全端靜默壓縮與長圖保真**：為避免在 Serverless（如 Cloudflare Worker）上執行圖片轉碼消耗運算額度，圖片壓縮統一放在 Web、桌面端、Android 與 iOS 用戶端上傳前完成（由 `packages/shared` 共享策略：PNG/JPEG/WebP/AVIF 轉 WebP；常規圖片最長邊限制 2560px，寬高比大於 2.5 的長截圖/寬圖改為限制短邊 2048px 與 16 MP 總像素以保護文字清晰度；略過小於 100 KiB 的小圖，無縮放且體積節省不足 15% 或壓縮後未變小時保留原圖）。伺服端 REST API 與 MCP 介面直接入庫用戶端傳輸的原始內容。
- **離線優先與同步時序**：Web 與桌面版會在使用者停止編輯 30 秒後自動上傳增量，並在前景頁面可見時每 5 分鐘拉取一次雲端變更；視窗重新聚焦或手動重新整理時立即同步。開發者可在 [`apps/web/src/lib/workspace-refresh.ts`](../../apps/web/src/lib/workspace-refresh.ts) 中調整相關時序常數（`DEFERRED_MEMO_SYNC_DELAY_MS` 與 `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS`）。

### 參與程式碼貢獻

我們非常歡迎社群貢獻！貢獻前請留意以下約定：

- 提交程式碼前請仔細閱讀 [貢獻程式碼須知](../../CONTRIBUTING.zh-CN.md)。
- **分支與部署隔離**：如果您的 GitHub Fork 同時用於線上部署 EdgeEver，請將 `main` 分支嚴格保留為唯讀部署分支；請從官方 `upstream/main` 建立新分支進行功能開發並提交 Pull Request，嚴禁在部署用的 `main` 分支上直接修改程式碼或執行 Sync fork。

---

## 社群與回饋

- **問題回饋與功能建議**：遇到 Bug、功能建議或部署疑問，請優先提交 [GitHub Issues](https://github.com/tianma-if/edgeever/issues)，方便社群沉澱並檢索解決方案。

<hr>

<h3 id="wechat-group">微信交流群</h3>

歡迎加入 **天馬 AI 交流群**，這裡聚集了大量 Vibe Coding 與 AI 玩家，一起交流前沿 AI 生產力、個人知識管理與內容創作實踐。

> 掃描下方 QR Code 或加入微信 `m1245207870`（備註「EdgeEver 進群」），群主將手動邀請入群。

<p align="center">
  <img src="../../assets/wechat-group-qr.jpg" alt="微信聯絡人 QR Code" width="260" />
</p>

## 相關專案

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) —— 同作者開發的開源跨平台電子書閱讀器，支援原生 MCP，可將書摘與閱讀統計自動同步到 EdgeEver。

## 友情連結

- [LINUX DO](https://linux.do/) —— 技術交流與開源專案分享社群。

## 贊助與支持

**純靠用愛發電，哪天專案突然停止維護怎麼辦？**

EdgeEver 的核心產品與自行託管能力將**始終保持 AGPL-3.0 開源免費，絕不回收或閹割已有功能，並永久支援原生資料無損遷出**。與此同時，為了支撐全平台用戶端（Web、macOS、Windows、Linux、iOS、Android）與生態的長期全職投入，我們推出了**可選的 [EdgeEver 官方託管雲](https://edgeever.org/pricing/?ref=gh-readme-sponsor)**（未來還將提供多平台分發、高質感主題/範本等可選增值套件）。

如果你希望專案走得更穩更遠，**選擇官方託管雲就是對開源主倉最直接、最可持續的支持**：

- **[EdgeEver 官方託管雲](https://app.edgeever.app/?ref=gh-readme-sponsor)** —— 開箱即用，省去一切部署與維運（單次年付，不自動續費）
- **[自願贊助 EdgeEver](../sponsor.zh-CN.md)** —— 透過微信支付或支付寶一次性打賞支持
- **[贊助商與合作夥伴](../partners.zh-CN.md)** —— 基礎設施、開發工具、服務或社群合作

## 致謝

- EdgeEver 的筆記產品設計也參考了 [Evernote（印象筆記）](https://evernote.com/)、[Notion](https://www.notion.com/) 等成熟筆記工具的公開產品體驗。相關功能由 EdgeEver 獨立設計與實作。
- 心智圖與視覺化圖表筆記的產品設計參考了 [XMind](https://xmind.com/) 和 [ProcessOn](https://www.processon.com/) 等圖表工具的公開產品體驗。相關功能由 EdgeEver 獨立設計與實作。
- EdgeEver 的海報設計工作台借鑑了向阳乔木（joeseesun）的 [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design)，並基於其 MIT 開源授權改編了範本與字型排版引擎。
- EdgeEver 圖片分享卡片的主題視覺與排版參考了 [流光卡片](https://fireflycard.shushiai.com/)，感謝其設計帶來的啟發。
- EdgeEver 的微信公眾號一鍵排版與精選文章視覺樣式參考了 [gzh-design-skill](https://github.com/isjiamu/gzh-design-skill)，感謝其在公眾號排版與視覺設計上的啟發。

## 商標與品牌使用

EdgeEver 名稱、Logo 及其他品牌識別用於識別官方專案。Fork 或修改版可以說明其「基於 EdgeEver」，但不得暗示官方身分或誤導使用者。開源授權不授予商標權利；其他使用須事先取得專案維護者的書面許可。完整細則（含分發修改版用戶端與第三方整合的品牌隔離要求）請參閱 [商標與品牌使用規範](../../TRADEMARK.zh-CN.md)。

## 免責聲明

EdgeEver 是一款完全獨立的開源筆記軟體，由個人和社群自主開發維護。本專案與 Evernote®（印象筆記）及其關聯公司不存在任何商業合作、授權、贊助或隸屬關係。

EdgeEver 是自行託管軟體。除官方展示實例外，專案維護者不託管、控制或審核使用者內容。實例中儲存或展示的內容由使用者或實例營運者負責，不代表專案維護者的立場。

第三方及社群外掛與主題由各自作者獨立開發和維護，與 EdgeEver 及專案維護者無隸屬關係。目錄收錄不構成官方背書或擔保，專案維護者不對其安全性、合法性及使用風險承擔責任，安裝或啟用前請自行核實來源。

## 貢獻者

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
