<div align="center">
  <h1>
    <img src="../../assets/brand/edgeever-icon.svg" alt="EdgeEver Logo" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>KI-native Notiz-App & Notion/Obsidian/Evernote-Alternative. Sofortige plattformübergreifende Synchronisierung, vielfältige Notizen (Tabellen, Whiteboards, Mindmaps, Diagramme, Poster), externe Konnektoren, Web Clipper & MCP. Sofort einsatzbereit oder selbst gehostet über Cloudflare oder Docker.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="Downloads von GitHub-Release-Dateien" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Docker Pulls" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="Featured｜HelloGitHub" /></a>
    <a href="#sponsoring--unterstutzung"><img src="https://img.shields.io/badge/Sponsor-EdgeEver-ea4aaa?logo=github-sponsors" alt="Sponsoring & Unterstützung" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="../../README.md">English</a> | <a href="README.es.md">Español</a> | <b>Deutsch</b> | <a href="README.fr.md">Français</a> | <a href="README.ja.md">日本語</a> | <a href="README.pl-PL.md">Polski</a> | <a href="README.ru.md">Русский</a> | <a href="README.vi.md">Tiếng Việt</a> | <a href="README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 Kostenlos starten</a></strong> &nbsp;|&nbsp;
    <a href="#bereitstellung">🛠️ Self-Hosting</a> &nbsp;|&nbsp;
    <a href="#clients-und-erweiterung">📱 Clients &amp; Erweiterung</a> &nbsp;|&nbsp;
    <a href="../note-migration-guide.en-US.md">📥 Notizen migrieren</a> &nbsp;|&nbsp;
    <a href="https://t.me/+GvKYnL37feUwOTNl"><img src="../../assets/readme/community/telegram.svg" alt="Telegram" width="16" height="16" align="absmiddle" /> Telegram</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="../../assets/readme/edgeever-hero-v8-en.png" alt="EdgeEver Arbeitsbereich-Vorschau — Kostenlos starten" width="800" />
    </a>
  </p>
</div>

EdgeEver ist ein moderner, quelloffener Arbeitsbereich für Notizen und persönliches Wissensmanagement. Es bewahrt den klassischen, hocheffizienten Drei-Spalten-Produktivitäts-Workflow (Verzeichnisbaum · Notizliste · Editor) und bietet gleichzeitig eine offene Datenarchitektur sowie nahtlose KI-Agenten-Integration für vollständige Datenhoheit und intelligente Produktivität.

> [!TIP]
> **[Sofort startklar](https://app.edgeever.app/?ref=gh-readme-top)** – einfach anmelden und sofort Desktop-, Mobil- und Web-Geräte synchronisieren (2 aktive Geräte im Free-Tarif, unbegrenzt in Pro / Ultra), inklusive automatischer Updates und Cloud-Wiederherstellungs-Backups.  
> 🎉 **Neujahrs-Frühbucherrabatt 25 %** (bis 15.01.2027): ~~$48~~ **$36/Jahr** ($3/Monat, Einmal-Jahrespass **ohne automatische Verlängerung** & 14 Tage Geld-zurück-Garantie) · [Preise ansehen](https://edgeever.org/en/pricing/?ref=gh-readme-top)
>
> **Lieber selbst hosten?** Vollständig Open Source – im eigenen Cloudflare-Konto oder per Docker auf VPS / NAS bereitstellen ([Bereitstellungsleitfaden](#bereitstellung)). Wenn dir EdgeEver hilft, freuen wir uns über einen ⭐ **Star**!

## Warum EdgeEver

Viele Nutzer von **Notiz-Apps und persönlichen Wissensdatenbanken** suchen schlicht nach einer **zuverlässigen, offenen und schnellen** Wissensbasis. Die gängigen Lösungen bringen jedoch alle Kompromisse mit sich:

* **Evernote**: Bietet die reibungsloseste und nahtloseste geräteübergreifende Cloud-Synchronisierung. Mit der Entwicklung zu einer vollumfänglichen kommerziellen Suite nahmen jedoch Werbung und Zusatzmodule zu, während die Systemauslastung stieg. Zudem wurden die Kontingente des kostenlosen Tarifs drastisch gekürzt, Premium-KI-Abonnements wurden teuer und die Einbindung in moderne, selbst gehostete und private KI-Workflows bleibt schwierig.
* **Obsidian**: Offene Markdown-Dateien, aber proprietärer Kern. Die offizielle Synchronisierung erfordert ein laufendes Abo nach Speicherplatz und Vault-Anzahl, während Drittanbieter-Lösungen (iCloud, WebDAV, Git usw.) mühsam und konfliktanfällig sind; durch die Synchronisierung lokaler Dateiverzeichnisse und mobile Hintergrundbeschränkungen erreicht sie kaum das nahtlose, unbemerkbare Sync-Erlebnis cloud-nativer Notiz-Apps (und ein vollständiger Web-Arbeitsbereich fehlt). Das lokale Scannen führt bei tausenden Notizen oder vielen Plugins zu spürbarer Verzögerung bei Kaltstart und Suche; im Vault gespeicherte Anhänge blähen diesen auf, bremsen den mobilen Abgleich aus und hinterlassen verwaiste Dateien. Es fehlt außerdem ein sofort einsatzbereiter Cloud-Remote-MCP, über den geräteübergreifende KI-Agenten jederzeit direkt Notizen lesen und schreiben können. Zudem sorgen die IDE-ähnliche Oberfläche und das Plugin-Ökosystem für eine höhere Einstiegshürde – zu schwerfällig für Nutzer klassischer Cloud-Notizen, die sofort und überall losschreiben wollen.
* **Notion**: Vereint Dokumente, Datenbanken und Team-Zusammenarbeit an einem Ort, ist jedoch vollständig proprietär und fest an die offizielle Cloud gebunden – ohne Möglichkeit zum Self-Hosting. Die cloudabhängige Block-Architektur führt zu schwacher Offline-Unterstützung und trägen Ladezeiten bei langen Seiten oder großen Datenbanken, während kostenpflichtige Tarife und KI-Zusatzabos schnell teuer werden – für persönliche Wissensdatenbanken, die auf Geschwindigkeit, Offline-Zuverlässigkeit und Datenhoheit setzen, ist es schlicht zu schwerfällig (statt schwerer Echtzeit-Team-Wikis konzentriert sich EdgeEver auf schnelle persönliche Wissens-Workflows mit nativen mehrdimensionalen Tabellen und reichhaltigen Notizen).
* **Joplin**: Eine bewährte Open-Source-Notiz-App mit Drei-Spalten-Ansicht, doch Benutzeroberfläche und Editor wirken wie aus dem vergangenen Jahrzehnt – es fehlt an modernem Schliff und Leichtigkeit. Eine schnelle offizielle Synchronisierung (Joplin Cloud) erfordert ein kostenpflichtiges Abonnement. Die kostenlose Synchronisierung über WebDAV oder Cloud-Speicher fragt Dateien einzeln nacheinander ab, was auf Mobilgeräten mit wachsender Notiz- und Anhangsanzahl träge wird. Ein eigener Joplin Server erfordert zudem die Wartung eines eigenen Servers ohne kostenlose Serverless-Alternative. Zudem fehlen ein vollwertiger Web-Arbeitsbereich im Browser und native KI-Agenten-Funktionen (MCP/ACP).
* **Memos & Stream-Notizen**: Minimalistisch und übersichtlich, aber das Layout im Social-Media-Timeline-Stil unterscheidet sich grundlegend von der strukturierten Produktivität des klassischen Drei-Spalten-Workflows.
* **SiYuan**: Leistungsstark und selbst hostbar, doch seine UI-Interaktion ähnelt eher komplexen Wissensdatenbanken im Stil von Obsidian als dem intuitiven Drei-Spalten-Erlebnis klassischer kommerzieller Cloud-Notiz-Apps, und seine granulare Block-Architektur sorgt beim schnellen täglichen Erfassen und flüssigen Schreiben längerer Texte ebenfalls für eine spürbare kognitive Belastung. Zudem fehlt ihm eine echte, kostenlose Serverless-Bereitstellungsoption, und die geräteübergreifende Synchronisierung erfordert entweder offizielle kostenpflichtige Abonnements oder einen Aufpreis zur Freischaltung von S3/WebDAV-Synchronisierungsfunktionen mit eigenem Speicher.
* **AFFiNE**: Durch die Verbindung von Dokumenten und endlosen Whiteboards ist AFFiNE der schwere Flugzeugträger der Open-Source-Welt – im Alltag wünschen sich die meisten jedoch einen wendigen, spritkostenfreien Elektroroller, der sofort startklar ist. Ähnlich wie das oben genannte SiYuan bringt es im täglichen Einsatz spürbaren Ballast mit, und das Whiteboard-Format erschwert reine Markdown-Portabilität; bei der Synchronisierung begrenzt die kostenlose Cloud Speicherplatz, Dateigröße und Verlauf (Erweiterungen erfordern ein Abo), während Self-Hosting einen Multi-Service-Stack wie PostgreSQL und Redis voraussetzt.

**EdgeEver schließt diese Lücke**: Der gesamte Stack ist quelloffen und bietet eine wahrhaft **nahtlose, latenzarme Sofort-Cloud-Synchronisierung über alle Geräte hinweg** bei voller Self-Hosting-Freiheit. Es behält das vertraute Drei-Spalten-Layout bei, läuft selbst bei über 10.000 Notizen butterweich und leichtgewichtig und bringt native KI-Agenten mit – bei null Serverkosten.

<a id="clients-und-erweiterung"></a>
## Plattformübergreifende Clients & Browser-Erweiterung

### Client-Downloads

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/macos.svg" alt="EdgeEver für macOS herunterladen" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="EdgeEver für Windows herunterladen" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/tux.svg" alt="EdgeEver Linux x86_64 AppImage Vorschauversion herunterladen" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile"><img src="../../assets/readme/platforms/google-play.svg" alt="EdgeEver für Android bei Google Play herunterladen" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/us/app/edgeever/id6792625631"><img src="../../assets/readme/platforms/app-store.svg" alt="EdgeEver für iOS im App Store herunterladen" width="40" height="40" /></a>
</p>

> Die iOS-App erfordert eine Apple-ID von außerhalb des chinesischen Festlands.

### Web Clipper Browser-Erweiterung

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="EdgeEver Web Clipper für Google Chrome installieren" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="EdgeEver Web Clipper für Microsoft Edge installieren" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="EdgeEver Web Clipper für Firefox installieren" width="36" height="36" /></a>
</p>

- Sauberes Markdown aus Web-Artikeln extrahieren, markierten Text und Bilder speichern oder frei gewählte Webseiten-Bereiche direkt in deine selbst gehostete Instanz clippen – Zielnotizbuch und Tags lassen sich nach dem Speichern direkt im Popup anpassen.
- Tiefgreifendes, strukturiertes Clipping für über 20 Plattformen: soziale Netzwerke (X, Xiaohongshu, Instagram, WeChat, Jike, Douban, Threads, Bluesky), Communitys & Foren (Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard-Foren, Figma Forum, Shopify Community, V2EX, Hacker News, Medium, Substack, Juejin, SSPAI), Cloud-Dokumente (Feishu / Lark) sowie Medien/Podcasts (Bilibili, YouTube, Xiaoyuzhou).

<a id="features"></a>
## Funktionsmatrix & Möglichkeiten

Ein All-in-One-Arbeitsbereich, der Inspiration, tiefgründiges Erstellen und Wissensaufbau nahtlos verbindet (👉 **[Entdecke 20 Schritt-für-Schritt-Praxisbeispiele mit Screenshots](../best-practices.md)**):

<p align="center">
  <img src="../../assets/readme/edgeever-table-hero-en.png" alt="EdgeEver Vorschau der mehrdimensionalen Tabelle" width="800" />
  <br />
  <sub><em>Direkt mit der nativen mehrdimensionalen Tabelle von EdgeEver erstellt: 6 Ansichten (Tabelle, Galerie, Board, Liste, Kalender, Diagramm), Formeln &amp; Automatisierungen, Zeilennotizen und öffentliche Formulare ohne Login — ideal für Projekttracking, Redaktionspläne, CRM und persönliche Datenbanken.</em></sub>
</p>

| Modul | Kernfunktionen & Möglichkeiten |
| :--- | :--- |
| **Schreiben, Ordnen & Suchen** | • **Immersiver Dual-Mode-Editor**: Anpassbarer 3-Spalten-Arbeitsbereich, Seitenbreiten-Presets & Zoom im Fokusmodus sowie Mehrfenster-Notizbearbeitung am Desktop; sofortiges Umschalten zwischen WYSIWYG und Markdown, integrierte Vorlagengalerie, mathematische & chemische Formeln, einklappbare Codeblöcke, Verbinden/Teilen von Tabellenzellen sowie direktes Einfügen von Excel-/WPS-Tabellen, Regex-Suchen & -Ersetzen, gespeicherte Gliederungsfaltung und Versionshistorie<br>• **Eingebettete Rich-Media-Blöcke & individuelle Typografie**: Excalidraw-Whiteboard-Blöcke, externe Lesezeichenkarten, interne Notiz-Referenzkarten mit Überschriftenankern & Gültigkeitsprüfung sowie Bilibili-/YouTube-/Direktvideo-Wiedergabe direkt in Notizen einbetten; Cover, Kapitelnavigation, Farbpaletten, Polaroid-Rahmen und Abstände pro Notizbuch oder Notiz anpassen<br>• **Unbegrenzte Hierarchie & intelligente Suche**: Beliebig tiefe Ordnerbäume, Tags, Standard-Startnotizbuch, kontospezifisches Ausblenden von Notizbüchern unter „Alle Notizen“, Drag-and-Drop-Sortierung, stapelweises Zusammenführen/Verschieben und Workspace-URL-Sync, kombiniert mit chinesischer Wortsegmentierung, fehlertoleranter Volltextsuche auf Server und Offline-Spiegeln samt Verlaufsfiltern<br>• **Große Anhänge & natives Bearbeiten mit Rückspeichern**: Inline-Vorschau für PDF & Word, native In-App-Videowiedergabe auf Mobilgeräten samt QuickLook / Öffnen in externen Apps, stapelweises Bereinigen von Anhängen und automatisches Rückspeichern beim Bearbeiten in nativen Desktop-Apps; intelligente Client-Bildkomprimierung (erhält die Schärfe langer Screenshots) und wiederaufnehmbare 5-MiB-Multipart-Uploads bis 1 GiB |
| **Multimodale Notizen & Visualisierung** | • **Mehrdimensionale KI-Tabellen, Formeln, Automatisierung & öffentliche Formulare**: Prompt-zu-Datenbank mit **6 integrierten Ansichten (Tabelle, Kanban, Kalender, Galerie, Liste und Diagramm)**; unterstützt Formelfelder, Automatisierungsregeln, zeilenweise Eigenschaftshistorie, Zeilennotizen (eigenständige Langform-Notizen pro Datensatz), Gruppierung, Spaltenauswertungen, Mehrfachauswahl-Stapelaktionen, Detail-Drawer, farbige Auswahl-Optionen, CSV-/XLSX-Import & -Export, native mobile Tabellenansichten sowie login-freie Erfassungsformulare per Klick<br>• **Native Whiteboards & Inline-Zeichenblöcke (Excalidraw)**: Eigenständige Endlos-Whiteboard-Notizen oder direkt in normale Dokumente eingebettete Whiteboard-Blöcke mit automatischer Speicherung und Export als PNG, SVG und `.excalidraw`<br>• **KI-Mindmaps & Architekturdiagramme**: Interaktive Mindmaps (inkl. Knotenbilder mit proportionaler Skalierung und Zoom-Vorschau) sowie Live-Mermaid-Diagramme (Fluss-, Sequenz- und Architekturdiagramme) mit dialogbasierter KI-Generierung<br>• **KI-Infografiken & Canvas-Plakatnotizen**: Dialogbasierte 1-Klick-Erstellung von Zeitachsen, Vergleichsmatrizen und Quadrantendiagrammen sowie native Canvas-Plakatnotizen – per Doppelklick Cover und visuelle Social-Cards gestalten |
| **Omnichannel-Erfassung, Konnektoren & Migration** | • **Browser-Clipping & 20+ Plattform-Parser**: Saubere Artikel extrahieren, Text-/Bildauswahlen oder Webseitenbereiche clippen und Notizbuch/Tags nach dem Speichern anpassen; spezialisierte Parser für WeChat, Xiaohongshu, X, Instagram, Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard-Foren, Figma Forum, Shopify Community, Feishu Docs, Bilibili, YouTube u. v. m.<br>• **Offenes Protokoll für externe Konnektoren (`@edgeever/connectors`)**: Offener Konnektor-Vertrag, verschlüsselte Zugangsdaten, bidirektionale Sync-Regeln, Konfliktschutz, Quellen-Badges und geplante Desktop-Ausführung – bereit für eigene Provider oder offizielle Konnektor-Pakete<br>• **Mobiles Teilen, Desktop-Screenshot & WeChat-Archivierung**: Fotos, WeChat-Artikel und WeChat-Bildbeiträge über das mobile Teilen-Menü speichern; Bildschirmbereiche am Desktop per globalem Shortcut erfassen; zusammengeführte WeChat-Chats mit einem Klick samt Zeitstempeln, Zitaten und Medien importieren<br>• **1-Klick-Migration von Drittanbietern, Word & Tabellenkalkulationen**: Nativer GUI-Import für Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, Markdown-Ordner, Word-Dokumente (`.docx`) sowie CSV-/XLSX-Arbeitsblätter (als mehrdimensionale Tabellen) samt Hierarchien und Anhängen |
| **Layout-Verteilung & Wissens-Publishing** | • **Eigenständige Wissensdatenbank-Websites & interne Freigabe**: Ganze Notizbücher mit einem Klick als statische Websites mit Ordnerbaum-Navigation, zeitbasierter Kapitelsortierung und optionalem Passwortschutz veröffentlichen; einzelne Notizen oder ganze Notizbücher innerhalb derselben Instanz schreibgeschützt mit anderen Konten teilen<br>• **Einzelnotiz-Freigabelinks**: Einzelne Notizen mit eigener Kurz-URL, Passwort, Ablaufdatum, Aufrufzähler, Breitbild-Lesemodus, faltbarer Gliederung, QR-Code-Download und Raw-Markdown-Link teilen<br>• **Als Rich Text kopieren**: Behält Formatierung und Bilder bei, um sie direkt in WeChat, Substack, Medium, Blogs und andere Editoren einzufügen<br>• **Langbild- & Multi-Format-Export**: Kuratierte Langbild-Themes und Monogramm-Avatare; Export als hochauflösende Bilder, Code-Karten, MD, HTML, PDF oder XLSX |
| **KI & Agenten-Kollaboration** | • **Begleitender KI-Assistent & BYOK**: Seitenleisten-KI für Zusammenfassungen, Korrekturlesen, Übersetzungen und mehrteilige Langtext-Fortsetzungen; geführte Einrichtung für OpenAI, Anthropic, Gemini und eigene Endpunkte samt verschlüsselten benutzerdefinierten Headern und Output-Budget-Steuerung<br>• **Native Agenten-Protokolle (MCP & ACP)**: Integriertes Remote MCP (globale Rechte oder Notizbuch-Whitelist, vollständiges Lesen/Schreiben von Markdown sowie Tabellen-Ansichten/-Formeln/-Automatisierungen, vorab signierte Anhang-Uploads & -Downloads, Infografiken/Diagramme/Poster und Verwaltung externer Konnektoren); Desktop-ACP verbindet sich direkt mit Codex, Claude Code, Antigravity, OpenCode, OpenClaw, DeepSeek Harness, CodeBuddy, WorkBuddy, Hermes Agent, Grok Build und pi agent inkl. Auswahl von Modell und Denkintensität in der Seitenleiste<br>• **Integrierte Sprachaufnahme & Medien-Transkription**: Direkte Audioaufnahme im Web und am Desktop mit optionaler Auto-Transkription; clientseitige Audio-/Video-Spurextraktion und Segment-Transkription sowie Wiedergabegeschwindigkeit im integrierten Audioplayer |
| **Plugins & tiefgehende Anpassung** | • **Offizieller Plugin-Marktplatz & Auto-Sync**: Integrierter offizieller Plugin-Marktplatz (mit Suche, Sortierung und Community-Open-Source-Einreichungen) sowie 1-Klick-Installation über GitHub oder Manifest-URL; installierte Plugins und ihr Aktivierungsstatus werden automatisch über den Arbeitsbereich zwischen Web und Desktop synchronisiert (inkl. offizieller Plugins wie `EdgeEver Tasks` und `EdgeEver AI Memory`)<br>• **Umfassende Plugin-API (`@edgeever/plugin-api`)**: Programmatischer Zugriff auf Notizen, Vorlagen, Anhänge, notizübergreifende Aufgabenabfragen, Editor-Aktionen & Embeds, Seitenleisten-Navigation/Panels/Benachrichtigungen, globale Befehle, integrierte KI (am Desktop an lokale ACP-Agenten routbar) und geplante Desktop-Aufgaben<br>• **No-Code-Themes**: Deklarative JSON-Theme-Pakete zur Anpassung von UI und Rich-Text-Codeblöcken (über Desktop-Fenster synchronisiert) |
| **Multi-Geräte-Sync & Self-Hosting-Basis** | • **Plattformübergreifender Sofort-Sync, Offline-First & 9 UI-Sprachen**: Offizielle Apps für Web, macOS, Windows, Linux, iOS und Android ohne Gerätelimits und mit 9 Oberflächensprachen auf allen Plattformen; Mobil-Apps bieten `/`-Slash-Menü, Dokumentgliederung, wischbaren Notizbuch-Drawer, Tippen-zum-Bearbeiten und native Tabellenansichten; flüssiges Offline-Schreiben mit inkrementeller Synchronisierung auf SQLite-Basis sowie verlustfreiem ZIP-Import & -Export<br>• **Kostenloses Serverless & Docker-Self-Hosting**: 100 % kostenlos im Cloudflare-Free-Tarif (~150.000 kurze Notizen & ~50.000 Bilder) oder mit derselben Codebasis per 1-Klick-Docker-Deployment auf eigenem VPS / NAS<br>• **Speichererweiterung & Bildhosting**: S3-kompatibler Objektspeicher (OSS) pro Instanz; direkter Upload über PicGo / PicList am Desktop sowie CloudFlare ImgBed im Web und am Desktop<br>• **Automatisches Desktop-Backup & Enterprise-Sicherheit**: Zeitgesteuerte lokale Sicherungen (Mehrfach-Snapshots, optionale `.edgeever.enc`-Verschlüsselung und WebDAV-Sync für dreifache Absicherung aus Lokal + Server + Offsite); Multi-Account-Isolation mit interner schreibgeschützter Freigabe, Brute-Force-Schutz, TOTP-2FA und Sitzungsverwaltung |

## Mehr als Notizen

Über persönliche Notizen und Wissensmanagement hinaus lässt sich EdgeEver bedarfsgerecht erweitern zu:

- **KI-automatisierte Content-Basis**: Verbinde natives MCP / ACP, externe Konnektoren, zeitgesteuerte Plugins und vielseitige Notizformate zu einem durchgängigen Workflow von der Materialsammlung über Generierung und Prüfung bis zur Ein-Klick-Veröffentlichung.
- **Maßgeschneiderte Business-Workbench**: Kombiniere per Plugin eigene Seitenleisten und Workspace-Flächen frei mit Dashboards, mehrdimensionalen Tabellen und nativen Dokumenten – etwa für Projektmanagement, schlankes CRM oder Operations (ohne Plugin völlig aufgeräumt).

<a id="bereitstellung"></a>
## Erste Schritte

Offizielle Cloud und Self-Hosting bieten **exakt denselben Funktionsumfang**, inklusive verlustfreiem Export und Wechsel in beide Richtungen.

- **☁️ Offizielle Hosted Cloud (Ideal für den sofortigen Start ohne Einrichtung)**  
  Keine Lust auf Cloudflare-Einrichtung, Karte hinterlegen für R2, eigene Domain oder Pflege von VPS / NAS? Melde dich an und schreibe sofort los – mit 10 GB (Pro) / 50 GB (Ultra) Speicher, isolierter Freigabe-Domain und verwalteten Cloud-Wiederherstellungs-Backups (**Daten zahlender Nutzer werden nach Ablauf niemals automatisch gelöscht**).  
  Mit dauerhaftem Free-Tarif; Neujahrs-Frühbucherrabatt 25 % (bis 15.01.2027) ab **$36/Jahr** (**Einmal-Jahrespass ohne automatische Verlängerung**, 14 Tage Geld-zurück-Garantie) – und der direkteste Weg, die langfristige Open-Source-Entwicklung zu tragen.  
  👉 **[Kostenlos starten →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [Preise ansehen](https://edgeever.org/en/pricing/?ref=gh-readme-deploy)

- **🛠️ Open-Source-Self-Hosting (Ideal, wenn du bereits eigene Infrastruktur betreibst)**  
  Schon vertraut mit Cloudflare + eigener Domain oder hast bereits einen VPS / NAS? Folge der Anleitung unten, um in wenigen Minuten zu starten und alle Daten auf deiner eigenen Infrastruktur zu behalten.

Cloudflare ist die empfohlene Bereitstellungsmethode ohne eigenen Server. Docker steht für Nutzer bereit, die einen VPS, ein NAS oder einen Heimserver bevorzugen.

Wähle für Cloudflare eine der beiden folgenden Online-Bereitstellungsoptionen:

### Option A: Bereitstellung mit einem KI-Agenten (empfohlen)

Kopiere den folgenden Prompt direkt in einen KI-Agenten (z. B. Codex, Claude Code, DeepSeek Harness, WorkBuddy, Antigravity usw.). Falls während der Ausführung Zugriff auf GitHub oder Cloudflare erforderlich ist, überprüfe die angeforderten Berechtigungen und folge den Anweisungen zur Autorisierung.

```text
Stelle EdgeEver vollständig über GitHub und Cloudflare bereit:
1. Forke https://github.com/tianma-if/edgeever.
2. Erstelle D1 `edgeever` und R2 `edgeever-resources` in Cloudflare.
3. Wähle in Workers & Pages „Start with Hello World!“, um einen Platzhalter-Worker namens
   `edgeever` zu erstellen und bereitzustellen. Verbinde noch kein Git-Repository.
4. Trage das vom Nutzer gewählte Passwort als Runtime-Secret `EDGE_EVER_AUTH_PASSWORD`
   unter Settings → Variables and Secrets ein und stelle das Secret bereit (vorzugsweise mindestens
   32 Zeichen). Der Benutzername lautet standardmäßig `admin`.
5. Öffne erst nach der Bereitstellung des Secrets Settings → Builds → Connect dieses Workers
   und verbinde den Branch `main` des Forks.
6. Wähle oder erstelle unter Settings → Builds → API token dieses Workers das für die Bereitstellung verwendete Cloudflare-API-Token mit Lese-/Schreibberechtigung für D1 im Zielkonto.
7. Öffne im GitHub-Repository des Forks Actions → Update deployed EdgeEver, aktiviere den Workflow bei Aufforderung und wähle Run workflow auf `main`. Nachdem in Cloudflare bestätigt wurde, dass der entsprechende Build erfolgreich war und die Bereitstellung abgeschlossen ist, prüfe `/api/health` und `/api/openapi.json` und melde dich anschließend mit dem Administrator-Benutzernamen und Passwort an.
   Dieser Workflow synchronisiert zukünftige stabile Releases und Fehlerbehebungen automatisch.
```

> Detaillierte Anforderungen: [Cloudflare-Bereitstellung mit KI-Agenten](../agent-deploy-cloudflare.md).

### Option B: Manuelle Online-Bereitstellung

<details>
<summary>📖 Klicken zum Ausklappen: 7-Schritte-Web-Anleitung zur manuellen Bereitstellung</summary>

Führe die folgenden 7 Schritte im Webbrowser exakt in dieser Reihenfolge durch:

1. **Repository forken**: Klicke oben rechts auf GitHub auf **Fork**, um EdgeEver in dein persönliches Konto zu forken (gib gern auch einen **Star**, damit du das offizielle Repository für künftige Updates leicht wiederfindest).
2. **Cloudflare-Ressourcen erstellen**: Erstelle D1 `edgeever` und R2 `edgeever-resources`.
3. **Worker erstellen**: Wähle in Cloudflare Workers & Pages Create application → Start with Hello World!, um einen Platzhalter-Worker namens `edgeever` zu erstellen und bereitzustellen. Verbinde noch kein Git-Repository.
4. **Administrator-Passwort festlegen**: Füge unter Settings → Variables and Secrets des Workers `EDGE_EVER_AUTH_PASSWORD` als Typ Secret hinzu und klicke auf Deploy. Der Wert ist dein frei gewähltes Anmeldekennwort, vorzugsweise mindestens 32 Zeichen lang. Schließe dies ab, bevor du den Fork verbindest.
5. **Fork verbinden**: Wähle in Settings → Builds → Connect des bestehenden Workers den Fork und den Produktionsbranch `main` aus.
6. **Bereitstellungsberechtigungen konfigurieren**: Wähle oder erstelle unter Settings → Builds → API token dieses Workers das Cloudflare-API-Token für die Bereitstellung mit Lese-/Schreibberechtigung für D1 im Zielkonto.
7. **Bauen & Verifizieren**: Öffne im GitHub-Repository des Forks Actions → Update deployed EdgeEver, aktiviere den Workflow bei Aufforderung und wähle Run workflow auf `main`. Nachdem in Cloudflare bestätigt wurde, dass der Build erfolgreich durchgelaufen und die Bereitstellung abgeschlossen ist, stelle sicher, dass `/api/health` den Status `200` zurückgibt, und überprüfe die Anmeldung. Dieser Workflow synchronisiert künftige stabile Releases und Fixes automatisch.

> 📖 Die vollständige Schritt-für-Schritt-Anleitung und alle Konfigurationsdetails findest du im [Online-Bereitstellungsleitfaden](../deploy-cloudflare-button.md).

</details>

<details>
<summary>📌 Hinweise zur Cloudflare-Bereitstellung anzeigen (Eigene Domain & kostenloses R2-Kontingent)</summary>

> **Eigene Domain & Zugriff**: Nach der Bereitstellung kannst du direkt die von Cloudflare zugewiesene Standard-Domain `*.workers.dev` nutzen oder in den Worker-Einstellungen unter **Settings → Domains & Routes** eine eigene Domain einbinden.
>
> **Cloudflare R2-Aktivierung**: Obwohl Cloudflare R2 ein großzügiges [kostenloses Speicherkontingent](https://developers.cloudflare.com/r2/pricing/#free-tier) bietet, innerhalb dessen typische Notiz-Workloads vollständig verbleiben, musst du zunächst ein R2-Abonnement aktivieren und eine Zahlungsmethode hinterlegen. Empfohlen werden **Visa / Mastercard** (mit freigeschalteten internationalen Online-Zahlungen) oder **PayPal** (siehe [unterstützte Zahlungsmethoden von Cloudflare](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods)).

</details>

### Option C: Docker auf einem VPS oder NAS

Docker führt exakt dasselbe Frontend, dieselben API-Routen, Dienste, Authentifizierungen, MCP-Implementierungen und Datenbankmigrationen wie Cloudflare aus. Der Container verwendet SQLite mit lokalen Dateien oder S3-kompatiblem Anhangsspeicher und unterstützt `amd64` und `arm64`. Siehe [EdgeEver mit Docker bereitstellen](../deploy-docker.md) und [Self-Hosting- und Docker-Architektur](../self-hosting-architecture.md).

Verwende das auf GitHub gehostete Installationsskript und das offizielle GHCR-Image:

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

Der Befehl lädt das neueste Image herunter, generiert ein Administrator-Passwort und startet EdgeEver via Docker Compose.

Informationen zur manuellen Bereitstellung und Konfiguration findest du im [Docker-Bereitstellungsleitfaden](../deploy-docker.md).

Nach der Installation laufen Updates standardmäßig täglich automatisch. Um manuell zu aktualisieren, führe `~/edgeever/update.sh` auf dem Server aus.

---

## Erweiterte Konfiguration & Verwaltung

### Datensicherung, Export & Migration

Ob für regelmäßige Datensicherungen, die nahtlose Migration zwischen Instanzen oder den Wechsel von bestehenden Notizplattformen – EdgeEver bietet zuverlässige und vollständige Datenmobilität:

- **Natives EdgeEver-Backup & Wiederherstellung**: Navigiere in der App zu **Profil** -> **Import und Export**, um jederzeit ein EdgeEver-ZIP-Archiv zu exportieren oder zu importieren. Das entpackte Verzeichnis `notes/` enthält saubere Markdown-Klartextdateien und Anhänge zur lokalen Archivierung oder zum direkten Lesen, während interne strukturierte Metadaten eine verlustfreie vollständige Wiederherstellung auf anderen EdgeEver-Instanzen ermöglichen. Beim Import bleiben bestehende, nicht betroffene Daten auf der Zielinstanz erhalten und Datensätze mit übereinstimmenden IDs werden automatisch aktualisiert.
- **Zeitgesteuertes Desktop-Backup & Offsite-Kopie**: Unter **Backup & Import** in der Desktop-App lassen sich automatische lokale Sicherungen (wöchentlich oder monatlich) mit eigenem Zielordner und konfigurierbarer Aufbewahrungsanzahl aktivieren. Bei Änderungen wird automatisch ein Standard-ZIP- oder verschlüsseltes `.edgeever.enc`-Archiv erstellt und auf Wunsch nach jedem lokalen Lauf automatisch per WebDAV auf ein NAS oder kompatiblen Speicher hochgeladen.
- **Reibungslose Migration von Drittanbieter-Apps, Word & Tabellenkalkulationen**: Ob beim 1-Klick-Import über die native grafische Benutzeroberfläche (mit Unterstützung für vollständige Notizen, Hierarchien und Anhänge aus Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, allgemeinen Markdown-Dateien/-Ordnern, Word-Dokumenten (`.docx`) sowie CSV-/XLSX-Arbeitsblättern als mehrdimensionale Tabellennotizen) oder bei der Migration von Memos und anderen Plattformen via KI-Agent & MCP – EdgeEver bietet nahtlose, verifizierte Datenmobilität. Siehe den [Migrationsleitfaden für Notizen von Drittanbietern](../note-migration-guide.en-US.md).

### KI- & MCP-Protokoll-Integration

Erstelle ein API-Token unter **Profil** -> **API / MCP** (mit globalen Lese-/Schreibrechten oder feingranularer Notizbuch-Whitelist) und kopiere die Remote-MCP-Konfiguration mit einem Klick, damit KI-Agenten wie Claude Code, Codex, OpenCode, DeepSeek Harness und Antigravity deine Wissensbasis innerhalb der gewährten Berechtigungen sicher verwalten können. EdgeEver unterstützt vollständige CRUD-Operationen für Textnotizen (Markdown-orientiertes Lesen/Schreiben mit vorab signierten atomaren Anhang-Uploads sowie Lesen/Herunterladen von Ressourcen), mehrdimensionale Tabellennotizen (inkl. Ansichten, Formeln und Automatisierungsregeln), visuelle Diagramm-Notizen (Mindmaps, Flussdiagramme und Architekturdiagramme), Infografik-Notizen und native Plakat-Notizen. Agenten können zudem Notizbuch-Hierarchien, Tags, Anhänge, die Versionshistorie, Notizvorlagen, KI-Instruktionen sowie externe Konnektoren wie Notion und Feishu Docs verwalten.

Einrichtung der Clients, Zugriffsstufen der Tokens, Fehlerbehebung und empfohlene Regeln für Agenten beschreibt [Using EdgeEver with MCP clients](../mcp-guide.md) (auf Englisch).

> 💡 **Inspiration:**
> Mache KI zu deinem echten Wissensorchestrator und kreativen Co-Piloten – verwandle Konzepte augenblicklich in interaktive Mindmaps, Flussdiagramme, Architekturdiagramme und strukturierte Tabellen, während du deinen KI-Agenten privaten Kontext bereitstellst. In Kombination mit den leistungsstarken Rich-Text-Bearbeitungsfunktionen und der eleganten Typografie von EdgeEver werden KI-unterstützte Inhalte zu ansprechend strukturierten, verfeinerten und publikationsreifen Wissenswerten.

### Multi-Account-Anmeldung, interne Freigabe & Speicherverwaltung

Einmal bereitgestellt, unterstützt eine einzelne Instanz die Anmeldung mehrerer Konten sowie schreibgeschützte Freigaben zwischen Mitgliedern.

Der Administrator der Instanz kann unter **Profil** -> **Benutzerkonten** Mitgliedskonten erstellen, deaktivieren, dauerhaft löschen oder zurücksetzen. Jedes Mitglied erhält standardmäßig einen vollständig isolierten persönlichen Arbeitsbereich (Notizbücher, Notizen, Anhänge, Papierkorb, Import/Export und MCP-Tokens) und kann einzelne Notizen oder ganze Notizbücher schreibgeschützt mit anderen Mitgliedern derselben Instanz teilen (abrufbar unter **Mit mir geteilt**). Ein intuitives Speicher-Dashboard bietet Echtzeit-Einblick in den Anhangsspeicher der gesamten Instanz sowie der einzelnen Konten.

### Speichererweiterung & Drittanbieter-Bilderhosting

- **OSS-Objektspeicher**: Binde S3-kompatiblen Objektspeicher an deine Instanz an, um den Speicherplatz für Anhänge flexibel zu erweitern.
- **PicGo / PicList**: Die Desktop-App unterstützt das Hochladen von Bildern über einen lokalen oder entfernten PicGo- / PicList-Dienst zu Drittanbieter- oder selbst gehosteten Bildhostern.
- **CloudFlare ImgBed**: Sowohl die Desktop- als auch die Web-App unterstützen den direkten Bilder-Upload zu einer selbst gehosteten [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed)-Instanz.

### Plugins und Themes

Die Web- und Desktop-Apps bieten einen integrierten offiziellen Plugin-Marktplatz (mit Suche, Sortierung und 1-Klick-GitHub-PR-Einreichung für Open-Source-Community-Erweiterungen) sowie 1-Klick-Installation über GitHub oder eine Manifest-URL; installierte Plugins, Themes und ihr Aktivierungsstatus werden automatisch über deinen Arbeitsbereich zwischen Web und Desktop synchronisiert (inkl. offizieller Plugins wie `EdgeEver Tasks` und `EdgeEver AI Memory`). Entwickler können Seitenleiste, Editor, Aufgabenabfragen und KI-Funktionen (am Desktop an lokale ACP-Agenten routbar) über `@edgeever/plugin-api` erweitern oder deklarative JSON-Theme-Pakete erstellen; siehe den [Plugin-Entwicklungsleitfaden](../plugin-development.md) und die [Richtlinien für Marktplatz-Einreichungen](../plugin-marketplace-policy.md).

---

## Entwickler-Leitfaden & Mitwirken

### Schnellstart

```sh
bun install
bun run dev
```

In der lokalen Entwicklungsumgebung erfolgt die Anmeldung automatisch; frische Datenbanken verwenden `owner` / `edgeever-local-dev`. Melde dich ab, um den Anmeldebildschirm zu testen.

### Architektur & Tech-Stack

#### Tech-Stack

- Bun-Workspace-Monorepo mit Web, API, plattformübergreifenden Clients, offizieller Website, Konnektoren und Plugin-API-Paketen.
- Frontend: Vite, React, React Router, TanStack Query, Tailwind CSS, shadcn/ui und Radix UI.
- Editor: TipTap / ProseMirror mit Markdown-Unterstützung.
- Android-App: Expo + React Native in `apps/mobile`, mit lokalem SQLite-Speicher und inkrementeller Synchronisierung.
- iOS-App: Natives SwiftUI in `apps/ios` (iOS 17+), mit gebündeltem TipTap-EditorBundle, lokalem GRDB-Spiegel/Outbox und an Android angepasster UI-Shell.
- Native Desktop-App: Electron + Rust-Sidecar kombiniert ein konsistentes plattformübergreifendes Erlebnis mit hochperformanten lokalen Datendiensten; SQLite ermöglicht Offline-Bearbeitung, inkrementelle Synchronisierung bei Wiederverbindung und lokale Backups.
- Web Clipper: Manifest V3, Mozilla Readability und Turndown für Chrome, Microsoft Edge und Firefox.
- Backend: Eine einheitliche Hono/Zod-Geschäftsanwendung mit REST-API und Remote-MCP; Cloudflare nutzt Workers/D1/R2, während Docker Bun/SQLite/lokale Dateien oder S3 verwendet.
- Offizielle Website: Statische Astro-Website in `apps/site`, unabhängig auf Cloudflare Pages bereitstellbar.

#### Projektstruktur

<details>
<summary>📁 Ausklappen: Monorepo-Projektstruktur anzeigen</summary>

```text
apps/web          Vite + React Frontend, Offline-Entwürfe und Synchronisierungs-Warteschlange
apps/extension    Chrome/Edge/Firefox Manifest V3 Web Clipper
apps/api          Cloudflare Worker + Hono API, MCP-Endpunkt
apps/mobile       Expo + React Native Android-App
apps/ios          Native SwiftUI iOS-App (TipTap EditorBundle, GRDB)
apps/desktop      Electron Desktop-Shell, Preload-Bridge und natives Packaging
apps/site         Offizielle Astro-Website, unabhängig bereitstellbar
packages/client   Gemeinsamer API-Client für Web- und mobile Apps
packages/connectors
                  Offene Verträge für externe Konnektoren, Registry und Test-Suite
packages/image-host
                  Upload-Adapter für externe Bildhoster (CloudFlare ImgBed usw.)
packages/plugin-api
                  API-Verträge und Manifest-Hilfsfunktionen für Plugin- und Theme-Entwicklung
packages/public-network
                  Sicherheitsprüfung und Richtlinien-Helfer für öffentliche Netzwerkanfragen
packages/shared   Gemeinsame Typen, Zod-Schemas, i18n-Kataloge, Bildkomprimierung und TipTap-/Markdown-Konvertierung
packages/wrangler Workspace-Wrapper für die Cloudflare Wrangler CLI
crates/desktop-sidecar
                  Rust-Sidecar für lokales SQLite, Offline-Daten, Backups und Ressourcen
scripts           Wrangler-Wrapper, Passwort-Hash, CLI, MCP-stdio-Bridge, Evernote-ENEX-Import
migrations        Gemeinsame Append-Only D1/SQLite-Datenbankmigrationen
docs              Architektur-, Migrations- und Bereitstellungsdokumentation
.github/workflows CI für Web, Mobile, iOS, Desktop-Packaging, Bereitstellung und Releases
wrangler.toml     Cloudflare Workers, Assets, D1, R2 Konfiguration
```

</details>

#### Datenspeichermodell

EdgeEver speichert Notizinhalte gleichzeitig in drei Formaten, um Bearbeitungsleistung, offene Portabilität und Volltextsuchgeschwindigkeit in Einklang zu bringen:

```text
content_json      TipTap/ProseMirror-Dokument, maßgebliche Quelle für den Editor
content_markdown  Format für API, Agenten, Export und Interoperabilität im externen Ökosystem
content_text      Format für Volltextsuche, Zusammenfassungserstellung und Indizierung
```

### Kernmechanismen & Designentscheidungen

- **Plattformübergreifende unmerkliche Komprimierung & Schärfe bei langen Screenshots**: Um Rechenzeitkontingente auf Serverless-Laufzeitumgebungen wie Cloudflare Workers zu schonen, erfolgt die Bildkomprimierung einheitlich vor dem Upload auf Web-, Desktop-, Android- und iOS-Clients über gemeinsame Regeln in `packages/shared` (Konvertierung von PNG/JPEG/WebP/AVIF nach WebP; reguläre Bilder max. 2560px lange Kante, lange Screenshots und breite Diagramme mit Seitenverhältnis > 2,5 begrenzt auf max. 2048px kurze Kante und 16 MP Gesamtpixel für scharfen Text; Bilder unter 100 KiB werden übersprungen, Originale bleiben erhalten, wenn unskalierte Einsparungen unter 15 % liegen oder die Ausgabe nicht kleiner ist). REST-API- und MCP-Endpunkte speichern clientseitige Binärdaten direkt ohne serverseitige Neucodierung.
- **Offline-First & Synchronisierungs-Timing**: Web- und Desktop-Clients laden Änderungen an Notizen nach 30 Sekunden Inaktivität beim Tippen automatisch hoch und fragen bei sichtbarem Fenster alle 5 Minuten nach Remote-Änderungen. Das erneute Fokussieren des Fensters und manuelle Aktualisierungen lösen eine sofortige Synchronisierung aus. Konfigurierbar über `DEFERRED_MEMO_SYNC_DELAY_MS` und `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS` in [`apps/web/src/lib/workspace-refresh.ts`](../../apps/web/src/lib/workspace-refresh.ts).

### Code beisteuern

Beiträge aus der Community sind herzlich willkommen! Bitte beachte dabei folgende Richtlinien:

- Bitte lies den [Leitfaden für Beiträge](../../CONTRIBUTING.md), bevor du Code einreichst.
- **Isolierung der Bereitstellung**: Wenn dein GitHub-Fork auch zur Bereitstellung von EdgeEver verwendet wird, halte dessen `main`-Branch sauber und ausschließlich für Bereitstellungen reserviert. Erstelle für Features/Fixes und Pull Requests einen eigenen Branch ausgehend vom offiziellen `upstream/main`; entwickle nicht direkt auf dem Bereitstellungs-`main` und führe dort kein „Sync fork“ aus.

---

## Community und Feedback

- **Issues & Vorschläge**: Bei Fehlern, Feature-Wünschen und Bereitstellungsfragen erstelle bitte ein Ticket auf [GitHub Issues](https://github.com/tianma-if/edgeever/issues), damit die Community durchsuchbare Lösungen aufbauen kann.

### Telegram-Community

Willkommen in der EdgeEver-Community, die Entwickler und Kreative zusammenbringt, die Vibe Coding und KI erkunden. Tausche dich mit uns über moderne KI-Produktivität und Best Practices für persönliche Wissensdatenbanken aus.

👉 [Der EdgeEver Telegram-Gruppe beitreten](https://t.me/+GvKYnL37feUwOTNl)

## Verwandte Projekte

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) — Ein quelloffener, plattformübergreifender E-Book-Reader desselben Autors mit nativer MCP-Unterstützung, der Leseauszüge und Lesestatistiken automatisch mit EdgeEver synchronisiert.

## Partner-Links

- [LINUX DO](https://linux.do/) — Eine Community zum Austausch über Technologie und Open-Source-Projekte.

<a id="sponsoring--unterstutzung"></a>
## Sponsoring & Unterstützung

**Was, wenn ein reines Herzensprojekt irgendwann ausbrennt und nicht mehr gepflegt wird?**

Die Kernsoftware und Self-Hosting-Funktionen von EdgeEver bleiben **dauerhaft kostenlos und Open Source unter der AGPL-3.0**—ohne bestehende Funktionen zu streichen und mit garantiert verlustfreiem nativen Datenexport. Um die Vollzeitentwicklung über alle Plattformen (Web, macOS, Windows, Linux, iOS, Android) nachhaltig zu finanzieren, bieten wir **[EdgeEver Official Cloud](https://edgeever.org/en/pricing/?ref=gh-readme-sponsor)** für Nutzer an, die nicht selbst hosten möchten (ergänzt durch kommende optionale Creator-Erweiterungen wie Multi-Plattform-Veröffentlichung und kuratierte visuelle sowie Website-Vorlagen).

**Die Nutzung der offiziellen Cloud ist der direkteste Weg, die langfristige Open-Source-Pflege zu unterstützen:**

- **[EdgeEver Official Cloud](https://app.edgeever.app/?ref=gh-readme-sponsor)** — ohne Einrichtung und Wartung, Einmal-Jahrespass ohne automatische Verlängerung
- **[EdgeEver unterstützen](../sponsor.md)** — Freiwillige einmalige Spende über WeChat Pay oder Alipay
- **[Sponsoren & Partner](../partners.md)** — Unterstützung von Infrastruktur, Entwicklerwerkzeugen, Diensten oder Community-Kooperationen

## Danksagungen

- Das Produktdesign der Notizfunktionen von EdgeEver wurde auch von öffentlich zugänglichen Produkterfahrungen ausgereifter Notiz-Tools wie [Evernote](https://evernote.com/) und [Notion](https://www.notion.com/) inspiriert. Die entsprechenden Funktionen wurden von EdgeEver unabhängig konzipiert und implementiert.
- Das Produktdesign von Mindmaps und visuellen Diagramm-Notizen wurde von den öffentlich zugänglichen Produkterfahrungen von [XMind](https://xmind.com/) und [ProcessOn](https://www.processon.com/) inspiriert. Diese Funktionen wurden von EdgeEver unabhängig konzipiert und implementiert.
- Der Arbeitsbereich für Plakatgestaltung in EdgeEver ist inspiriert von [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design) von 向阳乔木 (joeseesun) und übernimmt dessen Vorlagen und Typografie-Engine unter der MIT-Lizenz.
- Die visuellen Themes und die Typografie der Bildkarten zum Teilen von Notizen wurden von [Firefly Card (流光卡片)](https://fireflycard.shushiai.com/) inspiriert. Vielen Dank für die gestalterische Inspiration.
- Das 1-Klick-Veröffentlichen für WeChat und die Typografie der Vorzeigeseiten in EdgeEver sind von [gzh-design-skill](https://github.com/isjiamu/gzh-design-skill) von isjiamu inspiriert. Vielen Dank für das Layout und die gestalterische Inspiration.

## Marken und Markennutzung

Der Name EdgeEver, das Logo und weitere Markenzeichen kennzeichnen das offizielle Projekt. Forks und modifizierte Versionen dürfen darauf hinweisen, dass sie auf EdgeEver basieren, dürfen jedoch keinen offiziellen Status suggerieren oder Nutzer irreführen. Die Open-Source-Lizenz gewährt keine Markenrechte; sonstige Nutzungen bedürfen der vorherigen schriftlichen Genehmigung der Projektbetreuer. Vollständige Richtlinien—einschließlich der Anforderungen bei der Verbreitung modifizierter Clients und Drittanbieter-Integrationen—finden sich in [TRADEMARK.md](../../TRADEMARK.md).

## Haftungsausschluss

EdgeEver ist eine unabhängige Open-Source-Notizanwendung, die von Einzelpersonen und der Community entwickelt und gepflegt wird. Sie ist weder mit der Evernote Corporation oder ihren verbundenen Unternehmen verbunden, noch wird sie von diesen autorisiert, gesponsert oder unterstützt.

EdgeEver ist eine Software für das Self-Hosting. Abgesehen von offiziellen Demo-Instanzen hosten, kontrollieren oder überprüfen die Projektbetreuer keine Nutzerinhalte. Die auf einer Instanz gespeicherten oder angezeigten Inhalte liegen in der Verantwortung der jeweiligen Nutzer oder Betreiber und spiegeln nicht die Ansichten der Maintainer wider.

Plugins und Themes von Drittanbietern und der Community werden eigenständig von ihren jeweiligen Autoren entwickelt und gepflegt und stehen in keiner Verbindung zu EdgeEver oder den Projektbetreuern. Die Aufnahme in das Verzeichnis stellt weder eine offizielle Empfehlung noch eine Garantie dar; die Betreuer übernehmen keine Haftung für Sicherheit, Rechtmäßigkeit oder Nutzungsrisiken—prüfe die Quelle vor der Installation oder Aktivierung selbst.

## Mitwirkende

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
