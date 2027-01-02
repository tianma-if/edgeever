<div align="center">
  <h1>
    <img src="../../assets/brand/edgeever-icon.svg" alt="Logo EdgeEver" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>Application de prise de notes native pour l'IA et alternative à Notion/Obsidian/Evernote. Synchronisation instantanée multiplateforme, notes riches (tableaux, tableaux blancs, cartes mentales, diagrammes, posters), connecteurs externes, web clipper et MCP. Prêt à l'emploi, ou auto-hébergé sur Cloudflare ou Docker.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="GitHub Stars" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="GitHub Forks" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="Téléchargements des fichiers de GitHub Releases" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Téléchargements Docker" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="À l'honneur sur HelloGitHub" /></a>
    <a href="#sponsor--support"><img src="https://img.shields.io/badge/Sponsor-EdgeEver-ea4aaa?logo=github-sponsors" alt="Sponsor & Support" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="../../README.md">English</a> | <a href="README.es.md">Español</a> | <a href="README.de.md">Deutsch</a> | <b>Français</b> | <a href="README.ja.md">日本語</a> | <a href="README.pl-PL.md">Polski</a> | <a href="README.ru.md">Русский</a> | <a href="README.vi.md">Tiếng Việt</a> | <a href="README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 Commencer gratuitement</a></strong> &nbsp;|&nbsp;
    <a href="#déploiement">🛠️ Auto-hébergement</a> &nbsp;|&nbsp;
    <a href="#all-platform-clients--browser-extension">📱 Clients &amp; extension</a> &nbsp;|&nbsp;
    <a href="../note-migration-guide.en-US.md">📥 Migrer des notes</a> &nbsp;|&nbsp;
    <a href="https://t.me/+GvKYnL37feUwOTNl"><img src="../../assets/readme/community/telegram.svg" alt="Telegram" width="16" height="16" align="absmiddle" /> Telegram</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="../../assets/readme/edgeever-hero-v8-en.png" alt="Aperçu de l'espace de travail EdgeEver — Commencer gratuitement" width="800" />
    </a>
  </p>
</div>

EdgeEver est un espace de travail moderne et open source pour vos notes et votre base de connaissances. Il préserve le flux de travail classique et ultra-efficace à trois volets (Arborescence · Liste des notes · Éditeur), tout en offrant une architecture de données ouverte et une intégration fluide d'agents IA pour un contrôle total de vos données et une productivité intelligente.

> [!TIP]
> **[Prêt à l'emploi](https://app.edgeever.app/?ref=gh-readme-top)** : connectez-vous et profitez instantanément d'une synchronisation sur ordinateur, mobile et web (2 appareils actifs en Free, illimités en Pro / Ultra), avec mises à jour automatiques et sauvegardes de récupération dans le cloud.  
> 🎉 **Offre Nouvel An -25 %** (jusqu'au 15/01/2027) : ~~$48~~ **$36/an** ($3/mois, pass annuel unique **sans renouvellement automatique** & remboursement intégral sous 14 jours) · [Voir les tarifs](https://edgeever.org/en/pricing/?ref=gh-readme-top)
>
> **Vous préférez l'auto-hébergement ?** Entièrement open source — déployez-le sur votre compte Cloudflare ou votre VPS / NAS via Docker ([Guide de déploiement](#déploiement)). Si EdgeEver vous est utile, pensez à lui donner une ⭐ **Star** !

## Pourquoi EdgeEver

De nombreux utilisateurs d'**applications de prise de notes et de bases de connaissances personnelles** recherchent simplement un outil **fiable, ouvert et rapide**. Pourtant, les solutions existantes imposent toutes des compromis :

* **Evernote** : Propose l'expérience de synchronisation cloud multi-appareils la plus fluide et transparente. Cependant, son évolution vers une suite commerciale lourde s'est accompagnée d'une multiplication des publicités et des modules superflus, alourdissant le système. Dans le même temps, les quotas du forfait gratuit ont été drastiquement réduits, les abonnements IA premium sont devenus très onéreux, et l'intégration dans des flux de travail IA privés et auto-hébergés reste complexe.
* **Obsidian** : Fichiers Markdown ouverts, mais cœur propriétaire et fermé. La synchronisation officielle repose sur un abonnement continu selon le stockage et le nombre de coffres, tandis que les solutions tierces (iCloud, WebDAV, Git, etc.) sont fastidieuses et sujettes aux conflits ; bridée par la synchronisation de dossiers locaux et les limites d'exécution en arrière-plan sur mobile, l'expérience peine à égaler la fluidité transparente des applications cloud natives (sans compter l'absence d'un véritable espace web). L'analyse locale ralentit nettement le démarrage à froid et la recherche dès quelques milliers de notes ou plusieurs plugins ; mélanger pièces jointes et notes fait enfler les coffres, freine la synchro mobile et laisse des fichiers orphelins. Il lui manque également un Remote MCP cloud prêt à l'emploi permettant aux agents IA multi-appareils de lire et d'écrire directement les notes à tout moment. Avec son interface proche d'un IDE et sa courbe d'apprentissage liée aux plugins, l'outil paraît lourd face à la simplicité immédiate des notes cloud classiques.
* **Notion** : Réunit documents, bases de données et collaboration d'équipe au même endroit, mais reste entièrement propriétaire et verrouillé dans son cloud officiel sans option d'auto-hébergement. Son architecture en blocs dépendante du cloud entraîne un mode hors ligne limité et des temps de chargement lents sur les longues pages ou les grandes bases de données, tandis que les forfaits payants et les options IA reviennent cher — un ensemble trop lourd pour une base de connaissances personnelle qui privilégie la rapidité, la fiabilité hors ligne et la maîtrise des données (plutôt que des wikis collaboratifs lourds en temps réel pour équipes, EdgeEver se concentre sur des flux personnels rapides avec des tableaux multidimensionnels natifs et des notes riches).
* **Joplin** : Une application open source historique à trois volets, mais son interface utilisateur et son expérience d'édition semblent figées dix ans en arrière, manquant de fluidité et de modernité. La synchronisation officielle rapide (Joplin Cloud) exige un abonnement payant ; la synchronisation gratuite via WebDAV ou disques cloud repose sur une scrutation fichier par fichier qui devient lente sur mobile à mesure que les notes et pièces jointes s'accumulent. De plus, auto-héberger Joplin Server nécessite de gérer un serveur dédié sans option serverless gratuite. Enfin, il lui manque un espace de travail web complet dans le navigateur et des capacités natives pour les agents IA (MCP/ACP).
* **Memos et flux chronologiques (flomo)** : Épurés et simples, mais leur présentation sous forme de fil d'actualité façon réseau social diffère fondamentalement de la productivité structurée offerte par un flux de travail classique à trois volets.
* **SiYuan** : Puissant et compatible avec l'auto-hébergement, mais son interface et ses interactions se rapprochent davantage de bases de connaissances lourdes façon Obsidian que de l'expérience intuitive à trois volets des applications commerciales classiques de notes cloud, et son architecture granulaire par « blocs » impose également une charge cognitive non négligeable pour les captures rapides du quotidien et la rédaction suivie de longs textes. En outre, il ne propose aucune formule de déploiement serverless gratuite, et la synchronisation multi-appareils dépend d'abonnements officiels payants ou nécessite un paiement supplémentaire pour débloquer les fonctionnalités de synchronisation S3/WebDAV avec son propre stockage.
* **AFFiNE** : En fusionnant documents et tableaux blancs infinis, AFFiNE est le porte-avions lourd de l'open source — alors qu'au quotidien, la plupart recherchent un scooter électrique agile, sans frais de carburant et toujours prêt. Comme SiYuan ci-dessus, il alourdit la prise de notes quotidienne, et le format tableau blanc complique la portabilité en Markdown pur ; côté synchronisation, son cloud gratuit plafonne stockage, taille de fichier et historique (nécessitant un abonnement payant pour étendre les quotas), tandis que l'auto-hébergement exige de maintenir une pile multiservice comme PostgreSQL et Redis.

**EdgeEver comble ce vide** : L'ensemble de la pile est open source, offrant une **synchronisation cloud multi-appareils instantanée, fluide et à faible latence**, avec une liberté totale d'auto-hébergement. Il conserve la disposition à trois volets que vous connaissez bien, reste ultra-fluide et réactif même avec plus de 10 000 notes, et intègre des agents IA natifs, le tout avec un coût de déploiement nul.

<a id="all-platform-clients--browser-extension"></a>
<a id="clients-et-extension"></a>
## Clients sur toutes les plateformes et extension de navigateur

### Téléchargement des clients

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/macos.svg" alt="Télécharger EdgeEver pour macOS" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Télécharger EdgeEver pour Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/tux.svg" alt="Télécharger l'aperçu de l'AppImage Linux x86_64 pour EdgeEver" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile"><img src="../../assets/readme/platforms/google-play.svg" alt="Télécharger EdgeEver pour Android sur Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/us/app/edgeever/id6792625631"><img src="../../assets/readme/platforms/app-store.svg" alt="Télécharger EdgeEver pour iOS sur l'App Store" width="40" height="40" /></a>
</p>

> L'application iOS nécessite un identifiant Apple ID situé en dehors de la Chine continentale.

### Extension de capture web pour navigateur (Web Clipper)

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="Installer EdgeEver Web Clipper pour Google Chrome" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="Installer EdgeEver Web Clipper pour Microsoft Edge" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="Installer EdgeEver Web Clipper pour Firefox" width="36" height="36" /></a>
</p>

- Extrayez du Markdown propre à partir d'articles web, capturez du texte et des images sélectionnés ou découpez des zones personnalisées d'une page web directement vers votre instance auto-hébergée, puis ajustez le carnet cible et les étiquettes directement dans la fenêtre contextuelle après l'enregistrement.
- Capture structurée approfondie pour plus de 20 plateformes : réseaux sociaux (X, Xiaohongshu, Instagram, WeChat, Jike, Douban, Threads, Bluesky), communautés et forums (Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, forums Blizzard, forum Figma, Shopify Community, V2EX, Hacker News, Medium, Substack, Juejin, SSPAI), documents cloud (Feishu / Lark) et médias/podcasts (Bilibili, YouTube, Xiaoyuzhou).

<a id="features"></a>
## Matrice des fonctionnalités et capacités

Un espace de travail tout-en-un reliant la capture d'inspiration, la création approfondie et la capitalisation des connaissances (👉 **[Découvrez 20 cas pratiques détaillés avec captures d'écran](../best-practices.md)**) :

<p align="center">
  <img src="../../assets/readme/edgeever-table-hero-en.png" alt="Aperçu du tableau multidimensionnel d'EdgeEver" width="800" />
  <br />
  <sub><em>Conçu directement avec le tableau multidimensionnel natif d'EdgeEver : 6 vues (Grille, Galerie, Kanban, Liste, Calendrier, Graphique), formules et automatisations, notes par ligne et formulaires publics sans connexion — idéal pour le suivi de projets, les calendriers éditoriaux et les bases de données personnelles.</em></sub>
</p>

| Module | Capacités et fonctionnalités clés |
| :--- | :--- |
| **Écriture, classement et recherche** | • **Éditeur immersif double mode** : Espace ajustable à 3 volets, préréglages de largeur de page et zoom en mode concentration, édition multi-fenêtres sur ordinateur ; bascule instantanée entre WYSIWYG et Markdown, galerie de modèles, formules mathématiques et chimiques, blocs de code pliables, fusion/scission de cellules et collage direct de tableaux Excel/WPS, recherche/remplacement par regex, mémorisation du pliage du plan et historique des révisions<br>• **Blocs multimédias intégrés et typographie personnalisée** : Intégrez des blocs tableau blanc Excalidraw, des cartes de signets externes, des cartes de référence vers des notes internes avec ancres de titre et vérification de validité, ainsi que la lecture intégrée de Bilibili / YouTube / vidéos directes ; personnalisez couvertures, navigation par chapitres, palettes de couleurs, cadres Polaroid et espacement par carnet ou par note<br>• **Hiérarchie infinie et recherche intelligente** : Arborescence sans limite, étiquettes, carnet de démarrage par défaut, masquage de carnets sélectionnés dans « Toutes les notes » par compte, tri par glisser-déposer, fusion/déplacement par lot et synchronisation d'URL de l'espace de travail, avec segmentation chinoise, recherche plein texte souple sur le serveur et les miroirs hors ligne et filtres historiques<br>• **Gestion des pièces jointes volumineuses et réenregistrement natif** : Aperçu intégré PDF / Word, lecture vidéo native dans les apps mobiles avec QuickLook / ouverture dans une app externe, nettoyage par lot des pièces jointes et réenregistrement automatique à l'édition dans vos apps de bureau natives ; compression d'images intelligente côté client (préservant la netteté des captures longues) et téléversement multiparts reprenable de 5 Mio jusqu'à 1 Gio |
| **Notes riches multimodales et visuels** | • **Tableaux multidimensionnels par IA, formules, automatisations et formulaires publics** : Génération de bases de données par prompt avec **6 vues intégrées (Tableau, Kanban, Calendrier, Galerie, Liste et Graphique)** ; prend en charge les champs de formule, règles d'automatisation, historique des propriétés par ligne, notes de ligne (pages longues indépendantes par enregistrement), regroupement, résumés de colonne, sélection multiple par lot, panneau de détail, palettes de couleurs pour options, import/export CSV et XLSX, vues mobiles natives et formulaires publics sans connexion<br>• **Tableaux blancs natifs et canevas intégrés (Excalidraw)** : Créez des notes tableau blanc indépendantes à canevas infini ou insérez directement des blocs tableau blanc interactifs dans vos documents, avec sauvegarde automatique et export PNG, SVG et `.excalidraw`<br>• **Cartes mentales et diagrammes d'architecture par IA** : Cartes mentales interactives (avec images dans les nœuds, redimensionnement proportionnel et zoom dédié) et diagrammes Mermaid en direct (flux, séquence et architecture) générés par dialogue avec l'IA<br>• **Infographies par IA et posters sur canevas** : Génération conversationnelle en un clic de frises chronologiques, matrices comparatives et graphiques en quadrants, plus des notes poster natives sur canevas éditables par double-clic pour vos couvertures et cartes sociales |
| **Capture omnicanale, connecteurs et migration** | • **Découpe web et 20+ plateformes** : Extrayez des articles propres, capturez des sélections texte/image, découpez des zones de page et ajustez carnet/étiquettes après l'enregistrement ; analyseurs dédiés pour WeChat, Xiaohongshu, X, Instagram, Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, forums Blizzard, forum Figma, Shopify Community, Feishu Docs, Bilibili, YouTube et plus<br>• **Protocole ouvert de connecteurs externes (`@edgeever/connectors`)** : Contrat ouvert de connecteurs, identifiants chiffrés, règles de synchronisation bidirectionnelle, protection contre les conflits, badges de source et exécution planifiée sur ordinateur — prêt pour des fournisseurs personnalisés ou des packs officiels<br>• **Partage mobile, capture d'écran rapide et archivage WeChat** : Enregistrez photos, articles et publications illustrées WeChat depuis le menu de partage mobile ; capturez une zone d'écran par raccourci global sur ordinateur ; archivez des conversations WeChat fusionnées en un clic avec horodatages, citations et médias<br>• **Migration en un clic depuis des apps tierces, Word et tableurs** : Importation graphique native pour Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, dossiers Markdown, documents Word (`.docx`) et feuilles CSV / XLSX (en tableaux multidimensionnels) avec arborescence et pièces jointes |
| **Publication stylisée et diffusion** | • **Sites autonomes de base de connaissances et partage interne** : Publiez des carnets entiers en un clic sous forme de sites web statiques autonomes avec navigation arborescente, tri chronologique des chapitres et protection optionnelle par mot de passe ; partagez des notes individuelles ou des carnets entiers en lecture seule avec d'autres comptes de la même instance<br>• **Liens de partage de notes individuelles** : Partagez des notes avec URL personnalisée, mot de passe, date d'expiration, compteur de vues, mode lecture large, plan pliable, QR code et lien Markdown brut<br>• **Copier en texte enrichi** : Conserve la mise en forme et les images pour les coller directement dans WeChat, Substack, Medium, des blogs et d'autres éditeurs<br>• **Export d'images longues et multiformat** : Thèmes d'images longues et avatars monogrammes ; export en images haute résolution, cartes de code, MD, HTML, PDF ou XLSX |
| **IA et collaboration avec agents** | • **Assistant IA compagnon et BYOK** : IA en barre latérale pour résumer, corriger, traduire et poursuivre automatiquement la rédaction de textes longs en plusieurs parties ; configuration guidée pour OpenAI, Anthropic, Gemini et endpoints personnalisés avec en-têtes personnalisés chiffrés et contrôle du budget de sortie<br>• **Protocoles d'agents natifs (MCP et ACP)** : Remote MCP intégré (droits globaux ou liste blanche par carnet, lecture/écriture complète de Markdown et des vues/formules/automatisations de tableaux, téléversement présigné et lecture/téléchargement de pièces jointes, infographies/diagrammes/posters et connecteurs externes) ; ACP sur ordinateur se connecte directement à Codex, Claude Code, Antigravity, OpenCode, OpenClaw, DeepSeek Harness, CodeBuddy, WorkBuddy, Hermes Agent, Grok Build et pi agent, avec choix du modèle et du niveau de raisonnement dans la barre latérale<br>• **Enregistrement vocal intégré et transcription multimédia** : Enregistrez directement l'audio sur web et ordinateur avec transcription automatique activable ; extraction et découpage audio/vidéo côté client et réglage de la vitesse de lecture du lecteur audio intégré |
| **Plugins et personnalisation avancée** | • **Marketplace officielle de plugins et synchronisation automatique** : Marketplace officielle intégrée (avec recherche, tri et soumission de plugins open source de la communauté) ainsi qu'installation en un clic depuis GitHub ou une URL de manifeste, synchronisant automatiquement les plugins installés et leur état d'activation entre le web et l'application de bureau via votre espace de travail (inclut des plugins officiels tels que `EdgeEver Tasks` et `EdgeEver AI Memory`)<br>• **API de plugins complète (`@edgeever/plugin-api`)** : Accès programmatique aux notes, modèles, pièces jointes, requêtes de tâches entre notes, actions et blocs intégrés (Embeds) de l'éditeur, navigation/panneaux latéraux, notifications, commandes globales, IA intégrée (routable vers les agents ACP locaux sur ordinateur) et tâches planifiées sur ordinateur<br>• **Thèmes sans code** : Paquets de thèmes JSON déclaratifs personnalisant l'interface et les blocs de code en texte enrichi (synchronisés entre les fenêtres de bureau) |
| **Synchronisation et socle auto-hébergé** | • **Synchronisation instantanée multiplateforme, mode hors ligne et 9 langues d'interface** : Applications officielles pour Web, macOS, Windows, Linux, iOS et Android sans limite d'appareils avec 9 langues d'interface sur toutes les plateformes ; les apps mobiles proposent menu slash `/`, plan du document, tiroir latéral de carnets, édition au toucher et vues de tableaux natives ; écriture fluide hors connexion avec synchronisation incrémentale sur SQLite et import/export ZIP sans perte<br>• **Serverless zéro coût et auto-hébergement Docker** : Fonctionne à 100 % gratuitement sur Cloudflare (~150 000 notes courtes et ~50 000 images), ou déployez exactement le même code sur un VPS / NAS privé via Docker en un clic<br>• **Extension de stockage et hébergement d'images** : Stockage objet compatible S3 (OSS) par instance ; envoi direct via PicGo / PicList sur ordinateur et CloudFlare ImgBed sur le web et sur ordinateur<br>• **Sauvegarde automatique et sécurité entreprise** : Sauvegardes locales planifiées (multi-instantanés, chiffrement optionnel `.edgeever.enc` et copie distante WebDAV pour une triple protection locale + serveur + distante) ; isolation multi-comptes avec partage interne en lecture seule, protection anti-brute force, 2FA TOTP et gestion des sessions |

## Bien plus que des notes

Au-delà des notes personnelles et de la base de connaissances, EdgeEver s'adapte à la demande en :

- **Socle de contenu automatisé par IA** : Combinez MCP / ACP natif, connecteurs externes, plugins planifiés et notes multiformats pour piloter un flux complet, de la collecte et la génération jusqu'à la relecture humaine et la publication en un clic.
- **Espace de travail métier sur mesure** : Utilisez les barres latérales et canevas de travail personnalisés des plugins pour mixer tableaux de bord, tableaux multidimensionnels et documents natifs (gestion de projet, CRM léger, suivi opérationnel), sans aucun encombrement sans plugin installé.

<a id="déploiement"></a>
## Premiers pas

Le Cloud officiel et la version auto-hébergée offrent **exactement les mêmes fonctionnalités**, avec exportation et migration sans perte dans les deux sens.

- **☁️ Cloud hébergé officiel (Idéal pour démarrer sans configuration)**  
  Pas envie de configurer Cloudflare, d'ajouter une carte pour activer R2, de gérer un domaine personnalisé ou d'administrer un VPS / NAS ? Connectez-vous et écrivez immédiatement — avec 10 Go (Pro) / 50 Go (Ultra) de stockage, un domaine isolé pour le partage public et des sauvegardes de récupération managées (**les données des utilisateurs payants ne sont jamais supprimées automatiquement après expiration**).  
  Inclut une offre Free permanente ; offre Nouvel An -25 % (jusqu'au 15/01/2027) dès **$36/an** (**pass annuel unique sans renouvellement automatique**, remboursement intégral sous 14 jours) — et le moyen le plus direct de soutenir le développement open source sur le long terme.  
  👉 **[Commencer gratuitement →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [Voir les tarifs](https://edgeever.org/en/pricing/?ref=gh-readme-deploy)

- **🛠️ Auto-hébergement open source (Idéal si vous avez déjà votre propre infrastructure)**  
  Déjà à l'aise avec Cloudflare et un domaine personnalisé, ou équipé d'un VPS / NAS ? Suivez le guide ci-dessous pour déployer en quelques minutes tout en gardant vos données sur votre propre infrastructure.

Cloudflare est l'option recommandée pour un déploiement serverless sans infrastructure à gérer. Docker est disponible pour les utilisateurs qui préfèrent un VPS, un NAS ou un serveur domestique.

Pour Cloudflare, choisissez l'une des options de déploiement en ligne suivantes :

### Option A : Déploiement avec un agent IA (Recommandé)

Copiez l'invite (prompt) ci-dessous directement dans un agent IA (tel que Codex, Claude Code, DeepSeek Harness, WorkBuddy, Antigravity, etc.). Durant l'exécution, si un accès à GitHub ou Cloudflare est requis, vérifiez les autorisations demandées et suivez les instructions pour valider l'accès.

```text
Déployer EdgeEver intégralement via GitHub et Cloudflare :
1. Forker https://github.com/tianma-if/edgeever.
2. Créer la base de données D1 `edgeever` et le bucket R2 `edgeever-resources` dans Cloudflare.
3. Dans Workers & Pages, sélectionner « Start with Hello World! » pour créer et déployer
   un Worker provisoire nommé `edgeever`. Ne pas encore connecter de dépôt Git.
4. Ajouter le mot de passe choisi par l'utilisateur en tant que Secret d'exécution `EDGE_EVER_AUTH_PASSWORD`
   sous Settings → Variables and Secrets, et déployer le Secret (de préférence d'au moins
   32 caractères). Le nom d'utilisateur par défaut est `admin`.
5. Seulement après le déploiement du Secret, ouvrir Settings → Builds → Connect de ce Worker
   et connecter la branche `main` du Fork.
6. Dans Settings → Builds → API token de ce Worker, sélectionner ou créer le jeton d'API Cloudflare utilisé pour le déploiement, avec les autorisations de lecture/écriture D1 pour le compte cible.
7. Dans le dépôt GitHub du Fork, ouvrir Actions → Update deployed EdgeEver, activer le workflow si demandé, et sélectionner Run workflow sur `main`. Après avoir confirmé dans Cloudflare que la compilation a réussi et que le déploiement est terminé, vérifier `/api/health` et `/api/openapi.json`, puis se connecter avec le nom d'utilisateur et le mot de passe administrateur.
   Ce workflow synchronisera automatiquement les futures versions stables et correctifs.
```

> Instructions détaillées : [Déploiement Cloudflare avec un agent IA](../agent-deploy-cloudflare.md).

### Option B : Déploiement manuel en ligne

<details>
<summary>📖 Cliquez pour afficher : Guide de déploiement manuel en 7 étapes sur le Web</summary>

Suivez scrupuleusement ces 7 étapes dans l'ordre :

1. **Forker le dépôt** : Cliquez sur **Fork** en haut à droite sur GitHub pour copier EdgeEver sur votre compte personnel (n’hésitez pas à cliquer sur **Star** au passage pour retrouver facilement le dépôt officiel et ses mises à jour).
2. **Créer les ressources Cloudflare** : Créez la base de données D1 `edgeever` et le bucket R2 `edgeever-resources`.
3. **Créer le Worker** : Dans Cloudflare Workers & Pages, sélectionnez Create application → Start with Hello World! pour créer et déployer un Worker provisoire nommé `edgeever`. Ne connectez pas encore de dépôt Git.
4. **Définir le mot de passe administrateur** : Sous Settings → Variables and Secrets du Worker, ajoutez `EDGE_EVER_AUTH_PASSWORD` avec le type Secret et cliquez sur Deploy. Sa valeur correspond à votre mot de passe de connexion, idéalement de 32 caractères ou plus. Réalisez cette étape avant de connecter le Fork.
5. **Connecter le Fork** : Dans Settings → Builds → Connect du Worker existant, sélectionnez votre Fork et la branche de production `main`.
6. **Configurer les autorisations de déploiement** : Dans Settings → Builds → API token de ce Worker, sélectionnez ou créez le jeton d'API Cloudflare utilisé pour le déploiement, disposant des droits de lecture/écriture D1 sur le compte cible.
7. **Compiler et vérifier** : Dans le dépôt GitHub de votre Fork, ouvrez Actions → Update deployed EdgeEver, activez le workflow si demandé, puis sélectionnez Run workflow sur la branche `main`. Une fois la compilation et le déploiement validés dans Cloudflare, vérifiez que `/api/health` renvoie le statut `200` et testez la connexion. Ce workflow synchronisera automatiquement les prochaines versions stables et correctifs.

> 📖 Pour les instructions complètes pas à pas et le détail des configurations, consultez le [Guide de déploiement en ligne](../deploy-cloudflare-button.md).

</details>

<details>
<summary>📌 Remarques sur le déploiement Cloudflare (domaine personnalisé & quota gratuit R2)</summary>

> **Domaine personnalisé & accès** : Après le déploiement, vous pouvez utiliser directement le sous-domaine par défaut `*.workers.dev` attribué par Cloudflare, ou associer votre propre nom de domaine personnalisé dans les paramètres du Worker sous **Settings → Domains & Routes**.
>
> **Activation de Cloudflare R2** : Bien que Cloudflare R2 propose un [forfait de stockage gratuit](https://developers.cloudflare.com/r2/pricing/#free-tier) très généreux et largement suffisant pour une utilisation normale de prise de notes, vous devez d'abord activer l'abonnement R2 et renseigner un moyen de paiement. Il est recommandé d'utiliser une carte **Visa / Mastercard** (avec les paiements internationaux en ligne activés) ou **PayPal** (voir les [moyens de paiement pris en charge par Cloudflare](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods)).

</details>

### Option C : Docker sur VPS ou NAS

Docker exécute la même interface utilisateur, les mêmes routes d'API, services, authentification, implémentation MCP et migrations que la version Cloudflare. Le conteneur s'appuie sur SQLite avec stockage local de fichiers ou stockage d'objets compatible S3 pour les pièces jointes, et prend en charge les architectures `amd64` et `arm64`. Consultez [Déployer EdgeEver avec Docker](../deploy-docker.md) et [Architecture d'auto-hébergement et Docker](../self-hosting-architecture.md).

Utilisez le script d'installation hébergé sur GitHub et l'image officielle GHCR :

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

Cette commande télécharge la dernière image, génère un mot de passe administrateur et démarre EdgeEver via Docker Compose.

Consultez le [guide de déploiement Docker](../deploy-docker.md) pour les instructions de déploiement manuel et de configuration.

Après l'installation, les mises à jour s'exécutent automatiquement chaque jour par défaut. Pour mettre à jour manuellement, lancez `~/edgeever/update.sh` sur le serveur de déploiement.

---

## Configuration avancée et administration

### Sauvegarde, exportation et migration des données

Que ce soit pour des sauvegardes régulières, une migration sans heurts entre instances ou pour quitter une autre plateforme de notes, EdgeEver garantit une mobilité complète et fiable de vos données :

- **Sauvegarde et restauration natives d'EdgeEver** : Dans l'application, rendez-vous dans **Profil** -> **Importation et exportation** pour exporter ou importer une archive ZIP EdgeEver à tout moment. Le répertoire extrait `notes/` conserve des fichiers Markdown en texte brut lisibles ainsi que les pièces jointes pour un archivage local ou une consultation directe, tandis que les métadonnées internes structurées permettent une restauration intégrale sans perte sur une autre instance EdgeEver. L'importation préserve les données existantes non concernées sur l'instance cible et remplace automatiquement les entrées dont les identifiants correspondent.
- **Sauvegarde planifiée sur ordinateur et copie distante** : Dans les paramètres **Sauvegarde et importation** de l'application de bureau, vous pouvez activer les sauvegardes locales planifiées (hebdomadaires ou mensuelles) avec dossier personnalisé et nombre d'instantanés conservés, générant automatiquement des archives ZIP standard ou chiffrées `.edgeever.enc` dès qu'un contenu change, avec envoi automatique vers un NAS ou stockage WebDAV après chaque sauvegarde locale.
- **Migration fluide depuis des applications tierces, Word et tableurs** : Qu'il s'agisse d'un import en un clic via l'interface graphique native (prenant en charge les notes complètes, l'arborescence et les pièces jointes depuis Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, des fichiers/dossiers Markdown génériques, des documents Word (`.docx`) ainsi que des feuilles CSV / XLSX converties en notes de tableau multidimensionnel) ou d'une migration depuis Memos et d'autres plateformes via un agent IA et MCP, EdgeEver assure une transition de données fluide et éprouvée. Consultez le [Guide de migration depuis des applications tierces](../note-migration-guide.en-US.md).

### Intégration IA et protocole MCP

Générez un jeton d'API dans **Profil** -> **API / MCP** (avec accès global lecture seule/complet ou liste blanche granulaire de carnets) et copiez la configuration Remote MCP en un clic pour permettre à des agents IA comme Claude Code, Codex, OpenCode, DeepSeek Harness et Antigravity de gérer votre base de connaissances en toute sécurité selon les permissions accordées. EdgeEver prend en charge le cycle complet CRUD pour les notes textuelles (lecture/écriture centrée sur Markdown avec téléversement présigné, liaison atomique et lecture/téléchargement des pièces jointes), les notes de tableaux multidimensionnels (vues, formules et automatisations comprises), les notes de diagrammes visuels (cartes mentales, organigrammes et schémas d'architecture), les notes infographiques et les notes poster natives. Les agents peuvent également organiser l'arborescence des carnets, les étiquettes, les pièces jointes, l'historique des versions, les modèles de notes, les instructions IA ainsi que les connecteurs externes tels que Notion et Feishu Docs.

Pour la configuration des clients, les niveaux d'accès des jetons, le dépannage et des règles suggérées pour les agents, consultez [Using EdgeEver with MCP clients](../mcp-guide.md) (en anglais).

> 💡 **Inspiration :**
> Faites de l'IA votre véritable chef d'orchestre des connaissances et votre copilote créatif : transformez instantanément des concepts en cartes mentales interactives, organigrammes, diagrammes d'architecture et tableaux structurés, tout en fournissant un contexte privé à vos agents IA. Associé à l'éditeur de texte enrichi performant et à la typographie soignée d'EdgeEver, le contenu assisté par IA devient un ensemble de connaissances élégamment structuré, soigné et prêt pour la publication.

### Connexion multi-comptes, partage interne et gestion du stockage

Une fois déployée, une seule instance prend en charge la connexion de plusieurs comptes utilisateurs ainsi que le partage en lecture seule entre membres.

L'administrateur de l'instance peut créer, désactiver, supprimer définitivement ou réinitialiser les comptes membres dans **Profil** -> **Comptes utilisateurs**. Chaque membre bénéficie par défaut d'un espace de travail personnel totalement isolé (carnets, notes, pièces jointes, corbeille, import/export et jetons MCP), et peut partager des notes individuelles ou des carnets entiers en lecture seule avec d'autres membres de la même instance via la vue **Partagé avec moi**. Un tableau de bord intuitif sur l'utilisation du stockage offre une visibilité en temps réel sur l'espace consommé par les pièces jointes sur l'ensemble de l'instance ainsi que par chaque compte individuel.

### Extension du stockage et hébergement d'images tiers

- **Stockage d'objets OSS** : Connectez un stockage d'objets compatible S3 à votre instance pour étendre en toute souplesse l'espace dédié aux pièces jointes.
- **PicGo / PicList** : L'application de bureau permet de téléverser des images vers des hébergeurs tiers ou auto-hébergés via un service PicGo / PicList local ou distant.
- **CloudFlare ImgBed** : Les applications de bureau et web prennent en charge le téléversement direct d'images vers une instance auto-hébergée de [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed).

### Plugins et thèmes

Les applications web et de bureau intègrent une marketplace officielle de plugins (avec recherche, tri et soumission par PR GitHub en un clic pour les extensions open source de la communauté) ainsi que l'installation en un clic depuis GitHub ou une URL de Manifeste, synchronisant automatiquement les plugins, les thèmes et leur état d'activation entre le web et le bureau via votre espace de travail (avec des plugins officiels tels que `EdgeEver Tasks` et `EdgeEver AI Memory`). Les développeurs peuvent enrichir la barre latérale, l'éditeur, les requêtes de tâches et l'IA (routable vers les agents ACP locaux sur ordinateur) à l'aide de `@edgeever/plugin-api` ou créer des paquets de thèmes JSON déclaratifs ; consultez le [guide de développement de plugins](../plugin-development.md) et la [politique de publication sur la marketplace](../plugin-marketplace-policy.md).

---

## Guide du développeur et contributions

### Démarrage rapide

```sh
bun install
bun run dev
```

L'environnement de développement local se connecte automatiquement ; les nouvelles bases de données utilisent les identifiants `owner` / `edgeever-local-dev`. Déconnectez-vous pour tester l'écran de connexion.

### Architecture et pile technologique

#### Pile technologique

- Monorepo géré avec Bun workspace regroupant le Web, l'API, les clients multiplateformes, le site officiel, les connecteurs et les paquets d'API de plugins.
- Frontend : Vite, React, React Router, TanStack Query, Tailwind CSS, shadcn/ui et Radix UI.
- Éditeur : TipTap / ProseMirror avec support du Markdown.
- Application Android : Expo + React Native dans `apps/mobile`, avec stockage local SQLite et synchronisation incrémentielle.
- Application iOS : SwiftUI natif dans `apps/ios` (iOS 17+), avec TipTap EditorBundle intégré, miroir local/boîte d'envoi via GRDB et interface cohérente avec la version Android.
- Application de bureau native : Electron + sidecar Rust combinant une expérience multiplateforme homogène et des services de données locaux haute performance ; SQLite permet l'édition hors ligne, la synchronisation incrémentielle lors du retour en ligne et les sauvegardes locales.
- Web clipper : Manifest V3, Mozilla Readability et Turndown pour Chrome, Microsoft Edge et Firefox.
- Backend : une application métier unifiée Hono/Zod avec API REST et Remote MCP ; Cloudflare s'appuie sur Workers/D1/R2, tandis que Docker utilise Bun/SQLite/fichiers locaux ou S3.
- Site officiel : Site statique développé avec Astro dans `apps/site`, déployable sur Cloudflare Pages.

#### Structure du projet

<details>
<summary>📁 Déplier pour afficher : Structure du projet en monorepo</summary>

```text
apps/web          Frontend Vite + React, brouillons hors ligne et file de synchronisation
apps/extension    Web clipper Manifest V3 pour Chrome/Edge/Firefox
apps/api          Worker Cloudflare + API Hono, point d'entrée MCP
apps/mobile       Application Android Expo + React Native
apps/ios          Application iOS native en SwiftUI (TipTap EditorBundle, GRDB)
apps/desktop      Shell Electron de bureau, pont de préchargement et empaquetage natif
apps/site         Site web officiel Astro, déployable indépendamment
packages/client   Client d'API partagé pour les applications web et mobiles
packages/connectors
                  Contrats ouverts de connecteurs externes, registre et suite de tests
packages/image-host
                  Adaptateurs de téléversement vers des hébergeurs d'images tiers (CloudFlare ImgBed, etc.)
packages/plugin-api
                  Contrats d'API et utilitaires de manifeste pour le développement de plugins et de thèmes
packages/public-network
                  Validation des requêtes réseau publiques et utilitaires de politique de sécurité
packages/shared   Types partagés, schémas Zod, catalogues i18n, compression d'images et conversion TipTap / Markdown
packages/wrangler Wrapper CLI Cloudflare Wrangler du workspace
crates/desktop-sidecar
                  Sidecar Rust pour SQLite local, données hors ligne, sauvegardes et ressources
scripts           Scripts utilitaires Wrangler, hachage de mot de passe, CLI, pont stdio MCP, import ENEX Evernote
migrations        Migrations de base de données partagées D1/SQLite (ajouts uniquement)
docs              Documentation d'architecture, de migration et de déploiement
.github/workflows CI pour web, mobile, iOS, packaging desktop, déploiement et releases
wrangler.toml     Configuration Cloudflare Workers, Assets, D1, R2
```

</details>

#### Modèle de stockage des données

EdgeEver conserve le contenu des notes simultanément sous trois formats afin d'équilibrer les performances d'édition, l'interopérabilité ouverte et la rapidité de la recherche plein texte :

```text
content_json      Document TipTap/ProseMirror, source de vérité de l'éditeur
content_markdown  Interopérabilité avec l'API, les agents, l'exportation et l'écosystème externe
content_text      Recherche plein texte, génération de résumés et indexation
```

### Mécanismes fondamentaux et choix de conception

- **Compression silencieuse multiplateforme et netteté des captures longues** : Pour éviter de consommer du quota de calcul sur des environnements serverless comme Cloudflare Workers, la compression des images s'exécute de manière unifiée sur les clients Web, bureau, Android et iOS avant le téléversement via des règles partagées dans `packages/shared` (conversion PNG/JPEG/WebP/AVIF en WebP ; images classiques limitées à 2560 px sur le côté le plus long, tandis que les captures longues et grands diagrammes au ratio > 2,5 sont plafonnés à 2048 px sur le petit côté et 16 MP au total pour garder un texte net ; les images de moins de 100 Kio sont ignorées et l'original est conservé si le gain sans redimensionnement est inférieur à 15 % ou si le fichier n'est pas réduit). Les points de terminaison d'API REST et MCP stockent directement les fichiers binaires transmis par le client sans transcodage côté serveur.
- **Priorité au mode hors ligne (Offline-First) & fréquence de synchronisation** : Les clients Web et de bureau téléversent automatiquement les modifications apportées aux notes après 30 secondes d'inactivité de frappe, et interrogent les modifications distantes toutes les 5 minutes lorsque l'application est visible ; le retour au premier plan de la fenêtre et l'actualisation manuelle restent instantanés. Ces paramètres sont configurables via `DEFERRED_MEMO_SYNC_DELAY_MS` et `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS` dans [`apps/web/src/lib/workspace-refresh.ts`](../../apps/web/src/lib/workspace-refresh.ts).

### Contribuer au code

Les contributions de la communauté sont chaleureusement bienvenues ! Veuillez garder à l'esprit les consignes suivantes :

- Veuillez consulter le [Guide de contribution](../../CONTRIBUTING.md) avant de soumettre du code.
- **Isolation de l'environnement de déploiement** : Si votre Fork GitHub sert également à déployer EdgeEver, conservez sa branche `main` propre et exclusivement dédiée au déploiement. Créez une branche distincte à partir de la branche officielle `upstream/main` pour vos fonctionnalités, correctifs et pull requests ; ne développez pas et n'exécutez pas Sync fork directement sur la branche `main` de déploiement.

---

## Communauté et retours

- **Tickets & suggestions** : Pour signaler des bugs, proposer des fonctionnalités ou poser des questions sur le déploiement, veuillez ouvrir un ticket sur [GitHub Issues](https://github.com/tianma-if/edgeever/issues) afin d'enrichir la base de connaissances consultable par la communauté.

### Communauté Telegram

Bienvenue dans la communauté EdgeEver, réunissant développeurs et créateurs explorant le vibe coding et l'IA. Rejoignez-nous pour échanger sur la productivité de pointe propulsée par l'IA et les meilleures pratiques pour vos bases de connaissances personnelles.

👉 [Rejoindre le groupe Telegram d'EdgeEver](https://t.me/+GvKYnL37feUwOTNl)

## Projets associés

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) — Un lecteur de livres numériques open source et multiplateforme du même auteur, doté du support MCP natif et de la synchronisation automatique des extraits et statistiques de lecture vers EdgeEver.

## Liens partenaires

- [LINUX DO](https://linux.do/) — Une communauté d'échange sur les technologies et les projets open source.

<a id="sponsor--support"></a>
<a id="parrainage-et-soutien"></a>
## Parrainage et soutien

**Que se passe-t-il si un projet uniquement porté par la passion s'essouffle et n'est plus maintenu ?**

Le cœur logiciel d'EdgeEver et ses capacités d'auto-hébergement **resteront toujours gratuits et open source sous licence AGPL-3.0**, sans retrait de fonctionnalités existantes et avec un export natif des données sans perte garanti. Pour financer durablement le développement à temps plein sur toutes les plateformes (Web, macOS, Windows, Linux, iOS, Android), nous proposons **[EdgeEver Cloud officiel](https://edgeever.org/en/pricing/?ref=gh-readme-sponsor)** aux utilisateurs ne souhaitant pas auto-héberger (aux côtés de futurs modules créateurs optionnels tels que la publication multiplateforme et des modèles visuels et de sites soignés).

**S'abonner au Cloud officiel est la façon la plus directe de soutenir la maintenance open source sur le long terme :**

- **[EdgeEver Cloud officiel](https://app.edgeever.app/?ref=gh-readme-sponsor)** — sans configuration ni maintenance, pass annuel unique sans renouvellement automatique
- **[Soutenir EdgeEver](../sponsor.md)** — Don ponctuel volontaire via WeChat Pay ou Alipay
- **[Parrains et partenaires](../partners.md)** — Soutien en infrastructure, outils de développement, services ou partenariats communautaires

## Remerciements

- La conception du produit de prise de notes d'EdgeEver s'est également inspirée de l'expérience utilisateur publiquement accessible d'outils de prise de notes reconnus tels qu'[Evernote](https://evernote.com/) et [Notion](https://www.notion.com/). Les fonctionnalités associées ont été conçues et développées de manière totalement indépendante par EdgeEver.
- La conception des notes de cartes mentales et de diagrammes visuels s'est inspirée de l'expérience utilisateur publiquement accessible d'[XMind](https://xmind.com/) et de [ProcessOn](https://www.processon.com/). Ces fonctionnalités ont été conçues et développées de manière indépendante par EdgeEver.
- L'espace de conception de posters d'EdgeEver s'inspire du projet [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design) créé par 向阳乔木 (joeseesun), et adapte ses modèles ainsi que son moteur typographique sous licence MIT.
- Les thèmes visuels et la typographie des cartes de partage d'images d'EdgeEver ont été inspirés par [Firefly Card (流光卡片)](https://fireflycard.shushiai.com/). Merci pour cette inspiration graphique.
- La publication WeChat en un clic et la mise en page des articles d'EdgeEver s'inspirent de [gzh-design-skill](https://github.com/isjiamu/gzh-design-skill) créé par isjiamu. Merci pour l'inspiration apportée à la mise en page et au design.

## Marques et utilisation de la marque

Le nom EdgeEver, son logo et les autres éléments d'identité de marque identifient le projet officiel. Les forks et versions modifiées peuvent indiquer qu'ils sont basés sur EdgeEver, mais ne doivent en aucun cas suggérer une affiliation officielle ou induire les utilisateurs en erreur. La licence open source ne confère aucun droit d'utilisation de marque ; tout autre usage nécessite l'autorisation écrite préalable des mainteneurs du projet. Pour les directives complètes—y compris les règles de marque lors de la distribution de clients modifiés ou d'intégrations tierces—consultez [TRADEMARK.md](../../TRADEMARK.md).

## Clause de non-responsabilité

EdgeEver est une application de prise de notes open source indépendante, développée et maintenue par des contributeurs individuels et la communauté. Elle n'est en aucun cas affiliée, autorisée, sponsorisée ou approuvée par Evernote Corporation ou ses filiales.

EdgeEver est un logiciel auto-hébergé. À l'exception des instances de démonstration officielles, les mainteneurs du projet n'hébergent, ne contrôlent ni n'examinent le contenu des utilisateurs. Les contenus stockés ou affichés par une instance relèvent de la seule responsabilité de ses utilisateurs ou administrateurs et ne reflètent pas les opinions des mainteneurs.

Les plugins et thèmes tiers ou communautaires sont développés et maintenus de manière indépendante par leurs auteurs respectifs et ne sont affiliés ni à EdgeEver ni à ses mainteneurs. Leur référencement dans le catalogue ne constitue ni un aval officiel ni une garantie ; les mainteneurs déclinent toute responsabilité quant à leur sécurité, leur légalité ou les risques liés à leur utilisation—veuillez vérifier la source avant toute installation ou activation.

## Contributeurs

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
