<div align="center">
  <h1>
    <img src="../../assets/brand/edgeever-icon.svg" alt="Logo EdgeEver" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>Natywna dla AI aplikacja do notatek oraz alternatywa dla Notion/Obsidian/Evernote. Błyskawiczna synchronizacja na wszystkich platformach, bogate notatki (tabele, tablice, mapy myśli, diagramy, plakaty), zewnętrzne konektory, web clipper i MCP. Gotowe od razu do użycia lub we własnym hostingu na Cloudflare i Dockerze.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="Gwiazdki na GitHubie" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="Forki na GitHubie" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="Pobrania plików wydań z GitHuba" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Pobrania obrazu Docker" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="Wyróżnienie HelloGitHub" /></a>
    <a href="#wsparcie-projektu"><img src="https://img.shields.io/badge/Sponsor-EdgeEver-ea4aaa?logo=github-sponsors" alt="Wsparcie projektu" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="../../README.md">English</a> | <a href="README.es.md">Español</a> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a> | <a href="README.ja.md">日本語</a> | <b>Polski</b> | <a href="README.ru.md">Русский</a> | <a href="README.vi.md">Tiếng Việt</a> | <a href="README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 Zacznij za darmo</a></strong> &nbsp;|&nbsp;
    <a href="#wdrożenie">🛠️ Self-hosting</a> &nbsp;|&nbsp;
    <a href="#aplikacje-i-rozszerzenia">📱 Aplikacje i rozszerzenia</a> &nbsp;|&nbsp;
    <a href="../note-migration-guide.en-US.md">📥 Migracja notatek</a> &nbsp;|&nbsp;
    <a href="https://t.me/+GvKYnL37feUwOTNl"><img src="../../assets/readme/community/telegram.svg" alt="Telegram" width="16" height="16" align="absmiddle" /> Telegram</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="../../assets/readme/edgeever-hero-v8-en.png" alt="Podgląd przestrzeni roboczej EdgeEver — Zacznij za darmo" width="800" />
    </a>
  </p>
</div>

EdgeEver to nowoczesna, otwartoźródłowa przestrzeń do notatek i zarządzania wiedzą. Zachowuje wygodę klasycznego, wysoce efektywnego układu trzech paneli (drzewo katalogów · lista notatek · edytor), a jednocześnie daje kontrolę nad danymi i bezpośrednią współpracę z agentami AI.

> [!TIP]
> **[Gotowe od ręki](https://app.edgeever.app/?ref=gh-readme-top)** — zaloguj się i korzystaj od razu z natychmiastowej synchronizacji na komputerach, telefonach i w przeglądarce (do 2 aktywnych urządzeń w Free, bez limitu w Pro / Ultra), wraz z automatycznymi aktualizacjami i kopiami odzyskiwania w chmurze.  
> 🎉 **Promocja noworoczna -25%** (do 15.01.2027): ~~$48~~ **$36/rok** ($3/mies., jednorazowy pakiet roczny **bez automatycznego odnawiania** i 14 dni pełnego zwrotu) · [Zobacz cennik](https://edgeever.org/en/pricing/?ref=gh-readme-top)
>
> **Wolisz własny hosting?** W pełni open source — wdróż na własnym koncie Cloudflare albo przez Dockera na VPS / NAS ([Instrukcja wdrożenia](#wdrożenie)). Jeśli EdgeEver Ci pomaga, zostaw ⭐ **Star**!

## Dlaczego EdgeEver?

Wielu użytkowników **aplikacji do notatek i osobistych baz wiedzy** szuka po prostu **niezawodnej, otwartej i szybkiej** osobistej bazy wiedzy. Popularne rozwiązania mają jednak swoje ograniczenia:

* **Evernote**: Oferuje najpłynniejszą i najbardziej bezproblemową synchronizację w chmurze między wieloma urządzeniami. Z czasem stało się jednak rozbudowanym komercyjnym pakietem: przybyło reklam i dodatków, wzrosło zużycie zasobów, ograniczono darmowy plan, a zaawansowane funkcje AI są kosztowne. Trudno też połączyć je z samodzielnie hostowanymi usługami i prywatnymi procesami AI.
* **Obsidian**: Otwarte pliki Markdown, lecz zamknięty kod rdzenia. Oficjalna synchronizacja wymaga stałej subskrypcji zależnej od pojemności i liczby skarbców, a rozwiązania zewnętrzne (iCloud, WebDAV, Git itp.) są żmudne i podatne na konflikty; ograniczona mechaniką synchronizacji lokalnych katalogów oraz restrykcjami tła na urządzeniach mobilnych, trudno jej dorównać płynności chmurowych aplikacji do notatek (brak też pełnej wersji webowej). Lokalne skanowanie powoduje wyraźne spowolnienia przy zimnym starcie i wyszukiwaniu przy tysiącach notatek lub wielu wtyczkach, a przechowywanie załączników razem z tekstem powiększa skarbiec, spowalnia synchronizację mobilną i zostawia osierocone pliki. Brakuje mu także gotowego do użycia chmurowego Remote MCP, który pozwalałby agentom AI na różnych urządzeniach bezpośrednio odczytywać i zapisywać notatki w dowolnym momencie. W połączeniu z interfejsem przypominającym IDE i progiem wejścia związanym z dobieraniem wtyczek jest to rozwiązanie zbyt ciężkie do szybkiego, bezproblemowego notowania w dowolnym miejscu.
* **Notion**: Łączy dokumenty, bazy danych i współpracę zespołową w jednym miejscu, ale ma całkowicie zamknięty kod źródłowy i jest ściśle powiązane z oficjalną chmurą bez możliwości własnego hostingu. Architektura blokowa zależna od chmury przekłada się na słabe wsparcie offline oraz wolne ładowanie długich stron i dużych baz danych, a płatne plany i dodatki AI stają się kosztowne — to rozwiązanie zbyt ciężkie dla osobistej bazy wiedzy, gdzie liczy się szybkość, niezawodność offline i pełna kontrola nad danymi (zamiast ciężkiego wiki do współpracy zespołowej w czasie rzeczywistym, EdgeEver skupia się na szybkim osobistym zarządzaniu wiedzą z natywnymi tabelami wielowymiarowymi i bogatymi notatkami).
* **Joplin**: Zasłużona, otwartoźródłowa aplikacja z układem trzech paneli, jednak jej interfejs i wygoda edycji sprawiają wrażenie zatrzymanych kilkanaście lat temu, bez nowoczesnej lekkości i dopracowania. Szybka oficjalna synchronizacja (Joplin Cloud) wymaga płatnej subskrypcji; darmowa synchronizacja przez WebDAV lub dyski chmurowe odpytuje pliki pojedynczo i zwalnia na urządzeniach mobilnych wraz ze wzrostem liczby notatek i załączników, natomiast własny Joplin Server wymaga utrzymywania serwera bez darmowej opcji serverless. Brakuje też pełnej przestrzeni roboczej w przeglądarce oraz natywnej obsługi agentów AI (MCP/ACP).
* **Memos i notatki strumieniowe**: Są proste, ale interfejs przypominający oś czasu różni się od uporządkowanej pracy w trzech panelach.
* **SiYuan**: Oferuje wiele funkcji i własny hosting, jednak jego interfejs oraz interakcja przypominają bardziej rozbudowane bazy wiedzy w stylu Obsidiana niż intuicyjny układ trzech paneli znany z tradycyjnych komercyjnych notatników chmurowych, a szczegółowa struktura bloków dodatkowo utrudnia szybkie zapisywanie myśli i pisanie dłuższego tekstu. Brakuje mu również bezpłatnego wdrożenia bezserwerowego, a synchronizacja między urządzeniami wymaga płatnej subskrypcji lub dodatkowo płatnego dostępu do S3/WebDAV.
* **AFFiNE**: Łącząc dokumenty z nieskończoną tablicą, AFFiNE jest ciężkim lotniskowcem świata open source — podczas gdy na co dzień większość osób potrzebuje zwinnego skutera elektrycznego bez kosztów paliwa, zawsze gotowego do jazdy. Podobnie jak wspomniany wyżej SiYuan, wiąże się z większym obciążeniem w codziennym notowaniu, a format tablicy dodatkowo utrudnia przenoszenie w czystym Markdownie; w synchronizacji darmowa chmura nakłada limity przestrzeni, rozmiaru pliku i historii (zwiększenie wymaga płatnej subskrypcji), a własny hosting wymaga utrzymania stosu wielousługowego, takiego jak PostgreSQL i Redis.

**EdgeEver wypełnia tę lukę**: cały stos ma otwarty kod, zapewniając w pełni **płynną, błyskawiczną synchronizację w chmurze o niskim opóźnieniu między wieloma urządzeniami** oraz pełną swobodę bezpłatnego hostingu. Zachowuje znany układ trzech paneli, działa sprawnie nawet przy ponad 10 000 notatek i oferuje natywną współpracę z agentami AI oraz możliwość bezpłatnego wdrożenia.

## Aplikacje i rozszerzenia

### Pobierz aplikacje

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/macos.svg" alt="Pobierz EdgeEver na macOS" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Pobierz EdgeEver na Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/tux.svg" alt="Pobierz wersję Preview EdgeEver AppImage na Linux x86_64" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile&hl=pl"><img src="../../assets/readme/platforms/google-play.svg" alt="Pobierz EdgeEver na Androida z Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/pl/app/edgeever/id6792625631"><img src="../../assets/readme/platforms/app-store.svg" alt="Pobierz EdgeEver na iOS z App Store" width="40" height="40" /></a>
</p>

> Aplikacja na iOS wymaga Apple ID spoza Chin kontynentalnych.

### Rozszerzenie Web Clipper

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="Zainstaluj EdgeEver Web Clipper w Chrome" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="Zainstaluj EdgeEver Web Clipper w Edge" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="Zainstaluj EdgeEver Web Clipper w Firefoxie" width="36" height="36" /></a>
</p>

- Przekształca artykuły w przejrzysty Markdown, zapisuje zaznaczony tekst i obrazy lub przechwytuje wybrane obszary stron bezpośrednio w Twojej instancji — a po zapisaniu pozwala zmienić docelowy notatnik i tagi prosto w oknie rozszerzenia.
- Głębokie, ustrukturyzowane zapisywanie treści z ponad 20 platform: społecznościowych (X, Xiaohongshu, Instagram, WeChat, Jike, Douban, Threads, Bluesky), społeczności i forów (Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, fora Blizzard, forum Figma, Shopify Community, V2EX, Hacker News, Medium, Substack, Juejin, SSPAI), dokumentów chmurowych (Feishu / Lark) oraz wideo i podcastów (Bilibili, YouTube, Xiaoyuzhou).

<a id="features"></a>
## Macierz funkcji i zastosowań

Wszechstronny obszar roboczy łączący zbieranie inspiracji, głębokie tworzenie i gromadzenie wiedzy (👉 **[Zobacz wszystkie 20 scenariuszy ze zrzutami ekranu](../best-practices.md)**):

<p align="center">
  <img src="../../assets/readme/edgeever-table-hero-en.png" alt="Podgląd wielowymiarowej tabeli EdgeEver" width="800" />
  <br />
  <sub><em>Utworzono bezpośrednio w natywnej wielowymiarowej tabeli EdgeEver: 6 widoków (Tabela, Galeria, Tablica, Lista, Kalendarz, Wykres), formuły i automatyzacje, notatki wiersza oraz publiczne formularze bez logowania — gotowe do prowadzenia projektów, kalendarzy treści i własnych baz danych.</em></sub>
</p>

| Moduł | Kluczowe możliwości i funkcje |
| :--- | :--- |
| **Pisanie, porządkowanie i wyszukiwanie** | • **Imersyjny edytor dwutrybowy**: Układ 3 paneli z regulowaną szerokością, gotowe szerokości strony i powiększenie w trybie skupienia oraz edycja wielu okien na desktopie; natychmiastowe przełączanie między WYSIWYG a Markdownem, galeria szablonów, wzory matematyczne i chemiczne, zwijane bloki kodu, scalanie/dzielenie komórek tabel i bezpośrednie wklejanie tabel z Excela/WPS, wyszukiwanie i zamiana z regex, zapamiętywanie zwijania konspektu oraz historia zmian<br>• **Osadzone bloki multimedialne i własna typografia**: Wstawiaj bloki tablicy Excalidraw, karty zakładek zewnętrznych, karty odnośników do notatek z kotwicami nagłówków i sprawdzaniem poprawności oraz wbudowane odtwarzanie Bilibili / YouTube / bezpośrednich filmów; dostosuj okładki, nawigację po rozdziałach, palety kolorów, ramki Polaroid i odstępy dla notatnika lub notatki<br>• **Nieskończona hierarchia i inteligentne wyszukiwanie**: Drzewa folderów bez limitu głębokości, tagi, domyślny notatnik startowy, ukrywanie wybranych notatników z „Wszystkich notatek” per konto, sortowanie przeciąganiem, grupowe łączenie/przenoszenie i synchronizacja URL obszaru roboczego, w połączeniu z segmentacją języka chińskiego, wyszukiwaniem pełnotekstowym na serwerze i kopiach offline oraz filtrami historii<br>• **Duże załączniki i natywna edycja z autozapisem**: Podgląd PDF i Word w notatce, natywne odtwarzanie wideo na urządzeniach mobilnych z QuickLook / otwieraniem w zewnętrznych aplikacjach, grupowe czyszczenie załączników oraz automatyczny zapis zmian przy edycji w aplikacjach desktopowych; inteligentna kompresja obrazów po stronie klienta (zachowująca ostrość długich zrzutów) i wznawiane przesyłanie w częściach po 5 MiB do 1 GiB |
| **Bogate notatki multimodalne i wizualizacje** | • **Wielowymiarowe tabele AI, formuły, automatyzacje i formularze publiczne**: Tworzenie baz danych z promptu z **6 wbudowanymi widokami (Tabela, Tablica, Kalendarz, Galeria, Lista i Wykres)**; obsługuje pola formuł, reguły automatyzacji, historię zmian właściwości dla każdego wiersza, notatki wierszy (osobne długie dokumenty dla każdego rekordu), grupowanie, podsumowania kolumn, wielokrotny wybór i akcje grupowe, panel szczegółów, kolorowe etykiety opcji, import/eksport CSV i XLSX, natywne widoki mobilne oraz publiczne formularze bez logowania<br>• **Natywne tablice i osadzone płótna (Excalidraw)**: Twórz osobne notatki tablicowe z nieskończonym płótnem lub wstawiaj interaktywne bloki tablicy bezpośrednio w zwykłych dokumentach, z automatycznym zapisem oraz eksportem do PNG, SVG i `.excalidraw`<br>• **Mapy myśli i diagramy architektury AI**: Interaktywne mapy myśli (z obrazami w węzłach, proporcjonalnym skalowaniem i niezależnym powiększaniem) oraz diagramy Mermaid na żywo (schematy blokowe, sekwencji i architektury) generowane w rozmowie z AI<br>• **Infografiki AI i plakaty na płótnie**: Konwersacyjne generowanie jednym kliknięciem osi czasu, macierzy porównawczych i wykresów ćwiartkowych oraz natywne notatki plakatowe na płótnie edytowane dwuklikiem do tworzenia okładek i grafik społecznościowych |
| **Wszechkanałowe zbieranie, konektory i migracja** | • **Web Clipper i 20+ platform**: Wyodrębnianie artykułów, wycinanie zaznaczeń tekstu/obrazów, obszarów stron i zmiana notatnika/tagów po zapisie; dedykowane parsery dla WeChat, Xiaohongshu, X, Instagrama, Zhihu, Reddita, GitHuba, LINUX DO, Appinn Forum, USCardForum, forów Blizzard, forum Figma, Shopify Community, Feishu Docs, Bilibili, YouTube i innych<br>• **Otwarty protokół zewnętrznych konektorów (`@edgeever/connectors`)**: Otwarty kontrakt konektorów, szyfrowane poświadczenia, dwukierunkowe reguły synchronizacji, ochrona przed konfliktami, odznaki źródła i harmonogramowane uruchamianie na desktopie — gotowe na własne lub oficjalne pakiety konektorów<br>• **Udostępnianie mobilne, zrzuty ekranu i archiwizacja WeChat**: Zapisuj zdjęcia, artykuły i posty zdjęciowe WeChat z menu udostępniania w telefonie; przechwytuj wybrane obszary ekranu skrótem globalnym na desktopie; archiwizuj połączone rozmowy WeChat jednym kliknięciem ze znacznikami czasu, cytatami i multimediami<br>• **Migracja jednym kliknięciem z innych aplikacji, Worda i arkuszy**: Natywny import przez GUI z Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, folderów Markdown, dokumentów Word (`.docx`) oraz arkuszy CSV / XLSX (jako tabel wielowymiarowych) z zachowaniem struktury i załączników |
| **Stylowa publikacja i udostępnianie wiedzy** | • **Samodzielne witryny bazy wiedzy i udostępnianie wewnętrzne**: Publikuj całe notatniki jednym kliknięciem jako samodzielne statyczne strony z nawigacją drzewiastą, sortowaniem rozdziałów według daty i opcjonalną ochroną hasłem; udostępniaj pojedyncze notatki lub całe notatniki w trybie tylko do odczytu innym kontom w tej samej instancji<br>• **Linki udostępniania pojedynczych notatek**: Udostępniaj notatki z własnym adresem, hasłem, datą wygaśnięcia, licznikiem wyświetleń, szerokim trybem czytania, zwijanym konspektem, kodem QR i linkiem Raw Markdown<br>• **Kopiuj jako tekst sformatowany**: Zachowuje formatowanie i obrazy do bezpośredniego wklejenia w WeChat, Substack, Medium, na blogi i do innych edytorów<br>• **Eksport długich grafik i wielu formatów**: Dopracowane szablony długich grafik i awatary monogramowe; eksport do obrazów wysokiej rozdzielczości, kart kodu, MD, HTML, PDF i XLSX |
| **AI i współpraca z agentami** | • **Towarzyszący asystent AI i BYOK**: AI w panelu bocznym do streszczeń, korekty, tłumaczeń i wieloczęściowego kontynuowania długich tekstów; kreator konfiguracji dla OpenAI, Anthropic, Gemini i własnych endpointów z szyfrowanymi nagłówkami własnymi oraz kontrolą budżetu wyjściowego<br>• **Natywne protokoły agentów (MCP i ACP)**: Wbudowany Remote MCP (uprawnienia globalne lub lista dozwolonych notatników, pełny odczyt/zapis Markdown oraz widoków/formuł/automatyzacji tabel, wstępnie podpisane przesyłanie i pobieranie/odczyt załączników, infografiki/diagramy/plakaty i konektory zewnętrzne); ACP na desktopie łączy się bezpośrednio z Codex, Claude Code, Antigravity, OpenCode, OpenClaw, DeepSeek Harness, CodeBuddy, WorkBuddy, Hermes Agent, Grok Build oraz pi agent, z wyborem modelu i poziomu myślenia w panelu bocznym<br>• **Wbudowane nagrywanie głosu i transkrypcja multimediów**: Nagrywaj głos bezpośrednio w przeglądarce i na desktopie z opcją automatycznej transkrypcji; wyodrębnianie i podział ścieżki audio/wideo po stronie klienta oraz regulacja prędkości odtwarzania wbudowanego odtwarzacza audio |
| **Wtyczki i głęboka personalizacja** | • **Oficjalny marketplace wtyczek i automatyczna synchronizacja**: Wbudowany oficjalny marketplace wtyczek (z wyszukiwaniem, sortowaniem i zgłaszaniem otwartoźródłowych wtyczek społeczności) oraz instalacja jednym kliknięciem z GitHuba lub przez URL manifestu; zainstalowane wtyczki i ich stan włączenia synchronizują się automatycznie między webem a desktopem w ramach przestrzeni roboczej (zawiera oficjalne wtyczki, takie jak `EdgeEver Tasks` i `EdgeEver AI Memory`)<br>• **Pełne API wtyczek (`@edgeever/plugin-api`)**: Programowy dostęp do notatek, szablonów, załączników, zapytań o zadania między notatkami, akcji i bloków osadzonych (Embeds) edytora, nawigacji/paneli bocznych, powiadomień, poleceń globalnych, wbudowanego AI (z przekierowaniem do lokalnych agentów ACP na desktopie) oraz zadań cyklicznych na desktopie<br>• **Motywy bez kodu**: Deklaratywne pakiety motywów JSON dostosowujące interfejs oraz bloki kodu w edytorze wizualnym (synchronizowane między oknami desktopu) |
| **Synchronizacja i fundament self-hosted** | • **Natychmiastowa synchronizacja wieloplatformowa, offline-first i 9 języków interfejsu**: Oficjalne aplikacje na Web, macOS, Windows, Linux, iOS i Android bez limitu urządzeń i z 9 językami interfejsu na wszystkich platformach; aplikacje mobilne oferują menu `/`, konspekt dokumentu, wysuwany panel notatników, edycję po dotknięciu i natywne widoki tabel; płynne pisanie offline z synchronizacją przyrostową na SQLite i bezstratnym importem/eksportem ZIP<br>• **Bezserwerowe zero kosztów i self-hosting Docker**: 100% darmowego działania w planie Cloudflare Free (~150 tys. krótkich notatek i ~50 tys. obrazów) lub wdrożenie tej samej bazy kodu jednym kliknięciem na VPS / NAS przez Dockera<br>• **Rozszerzenia pamięci i hosting obrazów**: Magazyn obiektowy zgodny z S3 (OSS) na instancję; bezpośrednie wysyłanie przez PicGo / PicList na desktopie oraz CloudFlare ImgBed w przeglądarce i na desktopie<br>• **Automatyczne kopie zapasowe i bezpieczeństwo enterprise**: Zaplanowane lokalne kopie (wiele migawek, szyfrowanie `.edgeever.enc` i replikacja WebDAV, zapewniające potrójną ochronę: lokalnie + serwer + kopia zdalna); izolacja wielu kont z wewnętrznym udostępnianiem tylko do odczytu, ochrona przed brute-force, TOTP 2FA i zarządzanie sesjami |

## Więcej niż notatki

Poza osobistymi notatkami i bazą wiedzy EdgeEver można na żądanie rozbudować do:

- **Fundamentu treści automatyzowanego przez AI**: Połącz natywne MCP / ACP, zewnętrzne konektory, wtyczki cykliczne i wieloformatowe notatki w pełny przepływ pracy — od gromadzenia materiałów i generowania po redakcję i publikację jednym kliknięciem.
- **Spersonalizowanego pulpitu roboczego**: Wykorzystaj niestandardowe paski boczne i płótna robocze wtyczek, łącząc dashboardy, tabele wielowymiarowe i natywne dokumenty na potrzeby zarządzania projektami, lekkiego CRM czy operacji (zero zbędnych elementów bez wtyczek).

<a id="wdrożenie"></a>
## Pierwsze kroki

Oficjalny Cloud i wersja self-hosted oferują **dokładnie ten sam zestaw funkcji**, z bezstratnym eksportem i migracją w obie strony.

- **☁️ Oficjalny EdgeEver Cloud (Najlepszy, gdy chcesz zacząć bez konfiguracji)**  
  Nie chcesz zakładać Cloudflare, podpinać karty pod R2, zarządzać własną domeną ani utrzymywać VPS / NAS? Zaloguj się i pisz od razu — masz 10 GB (Pro) / 50 GB (Ultra) przestrzeni, osobną domenę dla publicznych linków i zarządzane kopie odzyskiwania w chmurze (**dane płatnych użytkowników nigdy nie są automatycznie usuwane po wygaśnięciu**).  
  Zawiera stały plan Free; promocja noworoczna -25% (do 15.01.2027) od **$36/rok** (**jednorazowy pakiet roczny bez automatycznego odnawiania**, 14 dni pełnego zwrotu) — i jest to najbardziej bezpośredni sposób wsparcia długofalowego rozwoju open source.  
  👉 **[Zacznij za darmo →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [Zobacz cennik](https://edgeever.org/en/pricing/?ref=gh-readme-deploy)

- **🛠️ Open-source self-hosting (Najlepszy, jeśli masz już własną infrastrukturę)**  
  Znasz już Cloudflare i masz własną domenę albo gotowy VPS / NAS? Skorzystaj z poniższej instrukcji, aby wdrożyć aplikację w kilka minut i trzymać wszystkie dane na własnej infrastrukturze.

Cloudflare to zalecana opcja bez własnego serwera. Docker jest dostępny dla osób korzystających z VPS, NAS lub serwera domowego. Szczegółowe przewodniki wdrożenia są obecnie dostępne po angielsku.

W przypadku Cloudflare wybierz jedną z poniższych metod wdrożenia online:

### Opcja A: Wdrożenie z agentem AI (zalecane)

Skopiuj poniższe polecenie do agenta AI, na przykład Codex, Claude Code, DeepSeek Harness, WorkBuddy lub Antigravity. Gdy agent poprosi o dostęp do GitHuba lub Cloudflare, sprawdź żądane uprawnienia i postępuj zgodnie z instrukcjami autoryzacji.

```text
Wdróż EdgeEver przez GitHub i Cloudflare:
1. Utwórz Fork repozytorium https://github.com/tianma-if/edgeever.
2. Utwórz bazę D1 `edgeever` i zasobnik R2 `edgeever-resources` w Cloudflare.
3. W Workers & Pages wybierz „Start with Hello World!”, aby utworzyć i wdrożyć tymczasowego
   Workera o nazwie `edgeever`. Na tym etapie nie podłączaj jeszcze repozytorium Git.
4. W Settings → Variables and Secrets dodaj wybrane hasło jako sekret środowiska
   uruchomieniowego `EDGE_EVER_AUTH_PASSWORD` i kliknij Deploy (zalecane co najmniej
   32 znaki). Domyślna nazwa użytkownika to `admin`.
5. Po wdrożeniu sekretu otwórz Settings → Builds → Connect tego Workera i podłącz
   gałąź `main` Forka.
6. W Settings → Builds → API token tego Workera wybierz lub utwórz token API Cloudflare do wdrażania, z uprawnieniami do odczytu i edycji D1 na koncie docelowym.
7. W repozytorium Forka na GitHubie otwórz Actions → Update deployed EdgeEver, włącz workflow, jeśli pojawi się monit,
   i wybierz Run workflow dla gałęzi `main`. Po potwierdzeniu w Cloudflare, że odpowiedni build zakończył się sukcesem, a wdrożenie zostało ukończone, sprawdź `/api/health` i `/api/openapi.json`, a następnie
   zweryfikuj logowanie nazwą administratora i hasłem.
   Ten workflow będzie automatycznie synchronizować kolejne stabilne wersje i poprawki.
```

> Szczegółowe wymagania: [wdrożenie Cloudflare z agentem AI](../agent-deploy-cloudflare.md).

### Opcja B: Ręczne wdrożenie online

<details>
<summary>📖 Rozwiń: 7 kroków konfiguracji ręcznej w przeglądarce</summary>

Wykonaj poniższe siedem kroków w przeglądarce ściśle w podanej kolejności:

1. **Utwórz Fork repozytorium**: Kliknij **Fork** w prawym górnym rogu strony GitHub, aby utworzyć kopię EdgeEver na swoim koncie (możesz przy okazji kliknąć **Star**, aby łatwo wracać do oficjalnego repozytorium po aktualizacje).
2. **Utwórz zasoby Cloudflare**: Utwórz bazę D1 `edgeever` i zasobnik R2 `edgeever-resources`.
3. **Utwórz Workera**: W Cloudflare Workers & Pages wybierz Create application → Start with Hello World!, aby utworzyć i wdrożyć tymczasowego Workera o nazwie `edgeever`. Na tym etapie nie podłączaj jeszcze repozytorium Git.
4. **Ustaw hasło administratora**: W Settings → Variables and Secrets Workera dodaj `EDGE_EVER_AUTH_PASSWORD` jako typ Secret i kliknij Deploy. Wartością jest wybrane hasło logowania, najlepiej co najmniej 32 znaki. Zrób to przed podłączeniem Forka.
5. **Podłącz Fork**: W Settings → Builds → Connect istniejącego Workera wybierz Fork i gałąź produkcyjną `main`.
6. **Skonfiguruj uprawnienia wdrożenia**: W Settings → Builds → API token tego Workera wybierz lub utwórz token API Cloudflare do wdrażania, z uprawnieniami do odczytu i edycji D1 na koncie docelowym.
7. **Zbuduj i sprawdź**: W repozytorium Forka na GitHubie otwórz Actions → Update deployed EdgeEver, włącz workflow, jeśli pojawi się monit, i wybierz Run workflow dla gałęzi `main`. Po potwierdzeniu w Cloudflare, że odpowiedni build zakończył się sukcesem, a wdrożenie zostało ukończone, sprawdź, czy `/api/health` zwraca `200`, i zweryfikuj logowanie. Ten workflow będzie automatycznie synchronizować kolejne stabilne wersje i poprawki.

> Pełne instrukcje i konfigurację znajdziesz w [przewodniku wdrożenia online](../deploy-cloudflare-button.md).

</details>

<details>
<summary>📌 Uwagi dotyczące wdrożenia na Cloudflare (własna domena i darmowy limit R2)</summary>

> **Domena i dostęp**: Możesz użyć domyślnej domeny `*.workers.dev` lub podłączyć własną w ustawieniach Workera: **Settings → Domains & Routes**.
>
> **Aktywacja Cloudflare R2**: Choć [darmowy limit przestrzeni R2](https://developers.cloudflare.com/r2/pricing/#free-tier) wystarcza na typowe notatki, najpierw trzeba aktywować subskrypcję R2 i dodać metodę płatności. Zalecamy kartę **Visa / Mastercard** (z włączonymi płatnościami międzynarodowymi online) lub **PayPal** (pełna lista w [dokumentacji metod płatności Cloudflare](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods)).

</details>

### Opcja C: Docker na VPS lub NAS

Wariant Docker używa tego samego interfejsu, tras API, usług, uwierzytelniania, implementacji MCP i migracji co Cloudflare. Kontener korzysta z SQLite oraz plików lokalnych lub magazynu zgodnego z S3 i obsługuje architektury `amd64` oraz `arm64`. Zobacz [wdrożenie EdgeEver przez Dockera](../deploy-docker.md) oraz [architekturę własnego hostingu](../self-hosting-architecture.md).

Użyj instalatora hostowanego w GitHubie i oficjalnego obrazu GHCR:

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

Polecenie pobiera najnowszy obraz, generuje hasło administratora i uruchamia EdgeEver przez Docker Compose.

Ręczne wdrożenie i konfigurację opisuje [przewodnik po Dockerze](../deploy-docker.md).

Po instalacji aktualizacje domyślnie uruchamiają się codziennie. Aby zaktualizować aplikację ręcznie, uruchom `~/edgeever/update.sh` na serwerze.

---

## Zaawansowana konfiguracja i zarządzanie

### Kopia zapasowa, eksport i migracja danych

Zarówno przy codziennych kopiach zapasowych, bezproblemowej migracji między instancjami, jak i przenoszeniu notatek z innych platform, EdgeEver zapewnia niezawodny i pełny transfer danych:

- **Natywne kopie zapasowe i przywracanie EdgeEver**: W aplikacji w **Profil → Import i eksport** można w każdej chwili wyeksportować lub zaimportować archiwum ZIP EdgeEver. Rozpakowany katalog `notes/` zawiera bezpośrednio czytelne pliki Markdown oraz załączniki do lokalnego archiwizowania, a wewnętrzne dane strukturalne pozwalają na bezstratne i pełne odtworzenie bazy na innej instancji EdgeEver. Podczas importu zachowywane są istniejące, niezwiązane dane na instancji docelowej, a rekordy o tych samych identyfikatorach są automatycznie aktualizowane.
- **Automatyczne harmonogramowane kopie i replikacja WebDAV na desktopie**: W ustawieniach **Kopia zapasowa i import** aplikacji desktopowej możesz włączyć cykliczne lokalne kopie zapasowe (co tydzień lub co miesiąc) z własnym katalogiem i liczbą przechowywanych migawek — przy zmianie treści tworzone jest archiwum ZIP lub szyfrowane `.edgeever.enc`, które po zakończeniu lokalnej kopii może być automatycznie wysyłane przez WebDAV na serwer NAS lub kompatybilną przestrzeń.
- **Płynna migracja z innych platform, Worda i arkuszy kalkulacyjnych**: Niezależnie od tego, czy importujesz jednym kliknięciem przez natywny interfejs graficzny w przeglądarce i aplikacji desktopowej (obsługujący pełne notatki, hierarchie i załączniki z Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, plików i folderów Markdown, dokumentów Word (`.docx`) oraz arkuszy CSV / XLSX przekształcanych w wielowymiarowe tabele), czy migrujesz z Memos i innych baz wiedzy za pomocą AI Agent & MCP, EdgeEver zapewnia bezproblemowy i weryfikowalny transfer danych. Zobacz [Przewodnik migracji notatek z innych platform](../note-migration-guide.en-US.md).

### Integracja z AI i protokołem MCP

Utwórz token API w **Profil → API / MCP** (z globalnym dostępem tylko do odczytu/pełnym lub szczegółową białą listą notatników) i skopiuj konfigurację Remote MCP jednym kliknięciem. Agenci AI, tacy jak Claude Code, Codex, OpenCode, DeepSeek Harness i Antigravity, będą mogli bezpiecznie zarządzać Twoją bazą wiedzy w zakresie przyznanych uprawnień. EdgeEver obsługuje pełne tworzenie, odczyt, edycję i usuwanie notatek tekstowych (odczyt i zapis oparty na Markdown z wstępnie podpisanym atomowym przesyłaniem oraz odczytem/pobieraniem załączników), tabel wielowymiarowych (wraz z widokami, formułami i automatyzacjami), diagramów (map myśli, schematów blokowych i diagramów architektury), infografik oraz natywnych notatek plakatowych. Agenci mogą też zarządzać strukturą notatników, tagami, załącznikami, historią wersji, szablonami, instrukcjami AI oraz zewnętrznymi konektorami, takimi jak Notion i Feishu Docs.

Konfigurację klientów, poziomy dostępu tokenów, rozwiązywanie problemów i przykładowe reguły dla agentów opisuje [Using EdgeEver with MCP clients](../mcp-guide.md) (po angielsku).

> 💡 **Inspiracja:**
> Użyj AI jako pomocnika w porządkowaniu wiedzy: zamieniaj pomysły w interaktywne mapy myśli, diagramy i tabele, dostarczając agentom własny kontekst. Edytor tekstu sformatowanego i typografia EdgeEver pomagają dopracować wynik do postaci gotowej do publikacji.

### Logowanie wielu użytkowników, udostępnianie wewnętrzne i zarządzanie miejscem

Jedna instancja obsługuje wiele kont oraz udostępnianie w trybie tylko do odczytu między członkami.

Administrator może tworzyć, wyłączać i trwale usuwać konta oraz resetować ich hasła w **Profil → Członkowie**. Każdy użytkownik domyślnie otrzymuje odizolowaną przestrzeń (notatniki, notatki, załączniki, Kosz, import/eksport i tokeny MCP), a jednocześnie może udostępniać pojedyncze notatki lub całe notatniki w trybie tylko do odczytu innym członkom tej samej instancji w widoku **Udostępnione mnie**. Przejrzysty panel zużycia miejsca pozwala na bieżąco monitorować przestrzeń zajmowaną przez załączniki w całej instancji i na poszczególnych kontach.

### Rozszerzenia pamięci masowej i zewnętrzny hosting obrazów

- **Magazyn obiektów OSS**: Podłącz do instancji magazyn obiektów zgodny z S3, aby elastycznie rozszerzyć przestrzeń na załączniki.
- **PicGo / PicList**: Aplikacja desktopowa obsługuje przesyłanie obrazów przez lokalną lub zdalną usługę PicGo / PicList do zewnętrznych lub własnych hostingów obrazów.
- **CloudFlare ImgBed**: Zarówno aplikacja desktopowa, jak i wersja webowa obsługują bezpośrednie przesyłanie obrazów do własnej instancji [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed).

### Wtyczki i motywy

Aplikacje Web i desktopowa mają wbudowany oficjalny marketplace wtyczek (z wyszukiwaniem, sortowaniem i zgłaszaniem otwartoźródłowych rozszerzeń społeczności jednym kliknięciem przez GitHub PR) oraz obsługują instalację jednym kliknięciem z GitHuba lub adresu manifestu; zainstalowane wtyczki, motywy i ich stan włączenia synchronizują się automatycznie między webem a desktopem w ramach przestrzeni roboczej (w tym oficjalne wtyczki, takie jak `EdgeEver Tasks` i `EdgeEver AI Memory`). Programiści mogą rozszerzać panel boczny, edytor, zapytania o zadania i AI (z przekierowaniem do lokalnych agentów ACP na desktopie) przez `@edgeever/plugin-api` lub tworzyć deklaratywne pakiety motywów JSON; zobacz [przewodnik tworzenia wtyczek](../plugin-development.md) i [zasady publikowania w marketplace](../plugin-marketplace-policy.md).

---

## Przewodnik dla deweloperów i współtworzenie

### Szybki start

```sh
bun install
bun run dev
```

W lokalnym środowisku deweloperskim logowanie następuje automatycznie. Nowa baza używa danych `owner` / `edgeever-local-dev`. Wyloguj się, aby sprawdzić ekran logowania.

### Architektura i stos technologiczny

#### Stos technologiczny

- Monorepo oparte na Bun z aplikacją Web, API, klientami wieloplatformowymi, oficjalną stroną, konektorami i pakietami API wtyczek.
- Interfejs: Vite, React, React Router, TanStack Query, Tailwind CSS, shadcn/ui i Radix UI.
- Edytor: TipTap / ProseMirror z obsługą Markdown.
- Android: Expo + React Native w `apps/mobile`, lokalny SQLite i synchronizacja przyrostowa.
- iOS: natywny SwiftUI w `apps/ios` (iOS 17+), dołączony EditorBundle TipTap, lokalna kopia i kolejka zmian GRDB.
- Desktop: Electron + proces pomocniczy Rust, SQLite do edycji offline, synchronizacji przyrostowej i lokalnych kopii zapasowych.
- Web Clipper: Manifest V3, Mozilla Readability i Turndown dla Chrome, Edge i Firefox.
- Backend: jedna aplikacja biznesowa Hono/Zod z REST API i Remote MCP. Cloudflare używa Workers/D1/R2, a Docker używa Bun/SQLite oraz plików lokalnych lub S3.
- Oficjalna strona: statyczna witryna Astro w `apps/site`, wdrażana niezależnie na Cloudflare Pages.

#### Struktura projektu

<details>
<summary>📁 Rozwiń, aby zobaczyć: Struktura projektu monorepo</summary>

```text
apps/web          Interfejs Vite + React, wersje robocze offline i kolejka synchronizacji
apps/extension    Rozszerzenie Web Clipper Manifest V3 dla Chrome/Edge/Firefox
apps/api          Cloudflare Worker + Hono API, punkt końcowy MCP
apps/mobile       Aplikacja Android Expo + React Native
apps/ios          Natywna aplikacja iOS SwiftUI (EditorBundle TipTap, GRDB)
apps/desktop      Powłoka Electron, most preload i pakowanie aplikacji
apps/site         Oficjalna strona Astro, wdrażana niezależnie
packages/client   Współdzielony klient API dla aplikacji Web i mobilnej
packages/connectors
                  Otwarte kontrakty zewnętrznych konektorów, rejestr i zestaw testów
packages/image-host
                  Adaptery przesyłania do zewnętrznych hostingów obrazów (CloudFlare ImgBed itp.)
packages/plugin-api
                  Kontrakty API i narzędzia manifestu do tworzenia wtyczek i motywów
packages/public-network
                  Walidacja żądań sieci publicznej i reguły bezpieczeństwa
packages/shared   Współdzielone typy, schematy Zod, katalogi i18n, kompresja obrazów i konwersja TipTap / Markdown
packages/wrangler Wrapper CLI Cloudflare Wrangler dla przestrzeni roboczej
crates/desktop-sidecar
                  Proces pomocniczy Rust dla lokalnego SQLite, pracy offline, kopii i plików
scripts           Wrapper Wrangler, haszowanie haseł, CLI, most MCP stdio, import Evernote ENEX
migrations        Wspólne migracje D1/SQLite dopisywane bez zmiany wcześniejszych plików
docs              Dokumentacja architektury, migracji i wdrażania
.github/workflows CI dla Web, mobile, iOS, pakietów desktopowych, wdrożeń i wydań
wrangler.toml     Konfiguracja Cloudflare Workers, Assets, D1 i R2
```

</details>

#### Model przechowywania danych

EdgeEver przechowuje treść notatki jednocześnie w trzech formatach, aby pogodzić wydajność edycji, otwartość danych i szybkość wyszukiwania pełnotekstowego:

```text
content_json      Dokument TipTap/ProseMirror, autorytatywny format dla edytora
content_markdown  Format API, agentów, eksportu i integracji z zewnętrznym ekosystemem
content_text      Format do wyszukiwania pełnotekstowego, podsumowań i indeksowania
```

### Kluczowe mechanizmy i decyzje projektowe

- **Wieloplatformowa cicha kompresja i ostrość długich zrzutów ekranu**: Aby uniknąć zużywania limitów obliczeniowych w środowiskach Serverless (np. Cloudflare Workers), kompresja obrazów działa jednolicie przed wysłaniem w klientach Web, desktop, Android i iOS według wspólnych reguł z `packages/shared` (konwersja PNG/JPEG/WebP/AVIF do WebP; standardowe obrazy ograniczane do 2560px na dłuższym boku, natomiast długie zrzuty ekranu i szerokie diagramy o proporcjach > 2,5 są ograniczane do 2048px na krótszym boku i 16 MP łącznie dla zachowania ostrości tekstu; obrazy poniżej 100 KiB są pomijane, a oryginał pozostaje, jeśli oszczędność bez skalowania wynosi poniżej 15% lub wynik nie jest mniejszy). Punkty końcowe REST API i MCP zapisują bezpośrednio dane binarne od klienta bez transkodowania na serwerze.
- **Offline-first i harmonogram synchronizacji**: Aplikacje Web i desktopowe przesyłają zmiany automatycznie po 30 sekundach braku aktywności w pisaniu, a przy widocznym oknie sprawdzają zmiany w chmurze co 5 minut. Ponowne przejście do aplikacji lub ręczne odświeżenie natychmiast synchronizuje dane. Wartości te można konfigurować przez `DEFERRED_MEMO_SYNC_DELAY_MS` i `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS` w [`apps/web/src/lib/workspace-refresh.ts`](../../apps/web/src/lib/workspace-refresh.ts).

### Współtworzenie kodu

Serdecznie zapraszamy społeczność do współtworzenia projektu! Przed przesłaniem kodu pamiętaj o poniższych zasadach:

- Przed wniesieniem zmian przeczytaj [poradnik współtworzenia](../../CONTRIBUTING.md).
- **Izolacja wdrożenia i gałęzi**: Jeśli Twój GitHub Fork służy również do wdrożenia EdgeEver online, pozostaw jego gałąź `main` wyłącznie do wdrożeń. Do prac rozwojowych i pull requestów utwórz osobną gałąź od oficjalnego `upstream/main`; nie twórz zmian bezpośrednio na gałęzi `main` ani nie wykonuj na niej opcji Sync fork.

---

## Społeczność i opinie

- **Zgłaszanie uwag i propozycji**: Błędy, propozycje funkcji i pytania dotyczące wdrożenia zgłaszaj przez [GitHub Issues](https://github.com/tianma-if/edgeever/issues).

### Społeczność na Telegramie

Zapraszamy do społeczności EdgeEver, skupiającej twórców i pasjonatów vibe codingu oraz AI. Rozmawiajmy o nowoczesnej produktywności opartej na AI i sprawdzonych praktykach budowania osobistej bazy wiedzy.

👉 [Dołącz do grupy na Telegramie](https://t.me/+GvKYnL37feUwOTNl)

## Powiązane projekty

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) — Wieloplatformowy czytnik e-booków open source tego samego autora z natywną obsługą MCP, automatycznie synchronizujący fragmenty książek i statystyki czytania z EdgeEver.

## Przyjazne linki

- [LINUX DO](https://linux.do/) — Społeczność wymiany wiedzy technicznej i projektów open source.

## Wsparcie projektu

**Co jeśli projekt rozwijany wyłącznie z pasji wypali się i nagle przestanie być utrzymywany?**

Rdzeń EdgeEver i możliwości samodzielnego hostingu **na zawsze pozostaną darmowe i otwartoźródłowe na licencji AGPL-3.0**—bez odbierania istniejących funkcji i z gwarancją bezstratnego, natywnego eksportu danych. Aby w zrównoważony sposób finansować pełnoetatowy rozwój na wszystkich platformach (Web, macOS, Windows, Linux, iOS, Android), oferujemy **[oficjalny EdgeEver Cloud](https://edgeever.org/en/pricing/?ref=gh-readme-sponsor)** dla osób, które nie chcą hostować samodzielnie (wraz z nadchodzącymi opcjonalnymi dodatkami dla twórców, takimi jak publikacja na wielu platformach oraz dopracowane szablony wizualne i stron).

**Korzystanie z oficjalnego Cloud to najbardziej bezpośredni sposób wspierania długofalowego rozwoju open source:**

- **[Oficjalny EdgeEver Cloud](https://app.edgeever.app/?ref=gh-readme-sponsor)** — bez konfiguracji i utrzymania, jednorazowy pakiet roczny bez automatycznego odnawiania.
- **[Wesprzyj EdgeEver](../sponsor.md)** — dobrowolne jednorazowe wsparcie przez WeChat Pay lub Alipay.
- **[Sponsorzy i partnerzy](../partners.md)** — wsparcie infrastruktury, narzędzi, usług i współpracy ze społecznością.

## Podziękowania

- Przy projektowaniu EdgeEver wzorowano się na publicznie dostępnych rozwiązaniach dojrzałych aplikacji do notatek, takich jak [Evernote](https://evernote.com/) i [Notion](https://www.notion.com/). Powiązane funkcje zostały zaprojektowane i zaimplementowane niezależnie przez EdgeEver.
- Inspiracją dla notatek z mapami myśli i diagramami były publicznie dostępne funkcje [XMind](https://xmind.com/) i [ProcessOn](https://www.processon.com/). Funkcje te zostały zaprojektowane i zaimplementowane niezależnie przez EdgeEver.
- Narzędzie do projektowania plakatów w EdgeEver czerpie inspirację z [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design) autorstwa 向阳乔木 (joeseesun) i wykorzystuje dostosowane szablony oraz silnik typograficzny udostępnione na licencji MIT.
- Motywy wizualne i typografia kart do udostępniania notatek jako obrazów w EdgeEver były inspirowane [Firefly Card (流光卡片)](https://fireflycard.shushiai.com/). Dziękujemy za inspirację projektową.
- Funkcja publikowania jednym kliknięciem dla WeChat oraz typografia wyróżnionych artykułów w EdgeEver czerpią inspirację z projektu [gzh-design-skill](https://github.com/isjiamu/gzh-design-skill) autorstwa isjiamu. Dziękujemy za inspirację w zakresie układu i estetyki artykułów.

## Znak towarowy i użycie marki

Nazwa EdgeEver, logo i inne elementy identyfikacji wyróżniają oficjalny projekt. Forki i zmodyfikowane wersje mogą informować, że bazują na EdgeEver, ale nie mogą sugerować oficjalnego statusu ani wprowadzać użytkowników w błąd. Licencja otwartego oprogramowania nie przyznaje praw do znaków towarowych; ich inne użycie wymaga uprzedniej pisemnej zgody opiekunów projektu. Pełne wytyczne—w tym wymogi dotyczące marki przy dystrybucji zmodyfikowanych klientów oraz integracji zewnętrznych—znajdziesz w [TRADEMARK.md](../../TRADEMARK.md).

## Zastrzeżenie

EdgeEver to niezależna, otwartoźródłowa aplikacja do notatek rozwijana przez osoby prywatne i społeczność. Projekt nie jest powiązany z Evernote Corporation ani jej podmiotami zależnymi, nie jest przez nie autoryzowany, sponsorowany ani popierany.

EdgeEver jest oprogramowaniem do samodzielnego hostingu. Poza oficjalnymi instancjami demonstracyjnymi opiekunowie projektu nie hostują, nie kontrolują ani nie przeglądają treści użytkowników. Za treść przechowywaną lub wyświetlaną przez instancję odpowiadają jej użytkownicy lub operatorzy; nie reprezentuje ona poglądów opiekunów projektu.

Wtyczki i motywy zewnętrzne oraz tworzone przez społeczność są niezależnie rozwijane i utrzymywane przez ich autorów i nie są powiązane z EdgeEver ani opiekunami projektu. Umieszczenie w katalogu nie oznacza oficjalnej rekomendacji ani gwarancji; opiekunowie nie ponoszą odpowiedzialności za ich bezpieczeństwo, legalność ani ryzyko użycia—przed instalacją lub włączeniem zweryfikuj źródło.

## Współtwórcy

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
