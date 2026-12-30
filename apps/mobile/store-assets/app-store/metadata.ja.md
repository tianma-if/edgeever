# EdgeEver App Store metadata (ja)

Paste into App Store Connect → App Information / version localization → Japanese (`ja`).
Do not submit this locale through `bun run publish:stores`. Fastlane only uploads
English and Simplified Chinese "What's New" during binary review.

## App information

- Name: EdgeEver
- Subtitle: セルフホストのノートワークスペース
- Primary category: 仕事効率化
- Secondary category: ユーティリティ
- Content rights: EdgeEver は初期状態で第三者のコンテンツを含みません。ユーザーは自分で管理する EdgeEver インスタンスにアプリを接続します。
- Privacy policy URL: https://edgeever.org/en/privacy

## Version listing

### Promotional text

自分で運用するオープンソースの EdgeEver に接続して、ノートをすばやく記録・整理・同期できます。データは自分の手元に置けます。

### Description

EdgeEver は、オープンソースでセルフホストできるノートワークスペースです。書き心地のよさと、データの主導権を両立したい人向けです。

自分または所属組織が運用する EdgeEver インスタンスにアプリを接続すると、iPhone からノートブック、ノート、タグ、添付ファイル、検索、ゴミ箱を使えます。

主な機能：

• ノートブックとノートのすばやい閲覧
• リッチテキストでのノート編集
• 入れ子のノートブックとタグ
• ワークスペース全体の検索
• 画像と添付ファイルのアップロード
• 通信が不安定なときのローカル下書きと同期キュー
• 端末内に安全に保存されるログイン情報
• 広告・ユーザー追跡なし（ゼロPIIの匿名バージョン・OS集計のみ）

EdgeEver は、あなた自身の Cloudflare アカウント上で動作します。ノートや認証情報を保管・中継する EdgeEver の中央サービスはありません。利用するには、edgeever.org の案内に従ってインスタンスを導入するか、所属組織が用意したインスタンスに接続してください。

EdgeEver は独立したプロジェクトであり、Evernote Corporation およびその関連会社とは提携、後援、承認の関係にありません。

### Keywords

ノート,メモ帳,ノートブック,セルフホスト,Markdown,知識管理,同期,オープンソース,Cloudflare,効率化

### URLs

- Support URL: https://edgeever.org/en/contact
- Marketing URL: https://edgeever.org/en/

### Copyright

2026 Zhengzhou Binggui Network Technology Co., Ltd.

### What's New

端末からモデル提供元へ直接接続し、AI によるノート生成をストリーミングします。クラウド上のインスタンスを経由しません。このクライアントが接続先インスタンスより新しい場合は、対応する Cloudflare または Docker の更新手順をシステム情報に静かに表示します。

## App Review information

- Review instance URL: (configure private App Review HTTPS URL in App Store Connect — never commit live credentials to the public repo)
- Username: (configure in App Store Connect)
- Password: (configure in App Store Connect)
- Contact first name: Shihao
- Contact last name: Ma
- Contact phone: +86 185 3927 0558
- Contact email: 1245207870@qq.com

### Review notes

Enter the private App Review self-hosted HTTPS instance URL, username, and password directly in App Store Connect (do not commit live review credentials to the public repository).

How to sign in:
1. Launch EdgeEver.
2. Choose "Connect to Self-Hosted Instance" and enter the private HTTPS review instance URL provided in App Store Connect.
3. Enter the review username and password provided in App Store Connect.
4. Tap Sign in. You should land in a notes workspace with sample content.

EdgeEver supports both Official Hosted Cloud (30-day free trial via Google / Apple ID / GitHub) and open-source self-hosted instances on Cloudflare or Docker. The private review instance is dedicated to App Review.

HTTPS is required for remote instances. HTTP is only for local/LAN self-hosting and shows an explicit warning.

The app uses only standard encryption supplied by the operating system and HTTPS libraries and does not implement proprietary or non-standard cryptography.
