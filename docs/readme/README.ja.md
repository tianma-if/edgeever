<div align="center">
  <h1>
    <img src="../../assets/brand/edgeever-icon.svg" alt="EdgeEver のロゴ" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>AI ネイティブノートアプリ＆ Notion / Obsidian / Evernote 代替ツール。全プラットフォーム瞬時同期、多彩なノート形式（テーブル、ホワイトボード、マインドマップ、図表、ポスター）、外部コネクタ、Web クリッパー、MCP に対応。すぐ使い始められるほか、Cloudflare や Docker でのセルフホストにも対応。</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="GitHub Releases の添付ファイルのダウンロード数" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Docker Pulls" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="Featured｜HelloGitHub" /></a>
    <a href="#スポンサーと支援"><img src="https://img.shields.io/badge/Sponsor-EdgeEver-ea4aaa?logo=github-sponsors" alt="スポンサーと支援" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="../../README.md">English</a> | <a href="README.es.md">Español</a> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a> | <b>日本語</b> | <a href="README.pl-PL.md">Polski</a> | <a href="README.ru.md">Русский</a> | <a href="README.vi.md">Tiếng Việt</a> | <a href="README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 無料で始める</a></strong> &nbsp;|&nbsp;
    <a href="#導入">🛠️ セルフホスト</a> &nbsp;|&nbsp;
    <a href="#全プラットフォームクライアントと拡張機能">📱 クライアントと拡張機能</a> &nbsp;|&nbsp;
    <a href="../note-migration-guide.md">📥 ノート移行</a> &nbsp;|&nbsp;
    <a href="https://t.me/+GvKYnL37feUwOTNl"><img src="../../assets/readme/community/telegram.svg" alt="Telegram" width="16" height="16" align="absmiddle" /> Telegram</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="../../assets/readme/edgeever-hero-v8-en.png" alt="EdgeEver ワークスペースプレビュー — 無料で始める" width="800" />
    </a>
  </p>
</div>

EdgeEver は、オープンソースのノートと知識ベースの作業領域です。クラシックで高効率な三ペインの作業体験（ツリー階層・ノート一覧・エディタ）を継承しつつ、データを自分で持ち、AI Agent と連携できます。

> [!TIP]
> **[すぐ使い始める](https://app.edgeever.app/?ref=gh-readme-top)** — ログインするだけで PC・スマホ・Web を即時同期（Free は同時 2 台、Pro / Ultra は台数無制限）。自動アップデートやクラウド復元バックアップも標準搭載です。  
> 🎉 **新年早割 25% OFF**（2027-01-15 まで）：~~$48~~ **$36/年**（月 $3・**自動更新なしの年額パス**・14日間全額返金保証）· [料金プランを見る](https://edgeever.org/en/pricing/?ref=gh-readme-top)
>
> **自分で構築したい方へ：** フルスタック OSS として、ご自身の Cloudflare アカウントや VPS / NAS（Docker）へセルフホストできます（[導入ガイドを見る](#導入)）。役に立ったらぜひ ⭐ **Star** をお願いします！

## なぜ EdgeEver か

多くの**ノートアプリや個人知識ベース**のユーザーが求めているのは、**信頼でき、開かれていて、速い**個人知識ベースです。よくある代替には、それぞれ代償があります。

* **Evernote**：最もストレスがなく、滑らかなマルチデバイス即時クラウド同期を備えています。しかし多機能な商業向けスイートへと進化するにつれ、広告や追加機能が増えてシステム負荷が高まりました。さらに無料枠の制限が厳格化され、高度な AI サブスクリプションも高額で、現代のセルフホストやプライベートな AI ワークフローとの柔軟な連携も難しくなっています。
* **Obsidian**：Markdown ファイルは開かれていますが、コアはクローズドソースです。公式同期は容量や保管庫数に応じた継続課金が必要で、サードパーティ同期（iCloud / WebDAV / Git など）は煩雑で競合も起きやすく、ローカルディレクトリ同期の仕組みやモバイルのバックグラウンド制限によりクラウドネイティブなノートのような意識させないシームレスな同期が難しく（完全な Web ワークスペースもありません）、ローカル走査に依存するためノートが数千件を超えたりプラグインが増えるとコールドスタートや検索が重くなります。添付ファイルの混在による肥大化・モバイル同期の遅延・削除後の孤立ファイル問題に加え、クロスデバイスの AI Agent がいつでも直接読み書きできる、クラウド上ですぐ使える Remote MCP も欠けています。さらに IDE のような操作感やプラグイン調整による学習コストも高く、従来のクラウドノートのように「開いてすぐ・いつでも気軽にメモしたい」用途には重すぎます。
* **Notion**：ドキュメント、データベース、チームコラボレーションを一つに統合していますが、完全にクローズドソースで公式クラウドに強く依存しており、セルフホストはできません。クラウド前提のブロック構造によりオフライン対応が弱く、長文ページや大規模データベースでは読み込みが重くなりがちで、有料プランや AI アドオンのコストもかさみます。速度・オフラインの信頼性・データ所有権を重視する個人知識ベースには重厚すぎます（重厚なリアルタイムチーム Wiki ではなく、EdgeEver はネイティブな多次元テーブルとリッチノートを備えた軽快な個人知識ワークフローに特化しています）。
* **Joplin**：定番のオープンソース三ペイン型ノートですが、UI の見た目や編集の操作感は十数年前のソフトウェアのまま止まっているような印象があり、現代的な洗練さや滑らかさに欠けます。公式の高速同期（Joplin Cloud）は有料サブスクリプションが必要で、WebDAV やクラウドストレージを使った無料同期はファイル単位のポーリングに依存するため、ノートや添付が増えると（特にモバイルで）同期が遅くなります。また Joplin Server のセルフホストには自前サーバーの保守が必要で、費用ゼロの Serverless 構成がありません。さらにブラウザですぐ使える完全な Web ワークスペースがなく、ネイティブな AI Agent 連携（MCP/ACP）やマルチモーダルな知識表現も備えていません。
* **Memos などのタイムライン型**：簡潔ですが、三ペインの整理作業とはレイアウトが違います。
* **思源ノート（SiYuan）**：高機能でオープンソースのセルフホストに対応していますが、UI や操作感は従来の商用クラウドノートの直感的な三ペイン体験よりも Obsidian のような重厚な知識ベースに近く、徹底した「ブロック（Block）」構造も日常的な気軽なメモや流れるような文章作成には心理的負荷がやや高くなります。また、サーバー費用ゼロの Serverless 運用形態がなく、マルチデバイス同期は公式の有料サブスクリプション、または S3/WebDAV 同期機能を有料でアンロックして自前ストレージを用意する必要があります。
* **AFFiNE**：ドキュメントと無限ホワイトボードを融合したオープンソース界の「大型空母」ですが、多くの個人ユーザーが日常的に求めるのは、すぐ乗れて燃料費ゼロ、軽快に操れる「電動スクーター」です。上記の思源ノートと同様に日常利用の負荷が大きく、ホワイトボード形式は純粋な Markdown 移行にも向きません。同期面でも、無料公式クラウドは容量・単一ファイルサイズ・履歴保持に制限があり、拡張には有料サブスクリプション、セルフホストには PostgreSQL や Redis などの複数サービス保守が必要です。

**EdgeEver はその隙間を埋めます。** スタック全体がオープンソースで、**ストレスフリーかつ低遅延なマルチデバイス即時クラウド同期**を提供し、すべてのサービスを完全に無料でセルフホストできます。使い慣れた三ペインを残し、1万件のノートを抱えて常駐しても軽快でなめらか、ネイティブな AI Agent と手軽な導入も備えています。

## 全プラットフォームクライアントと拡張機能

### クライアントのダウンロード

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/macos.svg" alt="macOS 向け EdgeEver をダウンロード" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Windows 向け EdgeEver をダウンロード" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/tux.svg" alt="Linux x86_64 AppImage Preview をダウンロード" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile&hl=ja"><img src="../../assets/readme/platforms/google-play.svg" alt="Google Play から Android 向け EdgeEver をダウンロード" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/jp/app/edgeever/id6792625631"><img src="../../assets/readme/platforms/app-store.svg" alt="App Store から iOS 向け EdgeEver をダウンロード" width="40" height="40" /></a>
</p>

> iOS アプリは、中国本土以外の Apple ID が必要です。

### ブラウザ Web Clipper

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="Google Chrome 向け EdgeEver Web Clipper を入れる" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="Microsoft Edge 向け EdgeEver Web Clipper を入れる" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/ja/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="Firefox 向け EdgeEver Web Clipper を入れる" width="36" height="36" /></a>
</p>

- Web ページの本文をクリーンな Markdown として抽出、または選択したテキスト・画像、指定したページ領域を直接セルフホストインスタンスに保存。保存後、ポップアップから保存先ノートブックとタグをそのまま変更できます。
- 20 以上の主要プラットフォームの構造化クリップに深層対応：SNS（X、小紅書、Instagram、WeChat、即刻、豆瓣、Threads、Bluesky）、コミュニティ・フォーラム（知乎、Reddit、GitHub、LINUX DO、小衆軟件フォーラム（Appinn）、USCardForum、Blizzard フォーラム、Figma フォーラム、Shopify コミュニティ、V2EX、Hacker News、Medium、Substack、Juejin、SSPAI）、クラウド文書（Feishu / Lark）、動画・ポッドキャスト（Bilibili、YouTube、小宇宙）など。

<a id="features"></a>
## 機能とワークフローマトリクス

「インスピレーションの収集 · 深い創作 · 知識の蓄積」をシームレスにつなぐオールインワンワークスペース（👉 **[全 20 の実機スクリーンショットと活用ガイドを見る](../best-practices.md)**）：

<p align="center">
  <img src="../../assets/readme/edgeever-table-hero-en.png" alt="EdgeEver 多次元テーブル機能プレビュー" width="800" />
  <br />
  <sub><em>上図は EdgeEver ネイティブの多次元テーブルで作成されています。6 種類のビュー（テーブル・ギャラリー・ボード・リスト・カレンダー・チャート）、数式・自動化、行ノート、ログイン不要の公開フォームに対応し、プロジェクト管理やコンテンツ管理、個人データベースにそのまま活用できます。</em></sub>
</p>

| モジュール | コア機能と特徴 |
| :--- | :--- |
| **執筆・整理と検索** | • **没入型デュアルモードエディタ**：幅調節可能な 3 ペイン構成、集中モードのページ幅プリセット・拡大縮小、デスクトップのマルチウィンドウ個別編集；リッチテキストと Markdown の瞬時切り替え、内蔵テンプレートギャラリー、数式・化学式、折りたたみコードブロック、表セルの結合・分割と Excel/WPS 表の直接貼り付け変換、正規表現の検索・置換、目次折りたたみ記憶、履歴リビジョン管理<br>• **リッチ埋め込みブロック＆カスタム組版**：本文内に Excalidraw ホワイトボードブロック、外部ブックマークカード、見出しアンカーと有効性チェック付きの内部ノート参照カード、Bilibili / YouTube / 直リンク動画再生を直接埋め込み可能；ノートブックやノート単位でカバー、章ナビゲーション、本文配色、ポラロイド風画像フレーム、行間・余白をカスタマイズ<br>• **無制限階層ツリー＆スマート検索**：無制限階層のフォルダツリー、タグ、起動時の既定ノートブック、アカウント別に「すべてのノート」から特定ノートブックを非表示にする設定、ドラッグ＆ドロップ並べ替え、一括結合・移動、ワークスペース URL 同期に加え、サーバーおよびオフラインミラーでの中国語分かち書き・あいまい全文検索と履歴フィルタに対応<br>• **大容量添付管理＆ネイティブ編集・自動書き戻し**：ノート内での PDF / Word プレビュー、モバイルでの動画添付アプリ内再生および QuickLook / 外部アプリ起動、添付の一括削除、デスクトップでのネイティブ編集・自動書き戻し；全プラットフォーム共通の画像自動軽量化（縦長スクショの鮮明さ保持）と最大 1 GiB の 5 MiB 分割レジュームアップロードに対応 |
| **マルチモーダルノートと可視化** | • **AI 多次元テーブル・数式自動化＆公開フォーム**：自然言語プロンプトから型付き業務テーブルを生成し、**テーブル・カンバン・カレンダー・ギャラリー・リスト・チャートの 6 ビュー**を標準搭載；数式フィールド、自動化ルール、行単位のプロパティ変更履歴、行ノート（各行から独立した長文ノートを展開）、グループ化、列集計（Σ）、複数選択の一括操作、レコード詳細ドロワー、単一選択カラーパレット、CSV / XLSX インポート＆エクスポート、モバイル向けネイティブ表示に対応し、ログイン不要の収集フォームをワンクリック公開<br>• **ネイティブホワイトボード＆本文内埋め込みキャンバス（Excalidraw）**：独立した無限キャンバスホワイトボードノートに加え、通常ドキュメント内へのホワイトボードブロック直接挿入に対応；自動保存および PNG / SVG / `.excalidraw` 書き出しをサポート<br>• **AI マインドマップ＆アーキテクチャ図**：対話型マインドマップ（ノード画像添付・比率保持リサイズ・独立拡大プレビュー対応）および Mermaid フローチャート・シーケンス図・構成図のライブ描画と AI 対話生成に対応<br>• **AI インフォグラフィック＆キャンバスポスター**：対話形式でタイムライン、比較マトリクス、四象限チャートをワンクリック生成；ネイティブキャンバスポスターノートを内蔵し、ダブルクリックでカバーや SNS カードを即座に編集 |
| **全チャネル収集・外部連携とデータ移行** | • **ブラウザクリップ＆ 20+ サービス対応**：Web 本文抽出、テキスト・画像選択クリップ、ページ領域選択クリップ、保存後のノートブック／タグ変更に対応；WeChat 公式アカウント、小紅書、X、Instagram、知乎、Reddit、GitHub、LINUX DO、小衆軟件フォーラム（Appinn）、USCardForum、Blizzard フォーラム、Figma フォーラム、Shopify コミュニティ、Feishu ドキュメント、Bilibili、YouTube などを専用解析<br>• **オープン外部コネクタプロトコル（`@edgeever/connectors`）**：オープンなコネクタ契約、サーバー暗号化認証情報、双方向同期ルール、競合保護、連携元バッジ、デスクトップ定期実行基盤を提供し、独自プロバイダや公式コネクタパックに対応<br>• **モバイル共有・デスクトップ範囲スクショ・WeChat 履歴保存**：スマホ共有メニューから画像や WeChat 記事・画像投稿を即保存；デスクトップのグローバルショートカットで画面範囲を直接ノート化；WeChat チャット転送からタイムライン・引用・メディア付き構造化ノートへ一括変換<br>• **サードパーティ・Word・表計算からのワンクリック移行**：GUI から Evernote、Obsidian、Notion、思源筆記（SiYuan）、flomo、Joplin、Markdown フォルダ、Word（`.docx`）文書、および CSV / XLSX ワークシート（多次元テーブルへ変換）を階層や添付ごと一括インポート |
| **組版配信と知識共有** | • **独立知識ベースサイト＆インスタンス内共有**：ノートブック全体をツリーナビゲーション付きの静的 Web サイトとしてワンクリック公開（時系列での章並べ替え・パスワード保護対応）；同一インスタンス内の他メンバーへ単体ノートやノートブックを読み取り専用で共有可能<br>• **単体ノートの外部共有リンク**：カスタム URL、パスワード、有効期限、閲覧数カウント、ワイド表示モード、折りたたみ目次、QR コード保存、Raw Markdown 直リンクに対応<br>• **書式付きコピー**：現在の書式と画像を保持したままコピーし、WeChat・Substack・Medium・ブログなどのエディタにそのまま貼り付け可能<br>• **高画質縦長画像＆多形式書き出し**：洗練された縦長画像テーマとモノグラムアバターを内蔵し、高解像度画像、コードカード、MD / HTML / PDF / XLSX 書き出しに対応 |
| **AI と Agent 連携** | • **伴走型 AI アシスタント＆ BYOK**：サイドバーから選択範囲や全文の要約・推敲・翻訳、長文の自動分割連続生成に対応；ウィザード形式で OpenAI、Anthropic、Gemini 互換サービスに接続でき、暗号化カスタムリクエストヘッダーと出力トークン予算制御をサポート<br>• **ネイティブ Agent プロトコル（MCP & ACP）**：Remote MCP を内蔵（全体権限またはノートブック単位のホワイトリスト制御、Markdown および多次元テーブルのビュー／数式／自動化を含む完全読み書き、署名付き URL による添付アップロードと読み取り・ダウンロード、インフォグラフィック／図表／ポスター・外部コネクタ管理に対応）；デスクトップ版 ACP は Codex、Claude Code、Antigravity、OpenCode、OpenClaw、DeepSeek Harness、CodeBuddy、WorkBuddy、Hermes Agent、Grok Build、pi agent と直接連携し、サイドバーからモデルや思考レベルを切り替え可能<br>• **内蔵録音＆音声・動画文字起こし**：Web・デスクトップで直接録音と自動文字起こしオン／オフに対応；クライアント側での音声・動画トラック抽出と分割文字起こし、埋め込み音声の再生速度調整もサポート |
| **プラグインと高度なカスタマイズ** | • **公式プラグインマーケット＆自動同期**：公式プラグインマーケットを内蔵（検索・並べ替え・コミュニティのオープンソースプラグイン投稿に対応）し、GitHub や Manifest URL からのワンクリック導入にも対応。インストール済みプラグインと有効／無効状態が作業領域を通じて Web・デスクトップ間で自動同期されます（`EdgeEver Tasks` や `EdgeEver AI Memory` などの公式プラグインを収録）<br>• **フル機能プラグイン API（`@edgeever/plugin-api`）**：ノート・テンプレート・添付の読み書き、横断タスク検索、エディタ操作と独自埋め込み（Embeds）、サイドバーナビゲーション／パネル／通知／グローバルコマンド、内蔵 AI 呼び出し（デスクトップではローカル ACP Agent へのルーティング対応）、デスクトップ定期実行タスクを開放<br>• **ノーコードテーマ**：宣言的 JSON テーマパッケージで UI とリッチテキストのコードブロック外観をカスタマイズ可能（デスクトップ複数ウィンドウで同期） |
| **マルチ端末同期とセルフホスト基盤** | • **全プラットフォーム瞬時同期・オフラインファースト・9 言語 UI**：Web / macOS / Windows / Linux / iOS / Android の公式アプリを台数制限なし・全端末 9 言語の UI で提供；モバイル版は `/` スラッシュメニュー、文書アウトライン、スワイプ可能なノートブックドロワー、タップ位置での即時編集、ネイティブ多次元テーブル表示に対応；オフライン執筆と増分同期、SQLite と可逆 ZIP 入出力を標準搭載<br>• **ゼロコスト Serverless ＆ Docker セルフホスト**：Cloudflare 無料枠で 100% 無料稼働（短文約 15 万件＋画像約 5 万枚）、または同一コードベースを自宅サーバー・VPS・NAS に Docker でワンクリック配置<br>• **ストレージ拡張＆外部画像ホスティング**：インスタンス単位で S3 互換ストレージ（OSS）に対応；デスクトップの PicGo / PicList に加え、Web・デスクトップ双方で CloudFlare ImgBed 直アップロードに対応<br>• **デスクトップ自動バックアップ＆企業級セキュリティ**：定期ローカルバックアップ（複数世代・暗号化 `.edgeever.enc`・WebDAV 複製により、ローカル＋サーバー＋オフサイトの三重保護を実現）；マルチアカウント分離とインスタンス内読み取り専用共有、ブルートフォース制限、TOTP 2FA、セッション管理を標準搭載 |

## ノートにとどまらない活用

個人のノートやナレッジベースにとどまらず、EdgeEver は用途に応じて自在に拡張できます：

- **AI 自動コンテンツ基盤**：ネイティブ MCP / ACP、外部コネクタ、定期実行プラグイン、多形態リッチノートを組み合わせ、「素材蓄積 → 自動生成 → 人のレビュー → ワンクリック公開」の一連のワークフローを駆動します。
- **カスタム業務ワークベンチ**：プラグインのカスタムサイドバーとワークベンチキャンバスで、ダッシュボード・多次元テーブル・ネイティブ文書を自由に組み合わせ、プロジェクト管理、軽量 CRM、運用ダッシュボードなどを構築できます（未導入時はゼロ干渉）。

<a id="導入"></a>
## はじめに

公式クラウドとセルフホスト版は**完全に同一の機能セット**で動作し、双方向にロスレスでデータを移行できます。

- **☁️ 公式マネージドクラウド（設定不要ですぐ使いたい方向け）**  
  Cloudflare の登録や R2 有効化のためのカード登録、独自ドメイン管理、VPS / NAS の保守をしたくない方に最適です。ログインしてすぐ書き始められ、10 GB（Pro）/ 50 GB（Ultra）の添付ストレージ、独立した公開共有ドメイン、クラウド復元バックアップを備えています（**有料ユーザーのデータは期限切れ後も自動削除されません**）。  
  永続 Free プラン付き。新年早割 25% OFF（2027-01-15 まで）で **$36/年**〜（**自動更新なしの年額パス**・14日間全額返金保証）。オープンソース開発の継続を支援する最も直接的な方法でもあります。  
  👉 **[無料で始める →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [料金プランを見る](https://edgeever.org/en/pricing/?ref=gh-readme-deploy)

- **🛠️ オープンソース・セルフホスト（自前環境をお持ちの方向け）**  
  Cloudflare＋独自ドメイン、またはお手元の VPS / NAS に慣れている方は、下記の手順に沿って数分で導入でき、すべてのデータを自分のインフラ上に保持できます。

Cloudflare が、サーバーを持たない導入の推奨です。VPS、NAS、自宅サーバーなら Docker も使えます。

Cloudflare のオンライン導入は、次のいずれかです。

### 方法 A: AI Agent に任せて導入（推奨）

次のプロンプトを AI Agent（Codex、Claude Code、DeepSeek Harness、WorkBuddy、Antigravity など）へそのまま送ってください。実行中に GitHub や Cloudflare へのアクセスが求められたら、権限を確認して認可してください。

```text
GitHub と Cloudflare のオンライン操作だけで EdgeEver を導入してください:
1. Fork https://github.com/tianma-if/edgeever。
2. Cloudflare で D1 `edgeever` と R2 `edgeever-resources` を作成します。
3. Workers & Pages で「Start with Hello World!」を選び、`edgeever` という名前の仮の Worker を作成してデプロイします。
   この時点では Git リポジトリを接続しないでください。
4. Worker の Settings → Variables and Secrets で、指定されたログインパスワードを
   実行時 Secret `EDGE_EVER_AUTH_PASSWORD` として追加し、Deploy を選択します
   （32 文字以上を推奨）。管理者ユーザー名の既定値は `admin` です。
5. Secret のデプロイ後、同じ Worker の Settings → Builds → Connect で Fork の
   `main` ブランチに接続します。
6. 同じ Worker の Settings → Builds → API token でデプロイ用の Cloudflare API トークンを選択または作成し、対象アカウントの D1 読み取り・編集権限を確認します。
7. Fork の GitHub リポジトリで Actions → Update deployed EdgeEver を開き、必要に応じて有効化して、
   `main` ブランチで Run workflow を選択します。Cloudflare で対応するビルドの成功とデプロイの完了を確認してから、`/api/health` と
   `/api/openapi.json` を確認し、管理者ユーザー名とパスワードでログインを検証します。
   以後、このワークフローが安定版と修正を自動で同期します。
```

> 詳細な要件: [AI Agent Cloudflare Deployment](../agent-deploy-cloudflare.md)。

### 方法 B: 手動のオンライン導入

<details>
<summary>📖 クリックして展開：Web で行う 7 ステップの手動導入手順</summary>

以下の 7 手順を、必ず記載の順番どおりにウェブ上で実行してください。

1. **リポジトリを Fork**：GitHub 右上の **Fork** で、EdgeEver を自分のアカウントへ Fork します（ついでに **Star** も付けておくと、公式リポジトリの更新を追いやすくなります）。
2. **Cloudflare リソースを作成**：D1 `edgeever` と R2 `edgeever-resources` を作ります。
3. **Worker を作成**：Cloudflare Workers & Pages で Create application → Start with Hello World! を選び、`edgeever` という名前の仮の Worker を作成してデプロイします。この時点では Git リポジトリを接続しないでください。
4. **管理者パスワードを設定**：Worker の Settings → Variables and Secrets で Secret 型の `EDGE_EVER_AUTH_PASSWORD` を追加し、Deploy を選択します。値はログインパスワードで、32 文字以上を推奨します。完了後に Fork へ接続します。
5. **Fork に接続**：既存 Worker の Settings → Builds → Connect で Fork と本番ブランチ `main` を選びます。
6. **デプロイ権限を設定**：同じ Worker の Settings → Builds → API token でデプロイ用の Cloudflare API トークンを選択または作成し、対象アカウントの D1 読み取り・編集権限を確認します。
7. **ビルドと確認**：Fork の GitHub リポジトリで Actions → Update deployed EdgeEver を開き、必要に応じて有効化して、 `main` ブランチで Run workflow を選択します。Cloudflare で対応するビルドの成功とデプロイの完了を確認してから、 `/api/health` が `200` を返すこととログインを確認します。以後、このワークフローが安定版と修正を自動で同期します。

> 📖 手順と設定の詳細は [Online Deployment Guide](../deploy-cloudflare-button.md) を見てください。

</details>

<details>
<summary>📌 Cloudflare 導入の注意事項を確認（独自ドメイン紐付けと R2 無料枠）</summary>

> **ドメインとアクセス**：デプロイ完了後は、Cloudflare から自動で割り当てられる `*.workers.dev` ドメインでそのまま利用できるほか、Worker の **Settings → Domains & Routes** で独自のカスタムドメインを紐付けることもできます。
>
> **Cloudflare R2 の有効化**：Cloudflare R2 にはノート用途で足りる [無料保存枠](https://developers.cloudflare.com/r2/pricing/#free-tier) がありますが、先に R2 のサブスクリプションを有効にし、支払い方法を登録する必要があります。海外オンライン決済に対応した **Visa / Mastercard** または **PayPal** の利用をおすすめします（一覧は [Cloudflare 公式の対応支払い方法](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods) を参照）。

</details>

### 方法 C: VPS または NAS で Docker

Docker は Cloudflare と同じフロントエンド、API、サービス、認証、MCP、migration です。コンテナは SQLite と、ローカルファイルまたは S3 互換の添付保存を使い、`amd64` と `arm64` に対応します。 [Deploy EdgeEver with Docker](../deploy-docker.md) と [Self-hosting and Docker architecture](../self-hosting-architecture.md) を見てください。

GitHub ホストのインストーラと公式 GHCR イメージを使います。

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

このコマンドは最新イメージを引き、管理者パスワードを生成し、Docker Compose で EdgeEver を起動します。

手動導入と設定は [Docker deployment guide](../deploy-docker.md) を見てください。

インストール後は既定で毎日自動更新されます。手動で更新する場合は、導入先のサーバーで `~/edgeever/update.sh` を実行してください。

---

## 高度な設定と管理

### データのバックアップ、書き出しと移行

日常のバックアップ、インスタンス間のスムーズな移行、既存のノートアプリからの乗り換えなど、EdgeEver は信頼性の高い完全なデータ流通を提供します：

- **EdgeEver ネイティブのバックアップと復元**：アプリ内の **プロフィール** -> **インポートとエクスポート** から、いつでも EdgeEver ZIP アーカイブを書き出し、または取り込めます。解凍後の `notes/` ディレクトリには Markdown ファイルと添付がそのまま保持され、ローカル保管や直接閲覧に利用できます。内部の構造化メタデータにより、異なる EdgeEver インスタンス間でも無劣化で完全復元が可能です。取り込み時は無関係な既存データを残し、同一 ID のノートを自動で上書き更新します。
- **デスクトップ版の定期自動バックアップとオフサイト複製**：デスクトップアプリの **バックアップとインポート** 設定からローカル定期自動バックアップを有効化でき、保存先フォルダ・頻度（毎週 / 毎月）・世代保持数を指定して、内容変更時に標準 ZIP または暗号化 `.edgeever.enc` アーカイブを自動作成できます。各ローカルバックアップ完了後に NAS や対応ストレージへ WebDAV で自動アップロードすることも可能です。
- **サードパーティ製ノート・Word・表計算からのスムーズな移行**：Web / デスクトップ版のネイティブなワンクリックインポート（Evernote、Obsidian、Notion、思源筆記/SiYuan、flomo、Joplin、汎用 Markdown ファイル／フォルダ、Word（`.docx`）文書、および多次元テーブルノートへ変換する CSV / XLSX ワークシートに完全対応）から、AI Agent (MCP) による Memos などの移行まで、EdgeEver はシームレスで検証可能なデータ移行を提供します。詳細は [サードパーティ製ノート移行ガイド](../note-migration-guide.md) を参照してください。

### AI と MCP プロトコル連携

**プロフィール** -> **API / MCP** で API トークン（ワークスペース全体の読み取り専用／完全アクセス、またはノートブック単位のホワイトリスト権限に対応）を作成し、ワンクリックで Remote MCP 設定をコピーすることで、Claude Code、Codex、OpenCode、DeepSeek Harness、Antigravity などの AI Agent が付与された権限の範囲内で知識ベースを安全に管理できます。テキストノート（Markdown 中心の読み書きと署名付き URL による原子的添付アップロードおよび読み取り・ダウンロードに対応）、多次元テーブルノート（ビュー・数式・自動化ルールを含む）、図のノート（マインドマップ、フローチャート、アーキテクチャ図）、インフォグラフィックノート、ネイティブポスターノートの完全な CRUD に対応し、Agent はノートブック階層、タグ、添付ファイル、履歴バージョン、ノートテンプレート、AI 指示に加え、Notion や Feishu ドキュメントなどの外部コネクタ設定・同期も行えます。

クライアントの設定、トークンの権限、トラブルシューティング、エージェント向けルールの例は [Using EdgeEver with MCP clients](../mcp-guide.md)（英語）を参照してください。

> 💡 **着想：**
> AI を知識の整理役と創作の相棒にしてください。構想をインタラクティブなマインドマップ、フローチャート、アーキテクチャ図、多次元テーブルへ瞬時に落とし込み、Agent に私有の文脈を渡せます。EdgeEver のリッチテキストと美しい体裁と組み合わせることで、AI が手伝った内容は、整った、いつでも配布できる高品質な知識資産になります。

### 複数アカウント・内部共有とストレージ管理

導入後、1 インスタンスで複数アカウントのログインとメンバー間の読み取り専用共有ができます。

インスタンス管理者は **プロフィール** -> **ユーザーアカウント** でメンバーの作成、無効化、完全削除、パスワードリセットができます。各メンバーはデフォルトで完全に分離された個人空間（ノートブック、ノート、添付、ゴミ箱、インポート / エクスポート、MCP トークン）を持ちつつ、単体ノートやノートブック全体を同一インスタンス内の他メンバーへ読み取り専用で共有し、**自分と共有** ビューで閲覧できます。また、直感的なストレージ使用量ダッシュボードにより、インスタンス全体および各アカウントの添付ファイル容量をリアルタイムで把握できます。

### ストレージ拡張とサードパーティ画像ホスティング

- **OSS オブジェクトストレージ**：インスタンスに S3 互換オブジェクトストレージを連携し、添付ファイルの保存容量を柔軟に拡張できます。
- **PicGo / PicList**：デスクトップ版はローカルまたはリモートの PicGo / PicList サービスと連携し、サードパーティや自前の画像ホスティングへアップロードできます。
- **CloudFlare ImgBed**：デスクトップ版・Web 版のどちらからでも、自前の [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed) へ直接画像をアップロードできます。

### プラグインとカスタムテーマ

Web とデスクトップは公式プラグインマーケットを内蔵し（検索・並べ替えや GitHub PR によるコミュニティオープンソース拡張のワンクリック申請に対応）、GitHub や Manifest URL からのワンクリック導入にも対応します。インストール済みプラグイン・テーマと有効／無効状態は作業領域を通じて Web・デスクトップ間で自動同期されます（`EdgeEver Tasks` や `EdgeEver AI Memory` などの公式プラグインを収録）。開発者は `@edgeever/plugin-api` でサイドバー・エディタ・タスク検索・AI 機能（デスクトップではローカル ACP Agent へのルーティングに対応）を拡張したり、宣言的 JSON テーマパックを作成したりできます。詳細は [plugin development guide](../plugin-development.md) と [marketplace submission policy](../plugin-marketplace-policy.md) を参照してください。

---

## 開発者ガイドと貢献

### クイックスタート

```sh
bun install
bun run dev
```

ローカル開発は自動ログインします。新しいデータベースの初期アカウントは `owner` / `edgeever-local-dev` です。ログイン画面を試すときはログアウトしてください。

### アーキテクチャ設計と技術スタック

#### 技術スタック選定

- Bun workspace の monorepo。Web、API、全プラットフォームクライアント、公式サイト、コネクタ、プラグイン API などの共有パッケージ。
- フロントエンド: Vite、React、React Router、TanStack Query、Tailwind CSS、shadcn/ui、Radix UI。
- エディタ: TipTap / ProseMirror と Markdown。
- Android アプリ: `apps/mobile` の Expo + React Native。SQLite のローカル保存と差分同期。
- iOS アプリ: `apps/ios` のネイティブ SwiftUI（iOS 17+）。同梱の TipTap EditorBundle、GRDB のローカルミラー / outbox、Android に揃えたシェル。
- ネイティブデスクトップ: Electron + Rust sidecar。横断プラットフォームの操作感と、速いローカルデータ。SQLite でオフライン編集、復帰後の差分同期、ローカルバックアップ。
- Web Clipper: Manifest V3、Mozilla Readability、Turndown。Chrome、Microsoft Edge、Firefox。
- バックエンド: Hono / Zod の業務アプリ 1 式。REST API と Remote MCP。Cloudflare は Workers / D1 / R2、Docker は Bun / SQLite / ローカルファイルまたは S3。
- 公式サイト: `apps/site` の Astro 静的サイト。Cloudflare Pages に出せます。

#### リポジトリ構成

<details>
<summary>📁 展開して確認：Monorepo リポジトリ構成</summary>

```text
apps/web          Vite + React フロントエンド、オフライン下書き、同期キュー
apps/extension    Chrome/Edge/Firefox Manifest V3 Web Clipper
apps/api          Cloudflare Worker + Hono API、MCP
apps/mobile       Expo + React Native の Android アプリ
apps/ios          ネイティブ SwiftUI の iOS アプリ（TipTap EditorBundle、GRDB）
apps/desktop      Electron のデスクトップシェル、preload、ネイティブ梱包
apps/site         Astro の公式サイト。独立して導入できます
packages/client   Web とモバイルで共有する API クライアント
packages/connectors
                   オープン外部コネクタ契約・レジストリ・テストスイート
packages/image-host
                   外部画像ホスティング向けアップロードアダプタ（CloudFlare ImgBed 等）
packages/plugin-api
                   プラグイン・テーマ開発用 API 契約およびマニフェスト補助ツール
packages/public-network
                   パブリックネットワーク要求の検証とセキュリティポリシー補助
packages/shared   共有型、Zod、i18n 辞書、画像圧縮、TipTap / Markdown 変換
packages/wrangler ワークスペース用 Cloudflare Wrangler CLI ラッパ
crates/desktop-sidecar
                   ローカル SQLite、オフラインデータ、バックアップ、リソースの Rust sidecar
scripts           Wrangler ラッパ、パスワード hash、CLI、MCP stdio、Evernote ENEX 取り込み
migrations        D1/SQLite 共用の、追加のみの migration
docs              アーキテクチャ、移行、導入の文書
.github/workflows Web、モバイル、iOS、デスクトップ梱包、導入、Release の CI
wrangler.toml     Cloudflare Workers、Assets、D1、R2 の設定
```

</details>

#### データストレージモデル

EdgeEver はエディタの描画性能、データポータビリティ、および全文検索の高速性を両立するため、ノート本文をデータベース内で同時に 3 つの形で保持します：

```text
content_json      TipTap/ProseMirror 文書、エディタの正本
content_markdown  API、Agent、書き出し、外部エコシステム連携用
content_text      全文検索、要約生成、索引
```

### コアメカニズムと設計上の決定

- **全プラットフォーム共通の自動圧縮と縦長スクショ高精細保護**：Cloudflare Workers などの Serverless ランタイムで画像トランスコードによる計算枠消費を避けるため、画像圧縮は `packages/shared` の共通ポリシーを用いて Web、デスクトップ、Android、iOS クライアント側のアップロード前に統一処理します（PNG/JPEG/WebP/AVIF を WebP へ変換；通常画像は長辺 2560px 上限、アスペクト比 2.5 超の縦長スクリーンショットや横長図は短辺 2048px・総画素 16 MP 上限として文字の鮮明さを維持；100 KiB 未満の小画像はスキップし、縮小なしで 15% 以上軽量化できない場合やサイズが小さくならない場合は原画像を保持）。サーバー側の REST API や MCP エンドポイントはクライアントから受け取ったバイナリをそのまま格納します。
- **オフライン優先と同期のタイミング**：Web、デスクトップは、ユーザーの編集が 30 秒間止まった段階で増分を自動アップロードし、フォアグラウンド表示中は 5 分ごとにクラウドの変更を確認します。ウィンドウへのフォーカス復帰や手動更新時は即座に同期されます。開発者は [`apps/web/src/lib/workspace-refresh.ts`](../../apps/web/src/lib/workspace-refresh.ts) 内の定数（`DEFERRED_MEMO_SYNC_DELAY_MS` および `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS`）で調整できます。

### コードへの貢献

コミュニティからの貢献を歓迎します！貢献の際は以下の約束にご協力ください：

- コードを提出する前に [Contribution Guide](../../CONTRIBUTING.md) をご一読ください。
- **本番導入とブランチの分離**：自身の GitHub Fork を EdgeEver のオンライン導入用にも使用している場合、その `main` ブランチはデプロイ専用のクリーンな状態に維持してください。機能開発やプルリクエスト作成は必ず公式の `upstream/main` から作成した別ブランチで行い、デプロイ用 `main` での直接作業や Sync fork は避けてください。

---

## コミュニティとフィードバック

- **不具合報告と機能要望**：不具合や機能要望、導入に関する疑問は [GitHub Issues](https://github.com/tianma-if/edgeever/issues) へ投稿してください。

### Telegram コミュニティ

EdgeEver コミュニティへようこそ。Vibe Coding や AI を探求する仲間が集まり、最先端の AI 生産性と個人ナレッジベースのベストプラクティスを共有しています。

👉 [EdgeEver の Telegram グループに参加](https://t.me/+GvKYnL37feUwOTNl)

## 関連プロジェクト

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) — 同じ作者によるオープンソースのクロスプラットフォーム電子書籍リーダー。ネイティブ MCP に対応し、抜粋や読書統計を EdgeEver へ自動同期できます。

## 関連リンク

- [LINUX DO](https://linux.do/) — 技術交流とオープンソースプロジェクトの共有コミュニティ。

## スポンサーと支援

**ボランティア開発だけでは続かず、ある日突然メンテナンスが止まってしまわないか？**

EdgeEver のコア製品とセルフホスト機能は**今後もずっと AGPL-3.0 の下で無料・オープンソースであり続け、既存機能の引き上げや制限は行わず、ネイティブ形式でのロスレスなデータ書き出しを保証します**。全プラットフォーム（Web、macOS、Windows、Linux、iOS、Android）にわたる継続的な専任開発を支えるため、セルフホストの手間を省きたい方向けに **[EdgeEver 公式クラウド](https://edgeever.org/en/pricing/?ref=gh-readme-sponsor)** を提供しています（今後、マルチプラットフォーム配信や洗練されたビジュアル・サイトテンプレートなどの任意アドオンも展開予定です）。

**公式クラウドのご利用は、オープンソース開発を長期的に支える最も直接的な方法です：**

- **[EdgeEver 公式クラウド](https://app.edgeever.app/?ref=gh-readme-sponsor)** — 設定・運用不要、自動更新なしの年額パス
- **[EdgeEver を支援する](../sponsor.md)** — WeChat Pay または Alipay による自発的な一回限りの寄付
- **[スポンサーとパートナー](../partners.md)** — インフラ、開発ツール、サービス、コミュニティ連携の支援

## 謝辞

- ノート製品の設計は、[Evernote](https://evernote.com/) や [Notion](https://www.notion.com/) など成熟したノートツールの公開されている製品体験も参考にしています。関連機能は EdgeEver が独自に設計し、実装しています。
- マインドマップと視覚的な図のノートは、[XMind](https://xmind.com/) と [ProcessOn](https://www.processon.com/) の公開されている製品体験を参考にしています。関連機能は EdgeEver が独自に設計し、実装しています。
- EdgeEver のポスターデザイン機能は、向阳乔木（joeseesun）の [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design) を参考にし、MIT ライセンスに基づいてテンプレートと文字組みエンジンを改変して利用しています。
- EdgeEver の画像共有カードのテーマデザインと文字組みは、[流光卡片（Firefly Card）](https://fireflycard.shushiai.com/) を参考にしています。デザインから得た着想に感謝します。
- EdgeEver の WeChat 向けワンクリック組版および特集記事のビジュアルデザインは、[gzh-design-skill](https://github.com/isjiamu/gzh-design-skill)（isjiamu 氏）を参考にしています。記事レイアウトとデザインの着想に感謝します。

## 商標とブランド

EdgeEver の名称、ロゴ、その他のブランド表示は公式プロジェクトを区別します。Fork や改変版は EdgeEver に基づくと述べられますが、公式であるように装ったり、利用者を誤認させたりしてはなりません。オープンソースライセンスは商標権を与えません。ほかの利用は、メンテナの事前の書面による許可が必要です。改変クライアントの配布やサードパーティ連携に関する詳細ガイドラインについては、[TRADEMARK.md](../../TRADEMARK.md) を参照してください。

## 免責

EdgeEver は、個人とコミュニティが開発・維持する独立したオープンソースのノートアプリです。Evernote Corporation およびその関係会社と提携、認可、後援、推奨の関係はありません。

EdgeEver はセルフホスト型ソフトウェアです。公式デモを除き、メンテナはユーザー内容をホスト、管理、審査しません。インスタンスに保存または表示される内容は、その利用者または運用者の責任であり、メンテナの見解ではありません。

サードパーティ製およびコミュニティ製のプラグイン・テーマは各開発者が独自に開発・保守するものであり、EdgeEver およびメンテナとは無関係です。カタログへの掲載は公式の推奨や保証を意味せず、メンテナはその安全性・適法性・利用リスクについて一切の責任を負いません。インストールや有効化の前にご自身で提供元をご確認ください。

## コントリビューター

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
