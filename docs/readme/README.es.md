<div align="center">
  <h1>
    <img src="../../assets/brand/edgeever-icon.svg" alt="Logo de EdgeEver" width="48" align="absmiddle" /> EdgeEver
  </h1>
  <p>
    <b>Aplicación de notas nativa de IA y alternativa a Notion/Obsidian/Evernote. Sincronización instantánea en todas las plataformas, notas enriquecidas (tablas, pizarras, mapas mentales, diagramas, pósteres), conectores externos, web clipper y MCP. Listo para usar al instante, o autoalojado en Cloudflare o Docker.</b>
  </p>
  <p>
    <a href="https://github.com/tianma-if/edgeever/stargazers"><img src="https://img.shields.io/github/stars/tianma-if/edgeever?style=social" alt="Estrellas en GitHub" /></a>
    <a href="https://github.com/tianma-if/edgeever/network/members"><img src="https://img.shields.io/github/forks/tianma-if/edgeever?style=social" alt="Forks en GitHub" /></a>
    <a href="https://github.com/tianma-if/edgeever/releases"><img src="https://img.shields.io/github/downloads/tianma-if/edgeever/total?style=social&amp;logo=github&amp;label=Release%20Downloads" alt="Descargas de archivos de GitHub Releases" /></a>
    <a href="https://github.com/tianma-if/edgeever/pkgs/container/edgeever"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fghcr-badge.elias.eu.org%2Fapi%2Ftianma-if%2Fedgeever%2Fedgeever&query=downloadCount&style=social&logo=docker&label=Docker%20Pulls" alt="Descargas de Docker" /></a>
    <a href="https://www.producthunt.com/products/edgeever?utm_source=other&utm_medium=social"><img src="https://img.shields.io/badge/Product%20Hunt-ea532a?style=social&logo=product-hunt" alt="Product Hunt" /></a>
    <a href="https://hellogithub.com/repository/tianma-if/edgeever" target="_blank"><img src="https://api.hellogithub.com/v1/widgets/recommend.svg?rid=150fee4403f6433880bda91e9576ac06&claim_uid=TWNAjisURpnhL1l&theme=small" alt="Destacado en HelloGitHub" /></a>
    <a href="#patrocinio-y-soporte"><img src="https://img.shields.io/badge/Sponsor-EdgeEver-ea4aaa?logo=github-sponsors" alt="Patrocinio y soporte" /></a>
  </p>
  <p>
    <a href="https://trendshift.io/repositories/82131" target="_blank"><img src="https://trendshift.io/api/badge/repositories/82131" alt="tianma-if/edgeever | Trendshift" width="250" height="55" /></a>
  </p>
  <p>
    <a href="../../README.zh-CN.md">简体中文</a> | <a href="README.zh-TW.md">繁體中文</a> | <a href="../../README.md">English</a> | <b>Español</b> | <a href="README.de.md">Deutsch</a> | <a href="README.fr.md">Français</a> | <a href="README.ja.md">日本語</a> | <a href="README.pl-PL.md">Polski</a> | <a href="README.ru.md">Русский</a> | <a href="README.vi.md">Tiếng Việt</a> | <a href="README.ar.md">العربية</a>
  </p>
  <p>
    <strong><a href="https://app.edgeever.app/?ref=gh-readme-nav">🚀 Empezar gratis</a></strong> &nbsp;|&nbsp;
    <a href="#despliegue">🛠️ Autoalojamiento</a> &nbsp;|&nbsp;
    <a href="#clientes-y-extensiones">📱 Clientes y extensión</a> &nbsp;|&nbsp;
    <a href="../note-migration-guide.en-US.md">📥 Migrar notas</a> &nbsp;|&nbsp;
    <a href="https://t.me/+GvKYnL37feUwOTNl"><img src="../../assets/readme/community/telegram.svg" alt="Telegram" width="16" height="16" align="absmiddle" /> Telegram</a>
  </p>
  <p align="center">
    <a href="https://app.edgeever.app/?ref=gh-readme-hero">
      <img src="../../assets/readme/edgeever-hero-v8-en.png" alt="Vista previa del espacio de trabajo de EdgeEver — Empezar gratis" width="800" />
    </a>
  </p>
</div>

EdgeEver es un espacio de trabajo moderno y de código abierto para notas y bases de conocimiento. Conserva el flujo de trabajo de productividad clásico y altamente eficiente de tres paneles (Vista de árbol · Lista de notas · Editor), al tiempo que ofrece una arquitectura de datos abierta e integración fluida con agentes de IA para un control total y una productividad inteligente.

> [!TIP]
> **[Listo para usar](https://app.edgeever.app/?ref=gh-readme-top)**: inicia sesión y disfruta al instante de sincronización en escritorio, móvil y web (2 dispositivos activos en Free, ilimitados en Pro / Ultra), actualizaciones automáticas y copias de recuperación en la nube.  
> 🎉 **Oferta de Año Nuevo -25%** (hasta el 15/01/2027): ~~$48~~ **$36/año** ($3/mes, pase anual único **sin renovación automática** y reembolso íntegro en 14 días) · [Ver precios](https://edgeever.org/en/pricing/?ref=gh-readme-top)
>
> **¿Prefieres autoalojarlo?** Totalmente open source: despliégalo en tu cuenta de Cloudflare o en tu VPS / NAS mediante Docker ([Guía de despliegue](#despliegue)). Si EdgeEver te resulta útil, ¡considera darle una ⭐ **Star**!

## Por qué EdgeEver

Muchos usuarios de **aplicaciones de notas y bases de conocimiento personales** solo buscan una base de conocimiento **fiable, abierta y rápida**. Sin embargo, las soluciones convencionales actuales presentan inconvenientes:

* **Evernote**: Ofrece la experiencia de sincronización en la nube multidispositivo más fluida y transparente. Sin embargo, a medida que evolucionó hacia una suite comercial repleta de funciones, los anuncios y complementos se multiplicaron mientras aumentaba el consumo de recursos. Mientras tanto, las cuotas del plan gratuito se redujeron, las suscripciones premium de IA se encarecieron y sigue siendo difícil de integrar en flujos de trabajo de IA privados y autoalojados modernos.
* **Obsidian**: Archivos Markdown abiertos, núcleo de código cerrado. La sincronización oficial requiere una suscripción continua por capacidad y número de bóvedas, y la de terceros (iCloud, WebDAV, Git, etc.) es tediosa y propensa a conflictos; limitada por la sincronización basada en directorios locales y las restricciones en segundo plano de móviles, difícilmente logra la experiencia fluida y transparente de las notas nativas en la nube (además de carecer de un espacio web completo). Depender del escaneo local provoca retrasos notables en el arranque en frío y en las búsquedas al superar miles de notas o añadir plugins; mezclar adjuntos con notas infla las bóvedas, ralentiza la sincronización móvil y deja archivos huérfanos. También carece de un Remote MCP en la nube listo para usar que permita a agentes de IA en cualquier dispositivo leer y escribir notas directamente en cualquier momento. Sumado a una interfaz tipo IDE y una curva de aprendizaje centrada en configurar plugins, resulta demasiado pesado para quienes buscan una app lista para usar y capturar ideas en cualquier momento.
* **Notion**: Combina documentos, bases de datos y colaboración en equipo en un solo lugar, pero es completamente cerrado y está fuertemente atado a su nube oficial sin opción de autoalojamiento. Su arquitectura de bloques dependiente de la nube deriva en un soporte sin conexión limitado y cargas lentas en páginas largas o bases de datos grandes, mientras que los planes de pago y los complementos de IA resultan costosos; todo ello lo vuelve demasiado pesado para bases de conocimiento personales que priorizan rapidez, fiabilidad sin conexión y control total de los datos (en lugar de wikis pesadas de colaboración en tiempo real para equipos, EdgeEver se centra en flujos personales rápidos con tablas multidimensionales nativas y notas enriquecidas).
* **Joplin**: Una veterana aplicación de notas de código abierto con tres paneles, pero su diseño visual y su experiencia de edición parecen haberse quedado estancados hace más de una década, careciendo de fluidez y acabado moderno. La sincronización oficial rápida (Joplin Cloud) requiere suscripción de pago; la sincronización gratuita mediante WebDAV o discos en la nube se basa en sondeos archivo por archivo que se vuelven lentos en dispositivos móviles a medida que crecen las notas y los adjuntos, mientras que autoalojar Joplin Server requiere mantener tu propio servidor sin opción serverless de coste cero. También carece de un espacio de trabajo web completo en el navegador y de capacidades nativas para agentes de IA (MCP/ACP).
* **Memos y notas cronológicas (flomo)**: Limpias y sencillas, pero sus diseños de línea de tiempo difieren fundamentalmente de la productividad estructurada de un flujo de trabajo clásico de tres paneles.
* **SiYuan**: Potente y con soporte para autoalojamiento, pero su interfaz e interacción se acercan más a bases de conocimiento densas al estilo de Obsidian que a la experiencia intuitiva de tres paneles de las aplicaciones comerciales tradicionales de notas en la nube, y su arquitectura granular a nivel de bloques también impone una carga cognitiva notable para capturas diarias rápidas y redacción de texto continuo. Además, carece de un nivel de despliegue serverless verdaderamente gratuito, y la sincronización multidispositivo depende de suscripciones oficiales de pago o de pagar extra para desbloquear las funciones de sincronización S3/WebDAV con tu propio almacenamiento.
* **AFFiNE**: Al fusionar documentos con pizarras infinitas, AFFiNE es el portaaviones pesado del mundo open source; sin embargo, para las notas diarias la mayoría busca un ágil escúter eléctrico, sin gasto de combustible y siempre listo. Como SiYuan mencionado arriba, añade peso al uso cotidiano y el formato de pizarra dificulta la portabilidad en Markdown puro; en cuanto a sincronización, su nube gratuita limita el almacenamiento, el tamaño por archivo y el historial (exigiendo suscripción para ampliarlos), mientras que el autoalojamiento requiere mantener una pila multiservicio como PostgreSQL y Redis.

**EdgeEver llena este vacío**: Todo el stack es de código abierto, ofreciendo una **sincronización instantánea en la nube multidispositivo, de baja latencia y sin fricciones**, con total libertad para autoalojarlo de forma gratuita. Mantiene el diseño de tres paneles que ya conoces, permanece ágil y ligero incluso con más de 10 000 notas, e integra agentes de IA nativos con despliegue a coste cero.

<a id="all-platform-clients--browser-extension"></a>
<a id="clientes-y-extensiones"></a>
## Clientes en todas las plataformas y extensión de navegador

### Descargas de clientes

<p>
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/macos.svg" alt="Descargar EdgeEver para macOS" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/windows.svg" alt="Descargar EdgeEver para Windows" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://github.com/tianma-if/edgeever/releases/latest"><img src="../../assets/readme/platforms/tux.svg" alt="Descargar la vista previa de EdgeEver AppImage para Linux x86_64" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://play.google.com/store/apps/details?id=org.edgeever.mobile&hl=es"><img src="../../assets/readme/platforms/google-play.svg" alt="Descargar EdgeEver para Android desde Google Play" width="40" height="40" /></a>&nbsp;&nbsp;
  <a href="https://apps.apple.com/es/app/edgeever/id6792625631"><img src="../../assets/readme/platforms/app-store.svg" alt="Descargar EdgeEver para iOS desde App Store" width="40" height="40" /></a>
</p>

> La aplicación para iOS requiere un Apple ID registrado fuera de China continental.

### Extensión de captura web para navegadores (Web Clipper)

<p>
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/chrome/chrome.svg" alt="Instalar EdgeEver Web Clipper para Google Chrome" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://chromewebstore.google.com/detail/edgeever-web-clipper/gjadpfmanienmlofajibkfkkpfdkclgo"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/edge/edge.svg" alt="Instalar EdgeEver Web Clipper para Microsoft Edge" width="36" height="36" /></a>&nbsp;&nbsp;
  <a href="https://addons.mozilla.org/firefox/addon/edgeever-web-clipper/"><img src="https://raw.githubusercontent.com/alrra/browser-logos/58881b84c4d73adc03c06fa2c275a7abee02d935/src/firefox/firefox.svg" alt="Instalar EdgeEver Web Clipper para Firefox" width="36" height="36" /></a>
</p>

- Extrae Markdown limpio de artículos web, captura texto e imágenes seleccionados o recorta regiones personalizadas de páginas web directamente en tu instancia autoalojada; tras guardar, puedes ajustar el cuaderno de destino y las etiquetas directamente en la ventana emergente.
- Captura estructurada profunda para más de 20 plataformas: redes sociales (X, Xiaohongshu, Instagram, WeChat, Jike, Douban, Threads, Bluesky), comunidades y foros (Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard Forums, Figma Forum, Shopify Community, V2EX, Hacker News, Medium, Substack, Juejin, SSPAI), documentos en la nube (Feishu / Lark) y medios/podcasts (Bilibili, YouTube, Xiaoyuzhou).

<a id="features"></a>
## Matriz de funciones y capacidades

Un espacio de trabajo integral que conecta la captura de inspiración, la creación profunda y la consolidación del conocimiento (👉 **[Explora 20 casos prácticos paso a paso con capturas de pantalla](../best-practices.md)**):

<p align="center">
  <img src="../../assets/readme/edgeever-table-hero-en.png" alt="Vista previa de tabla multidimensional de EdgeEver" width="800" />
  <br />
  <sub><em>Creada directamente con la tabla multidimensional nativa de EdgeEver: 6 vistas (Tabla, Galería, Tablero, Lista, Calendario y Gráfico), fórmulas y automatizaciones, notas por fila y formularios públicos sin inicio de sesión — lista para gestión de proyectos, calendarios editoriales, registros y bases personales.</em></sub>
</p>

| Módulo | Capacidades y funciones principales |
| :--- | :--- |
| **Escritura, organización y búsqueda** | • **Editor inmersivo de doble modo**: Espacio ajustable de 3 paneles, ajustes predefinidos de ancho y zoom en modo enfoque y edición multiventana en escritorio; alternancia instantánea entre WYSIWYG y Markdown, galería de plantillas, fórmulas matemáticas y químicas, bloques de código plegables, combinación/división de celdas y pegado directo de tablas de Excel/WPS, búsqueda y reemplazo con regex, plegado persistente del esquema e historial de versiones<br>• **Bloques multimedia incrustados y tipografía personalizada**: Inserta bloques de pizarra Excalidraw, tarjetas de marcadores externos, tarjetas de referencia a notas internas con anclas de encabezado y validación, y reproducción integrada de Bilibili / YouTube / vídeos directos; personaliza portadas, navegación por capítulos, paletas de texto, marcos Polaroid y espaciado por cuaderno o nota<br>• **Jerarquía infinita y búsqueda inteligente**: Árboles de carpetas sin límite, etiquetas, cuaderno inicial predeterminado, exclusión por cuenta de cuadernos en «Todas las notas», ordenación por arrastrar y soltar, combinación/movimiento por lotes y sincronización de URL del espacio de trabajo, junto con segmentación china, búsqueda flexible en servidor y réplicas sin conexión y filtros históricos<br>• **Gestión de grandes adjuntos y retorno automático**: Vista previa integrada de PDF y Word, reproducción nativa de vídeos en móvil con QuickLook / abrir en apps externas, limpieza por lotes de adjuntos y guardado automático al editar en apps nativas de escritorio; compresión inteligente de imágenes (preservando la nitidez de capturas largas) y subidas multiparte reanudables de 5 MiB hasta 1 GiB |
| **Notas ricas multimodales y visuales** | • **Tablas multidimensionales con IA, fórmulas, automatizaciones y formularios públicos**: Generación de bases de datos mediante prompts con **6 vistas integradas (Tabla, Tablero, Calendario, Galería, Lista y Gráfico)**; admite campos de fórmula, reglas de automatización, historial de cambios de propiedades por fila, notas de fila (páginas largas independientes por registro), agrupación, resúmenes de columna, selección múltiple por lotes, panel de detalle, paletas de colores para opciones, importación/exportación CSV y XLSX, vistas nativas en móvil y formularios públicos sin inicio de sesión<br>• **Pizarras nativas y lienzos incrustados (Excalidraw)**: Crea notas de pizarra independientes de lienzo infinito o incrusta bloques de pizarra interactivos dentro de documentos normales, con autoguardado y exportación a PNG, SVG y `.excalidraw`<br>• **Mapas mentales y diagramas de arquitectura con IA**: Mapas mentales interactivos (con imágenes en nodos, escalado proporcional y zoom independiente) y diagramas Mermaid en vivo (flujo, secuencia y arquitectura) con generación conversacional por IA<br>• **Infografías con IA y pósteres sobre lienzo**: Generación conversacional en un clic de líneas de tiempo, matrices comparativas y gráficos de cuadrantes, además de notas tipo póster nativas sobre lienzo editables con doble clic para portadas y tarjetas visuales |
| **Captura omnicanal, conectores y migración** | • **Recorte web y más de 20 plataformas**: Extrae artículos limpios, captura selecciones de texto/imágenes, recorta regiones de página y ajusta cuadernos/etiquetas tras guardar; analizadores dedicados para WeChat, Xiaohongshu, X, Instagram, Zhihu, Reddit, GitHub, LINUX DO, Appinn Forum, USCardForum, Blizzard Forums, Figma Forum, Shopify Community, Feishu Docs, Bilibili, YouTube y más<br>• **Protocolo abierto de conectores externos (`@edgeever/connectors`)**: Contrato abierto de conectores, credenciales cifradas, reglas de sincronización bidireccional, protección contra conflictos, insignias de origen y ejecución programada en escritorio, listo para proveedores propios o paquetes oficiales<br>• **Compartir móvil, captura rápida en escritorio y archivado de WeChat**: Guarda fotos, artículos y publicaciones ilustradas de WeChat desde el menú compartir del móvil; captura regiones de pantalla con atajo global de escritorio; archiva conversaciones combinadas de WeChat en un clic con marcas de tiempo, citas y multimedia<br>• **Migración en un clic desde terceros, Word y hojas de cálculo**: Importación nativa desde la interfaz gráfica para Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, carpetas Markdown, documentos Word (`.docx`) y hojas CSV / XLSX (como tablas multidimensionales), conservando jerarquías y adjuntos |
| **Publicación con estilo y difusión** | • **Sitios independientes de base de conocimiento y uso compartido interno**: Publica cuadernos completos en un clic como sitios web estáticos independientes con navegación en árbol, ordenación de capítulos por fecha y protección opcional por contraseña; comparte notas individuales o cuadernos completos en modo solo lectura con otras cuentas de la misma instancia<br>• **Enlaces compartidos de notas individuales**: Comparte notas con rutas personalizadas, contraseña, fecha de caducidad, contador de lecturas, modo de lectura ancho, esquema plegable, códigos QR y enlace directo a Markdown puro<br>• **Copiar como texto enriquecido**: Conserva el formato y las imágenes para pegarlos directamente en WeChat, Substack, Medium, blogs y otros editores<br>• **Exportación de imagen larga y múltiples formatos**: Temas de póster de imagen larga y avatares tipo monograma; exportación a imágenes de alta resolución, tarjetas de código, MD, HTML, PDF o XLSX |
| **IA y colaboración con agentes** | • **Asistente de IA integrado y BYOK**: IA en la barra lateral para resúmenes, corrección de estilo, traducciones y continuación automática de textos largos por partes; configuración guiada para OpenAI, Anthropic, Gemini y endpoints personalizados con encabezados personalizados cifrados y control de presupuesto de salida<br>• **Protocolos nativos para agentes (MCP y ACP)**: Remote MCP integrado (permisos globales o lista blanca por cuaderno, lectura/escritura completa de Markdown y vistas/fórmulas/automatizaciones de tablas, subida prefirmada y descarga/lectura de adjuntos, infografías/diagramas/pósteres y conectores externos); ACP en escritorio conecta directamente con Codex, Claude Code, Antigravity, OpenCode, OpenClaw, DeepSeek Harness, CodeBuddy, WorkBuddy, Hermes Agent, Grok Build y pi agent, con selector de modelo y nivel de razonamiento en la barra lateral<br>• **Grabación de voz integrada y transcripción multimedia**: Graba audio directamente en web y escritorio con transcripción automática opcional; extracción y segmentación de audio/vídeo en el cliente y control de velocidad en el reproductor de audio integrado |
| **Plugins y personalización avanzada** | • **Marketplace oficial de plugins y sincronización automática**: Marketplace oficial integrado (con búsqueda, ordenación y envío de plugins de código abierto de la comunidad), además de instalación en un clic desde GitHub o una URL de manifiesto, sincronizando automáticamente los plugins instalados y su estado de activación entre web y escritorio mediante tu espacio de trabajo (incluye plugins oficiales como `EdgeEver Tasks` y `EdgeEver AI Memory`)<br>• **API completa de plugins (`@edgeever/plugin-api`)**: Acceso programático a notas, plantillas, adjuntos, consultas de tareas entre notas, acciones y bloques incrustados (Embeds) del editor, navegación/paneles laterales, notificaciones, comandos globales, IA integrada (enrutable a agentes ACP locales en escritorio) y tareas programadas en escritorio<br>• **Temas sin código**: Paquetes de temas JSON declarativos que personalizan la interfaz y bloques de código en texto enriquecido (sincronizados entre ventanas de escritorio) |
| **Sincronización y base autoalojada** | • **Sincronización instantánea multiplataforma, prioridad sin conexión y 9 idiomas de interfaz**: Aplicaciones oficiales para Web, macOS, Windows, Linux, iOS y Android sin límite de dispositivos y con 9 idiomas integrados en todas las plataformas; las apps móviles incluyen menú `/` de comandos, esquema del documento, panel deslizable de cuadernos, edición al toque y vistas nativas de tablas; escritura fluida sin conexión con sincronización incremental sobre SQLite e importación/exportación ZIP sin pérdidas<br>• **Serverless de coste cero y autoalojamiento con Docker**: Ejecución 100% gratuita en Cloudflare (~150 000 notas cortas y ~50 000 imágenes), o despliegue de la misma base de código en un VPS / NAS privado con Docker en un clic<br>• **Ampliación de almacenamiento y alojamiento de imágenes**: Almacenamiento de objetos compatible con S3 (OSS) por instancia; subida directa mediante PicGo / PicList en escritorio y CloudFlare ImgBed en web y escritorio<br>• **Copia automática en escritorio y seguridad empresarial**: Copias locales programadas (múltiples instantáneas, cifrado opcional `.edgeever.enc` y réplica remota WebDAV, ofreciendo triple protección local + servidor + remota); aislamiento multicuenta con uso compartido interno de solo lectura, protección contra fuerza bruta, 2FA TOTP y gestión de sesiones |

## Más que notas

Más allá de las notas personales y la base de conocimiento, EdgeEver también puede escalar bajo demanda como:

- **Base de contenido automatizada con IA**: Combina MCP / ACP nativos, conectores externos, plugins programados y notas multiformato para impulsar un flujo completo desde la recopilación y generación hasta la revisión humana y publicación en un clic.
- **Entorno de trabajo personalizado**: Usa barras laterales y lienzos de trabajo mediante plugins para mezclar paneles, tablas multidimensionales y documentos nativos en espacios de gestión de proyectos, CRM ligero u operaciones (sin distracciones cuando no hay plugins instalados).

<a id="despliegue"></a>
## Primeros pasos

EdgeEver Cloud y la versión autoalojada ejecutan **exactamente las mismas funciones**, con exportación y migración sin pérdidas en ambas direcciones.

- **☁️ EdgeEver Cloud oficial (Ideal para empezar sin configurar nada)**  
  ¿No quieres configurar Cloudflare, añadir una tarjeta para activar R2, gestionar un dominio propio ni mantener un VPS / NAS? Inicia sesión y empieza a escribir al instante: incluye 10 GB (Pro) / 50 GB (Ultra) de almacenamiento, dominio aislado para enlaces públicos y copias de recuperación en la nube (**los datos de usuarios de pago nunca se eliminan automáticamente al vencer**).  
  Incluye un plan Free permanente; oferta de Año Nuevo -25% (hasta el 15/01/2027) desde **$36/año** (**pase anual único sin renovación automática** y 14 días de reembolso íntegro), además de ser la forma más directa de sostener el desarrollo open source a largo plazo.  
  👉 **[Empezar gratis →](https://app.edgeever.app/?ref=gh-readme-deploy)** · [Ver precios](https://edgeever.org/en/pricing/?ref=gh-readme-deploy)

- **🛠️ Autoalojamiento open source (Ideal si ya gestionas tu propia infraestructura)**  
  Si ya te manejas bien con Cloudflare y un dominio propio, o dispones de un VPS / NAS, sigue la guía de abajo para desplegarlo en unos minutos manteniendo todos tus datos en tu propia infraestructura.

Cloudflare es la opción recomendada para un despliegue sin servidor. Docker está disponible para usuarios que prefieran un VPS, NAS o servidor doméstico.

Para Cloudflare, elige cualquiera de las siguientes opciones de despliegue en línea:

### Opción A: Despliegue con un agente de IA (Recomendado)

Copia el siguiente prompt directamente en un agente de IA (como Codex, Claude Code, DeepSeek Harness, WorkBuddy, Antigravity, etc.). Durante la ejecución, si se requiere acceso a GitHub o Cloudflare, revisa los permisos solicitados y sigue las indicaciones para autorizar el acceso.

```text
Despliega EdgeEver íntegramente a través de GitHub y Cloudflare:
1. Haz un Fork de https://github.com/tianma-if/edgeever.
2. Crea la base de datos D1 `edgeever` y el bucket R2 `edgeever-resources` en Cloudflare.
3. En Workers & Pages, selecciona "Start with Hello World!" y crea y despliega un Worker
   provisional llamado `edgeever`. No conectes todavía ningún repositorio Git.
4. Añade la contraseña elegida por el usuario como el secreto de ejecución `EDGE_EVER_AUTH_PASSWORD`
   en Settings → Variables and Secrets, y despliega el secreto (preferiblemente de al menos
   32 caracteres). El nombre de usuario predeterminado es `admin`.
5. Solo después de desplegar el secreto, abre en este Worker Settings → Builds → Connect
   y conecta la rama `main` del Fork.
6. En Settings → Builds → API token de este Worker, selecciona o crea el token de API de Cloudflare utilizado para el despliegue, con permisos de lectura/edición de D1 para la cuenta de destino.
7. En el repositorio de GitHub del Fork, abre Actions → Update deployed EdgeEver, activa el flujo de trabajo si se te solicita y selecciona Run workflow en `main`. Tras confirmar en Cloudflare que la compilación correspondiente se completó con éxito y el despliegue finalizó, verifica `/api/health` y `/api/openapi.json`, y luego inicia sesión con el nombre de usuario y la contraseña de administrador.
   Este flujo de trabajo sincronizará automáticamente futuras versiones estables y correcciones.
```

> Requisitos detallados: [Despliegue en Cloudflare con agente de IA](../agent-deploy-cloudflare.md).

### Opción B: Despliegue manual en línea

<details>
<summary>📖 Haz clic para desplegar: Guía de despliegue manual en la web en 7 pasos</summary>

Completa los siguientes 7 pasos en la web estrictamente en orden:

1. **Hacer Fork del repositorio**: Haz clic en **Fork** en la parte superior derecha de GitHub para bifurcar EdgeEver en tu cuenta personal (también puedes dejar una **Star** para encontrar fácilmente el repositorio oficial y sus novedades).
2. **Crear recursos en Cloudflare**: Crea la base de datos D1 `edgeever` y el bucket R2 `edgeever-resources`.
3. **Crear el Worker**: En Cloudflare Workers & Pages, selecciona Create application → Start with Hello World! para crear y desplegar un Worker provisional llamado `edgeever`. No conectes todavía ningún repositorio Git.
4. **Configurar la contraseña de administrador**: En Settings → Variables and Secrets del Worker, añade `EDGE_EVER_AUTH_PASSWORD` con el tipo Secret y haz clic en Deploy. Su valor es la contraseña de inicio de sesión elegida, preferiblemente de al menos 32 caracteres. Completa esto antes de conectar el Fork.
5. **Conectar el Fork**: En Settings → Builds → Connect del Worker existente, selecciona el Fork y la rama de producción `main`.
6. **Configurar permisos de despliegue**: En Settings → Builds → API token de este Worker, selecciona o crea el token de API de Cloudflare utilizado para el despliegue, con permisos de lectura/edición de D1 para la cuenta de destino.
7. **Compilar y verificar**: En el repositorio de GitHub del Fork, abre Actions → Update deployed EdgeEver, activa el flujo de trabajo si se te solicita y selecciona Run workflow en `main`. Tras confirmar en Cloudflare que la compilación correspondiente tuvo éxito y el despliegue finalizó, comprueba que `/api/health` devuelva `200` y verifica el inicio de sesión. Este flujo de trabajo sincronizará automáticamente futuras versiones estables y correcciones.

> 📖 Para consultar las instrucciones completas paso a paso y los detalles de configuración, consulta la [Guía de despliegue en línea](../deploy-cloudflare-button.md).

</details>

<details>
<summary>📌 Ver notas sobre el despliegue en Cloudflare (dominio personalizado y cuota gratuita de R2)</summary>

> **Dominio personalizado y acceso**: Tras el despliegue, puedes utilizar directamente el dominio predeterminado `*.workers.dev` asignado por Cloudflare, o vincular tu propio dominio personalizado en la configuración del Worker en **Settings → Domains & Routes**.
>
> **Activación de Cloudflare R2**: Aunque Cloudflare R2 ofrece una generosa [cuota de almacenamiento gratuita](https://developers.cloudflare.com/r2/pricing/#free-tier) en la que las cargas de trabajo de toma de notas se mantienen por completo, primero debes activar una suscripción a R2 y añadir un método de pago. Se recomienda usar una tarjeta **Visa / Mastercard** (con pagos internacionales en línea habilitados) o **PayPal** (consulta los [métodos de pago admitidos por Cloudflare](https://developers.cloudflare.com/billing/get-started/update-billing-info/#supported-payment-methods)).

</details>

### Opción C: Docker en un VPS o NAS

Docker ejecuta la misma interfaz, rutas de API, servicios, autenticación, implementación de MCP y migraciones que Cloudflare. El contenedor utiliza SQLite con archivos locales o almacenamiento de adjuntos compatible con S3, y es compatible con `amd64` y `arm64`. Consulta [Desplegar EdgeEver con Docker](../deploy-docker.md) y [Arquitectura de autoalojamiento y Docker](../self-hosting-architecture.md).

Utiliza el instalador alojado en GitHub y la imagen oficial de GHCR:

```sh
curl -fsSL https://edgeever.org/install.sh | bash
```

El comando descarga la imagen más reciente, genera una contraseña de administrador e inicia EdgeEver con Docker Compose.

Consulta la [guía de despliegue con Docker](../deploy-docker.md) para el despliegue manual y la configuración.

Tras la instalación, las actualizaciones se ejecutan automáticamente cada día de forma predeterminada. Para actualizar manualmente, ejecuta `~/edgeever/update.sh` en el servidor de despliegue.

---

## Configuración avanzada y administración

### Copia de seguridad, exportación y migración de datos

Ya sea para copias de seguridad rutinarias, migraciones fluidas entre instancias o para cambiar desde otras plataformas de notas, EdgeEver ofrece una movilidad de datos completa y fiable:

- **Copia de seguridad y restauración nativa de EdgeEver**: En la aplicación, ve a **Perfil** -> **Importar y exportar** para exportar o importar un archivo ZIP de EdgeEver en cualquier momento. El directorio descomprimido `notes/` conserva archivos Markdown de texto plano legibles y adjuntos para su archivado local o lectura directa, mientras que los metadatos estructurados internos permiten una restauración completa y sin pérdidas en diferentes instancias de EdgeEver. Al importar, se conservan los datos no relacionados existentes en la instancia de destino y se sobrescriben automáticamente los registros que coincidan en ID.
- **Copia de seguridad automática programada y réplica remota en escritorio**: En **Copia de seguridad e importación** de la aplicación de escritorio, puedes activar copias locales programadas (semanales o mensuales) con carpeta personalizada, número de instantáneas retenidas y generación automática de archivos ZIP estándar o archivos cifrados `.edgeever.enc` cuando cambia el contenido, además de subida automática por WebDAV a un NAS o almacenamiento compatible tras cada copia local.
- **Migración fluida desde aplicaciones de terceros, Word y hojas de cálculo**: Ya sea importando mediante la interfaz gráfica nativa con un solo clic (compatible con notas completas, jerarquías y adjuntos de Evernote, Obsidian, Notion, SiYuan, flomo, Joplin, archivos/carpetas Markdown genéricos, documentos Word (`.docx`) y hojas de cálculo CSV / XLSX convertidas en notas de tabla multidimensional) o migrando desde Memos y otras plataformas mediante AI Agent y MCP, EdgeEver garantiza una transferencia de datos fluida y verificada. Consulta la [Guía de migración de notas de terceros](../note-migration-guide.en-US.md).

### Integración con IA y el protocolo MCP

Crea un token de API en **Perfil** -> **API / MCP** (con acceso global de solo lectura/lectura-escritura o permisos granulares por lista blanca de cuadernos) y copia la configuración de Remote MCP con un solo clic para permitir que agentes de IA como Claude Code, Codex, OpenCode, DeepSeek Harness y Antigravity gestionen de forma segura tu base de conocimiento dentro de los permisos concedidos. EdgeEver admite CRUD completo para notas de texto (lectura/escritura centrada en Markdown con subida prefirmada, vinculación atómica y lectura/descarga de adjuntos), notas de tablas multidimensionales (incluyendo vistas, fórmulas y automatizaciones), notas de diagramas visuales (mapas mentales, diagramas de flujo y esquemas de arquitectura), notas infográficas y notas tipo póster nativas. Los agentes también pueden gestionar la jerarquía de cuadernos, etiquetas, archivos adjuntos, historial de versiones, plantillas de notas, instrucciones de IA y conectores externos como Notion y Feishu Docs.

Para la configuración de clientes, los niveles de acceso de los tokens, la resolución de problemas y reglas sugeridas para agentes, consulta [Using EdgeEver with MCP clients](../mcp-guide.md) (en inglés).

> 💡 **Inspiración:**
> Convierte a la IA en tu verdadero orquestador de conocimiento y copiloto creativo: transforma conceptos al instante en mapas mentales interactivos, diagramas de flujo, diagramas de arquitectura y tablas estructuradas, mientras proporcionas contexto privado a tus agentes de IA. Combinado con la potente edición de texto enriquecido y la elegante tipografía de EdgeEver, el contenido asistido por IA se convierte en activos de conocimiento bellamente estructurados, refinados y listos para publicar.

### Inicio de sesión multicuenta, uso compartido interno y gestión del almacenamiento

Una vez desplegada, una sola instancia admite el inicio de sesión de múltiples cuentas y el uso compartido de solo lectura entre miembros.

El administrador de la instancia puede crear, deshabilitar, eliminar permanentemente o restablecer cuentas de miembros en **Perfil** -> **Cuentas de usuario**. Cada miembro obtiene de forma predeterminada un espacio de trabajo personal totalmente aislado (cuadernos, notas, adjuntos, Papelera, importación/exportación y tokens MCP), y puede compartir notas individuales o cuadernos completos en modo solo lectura con otros miembros de la misma instancia desde la vista **Compartido conmigo**. Un intuitivo panel de control de uso del almacenamiento proporciona visibilidad en tiempo real del espacio consumido por los archivos adjuntos en toda la instancia, así como por cada cuenta individual.

### Ampliación del almacenamiento y alojamiento de imágenes de terceros

- **Almacenamiento de objetos OSS**: Conecta almacenamiento de objetos compatible con S3 a tu instancia para ampliar con flexibilidad el espacio de archivos adjuntos.
- **PicGo / PicList**: La aplicación de escritorio permite subir imágenes a alojamientos de terceros o autoalojados mediante un servicio PicGo / PicList local o remoto.
- **CloudFlare ImgBed**: Tanto la aplicación de escritorio como la versión web admiten la subida directa de imágenes a una instancia autoalojada de [CloudFlare ImgBed](https://github.com/MarSeventh/CloudFlare-ImgBed).

### Plugins y temas

Las aplicaciones web y de escritorio incluyen un marketplace oficial de plugins integrado (con búsqueda, ordenación y envío mediante PR de GitHub en un clic para extensiones de código abierto de la comunidad), además de instalación en un clic desde GitHub o una URL de manifiesto, sincronizando automáticamente plugins, temas y su estado de activación entre web y escritorio a través de tu espacio de trabajo (incluidos plugins oficiales como `EdgeEver Tasks` y `EdgeEver AI Memory`). Los desarrolladores pueden ampliar capacidades de barra lateral, editor, consultas de tareas e IA (enrutable a agentes ACP locales en escritorio) mediante `@edgeever/plugin-api` o crear paquetes de temas JSON declarativos; consulta la [guía de desarrollo de plugins](../plugin-development.md) y la [política de publicación en el marketplace](../plugin-marketplace-policy.md).

---

## Guía para desarrolladores y contribuciones

### Inicio rápido

```sh
bun install
bun run dev
```

El entorno de desarrollo local inicia sesión automáticamente; las bases de datos nuevas utilizan `owner` / `edgeever-local-dev`. Cierra sesión para probar la pantalla de inicio de sesión.

### Arquitectura y stack tecnológico

#### Stack tecnológico

- Monorepositorio basado en Bun con Web, API, clientes multiplataforma, sitio oficial, conectores y paquetes de API de plugins.
- Frontend: Vite, React, React Router, TanStack Query, Tailwind CSS, shadcn/ui y Radix UI.
- Editor: TipTap / ProseMirror con soporte para Markdown.
- App de Android: Expo + React Native en `apps/mobile`, con almacenamiento local SQLite y sincronización incremental.
- App de iOS: SwiftUI nativo en `apps/ios` (iOS 17+), con un EditorBundle de TipTap empaquetado, réplica local/bandeja de salida en GRDB y diseño alineado con Android.
- App de escritorio nativa: Electron + sidecar en Rust que combina una experiencia multiplataforma coherente con servicios locales de datos de alto rendimiento; SQLite permite edición sin conexión, sincronización incremental al volver a conectarse y copias de seguridad locales.
- Web clipper: Manifest V3, Mozilla Readability y Turndown para Chrome, Microsoft Edge y Firefox.
- Backend: una aplicación de negocio unificada con Hono/Zod con API REST y Remote MCP; Cloudflare utiliza Workers/D1/R2, mientras que Docker utiliza Bun/SQLite/archivos locales o S3.
- Sitio oficial: Sitio estático con Astro en `apps/site`, desplegable en Cloudflare Pages.

#### Estructura del proyecto

<details>
<summary>📁 Desplegar para ver: Estructura del proyecto en monorepositorio</summary>

```text
apps/web          Frontend con Vite + React, borradores sin conexión y cola de sincronización
apps/extension    Web clipper Manifest V3 para Chrome/Edge/Firefox
apps/api          Cloudflare Worker + API Hono, endpoint de MCP
apps/mobile       App para Android con Expo + React Native
apps/ios          App nativa para iOS con SwiftUI (TipTap EditorBundle, GRDB)
apps/desktop      Shell de escritorio en Electron, puente de precarga y empaquetado nativo
apps/site         Sitio web oficial en Astro, desplegable de forma independiente
packages/client   Cliente de API compartido para aplicaciones web y móviles
packages/connectors
                  Contratos abiertos de conectores externos, registro y suite de pruebas
packages/image-host
                  Adaptadores de subida a alojamientos de imágenes de terceros (CloudFlare ImgBed, etc.)
packages/plugin-api
                  Contratos de API y utilidades de manifiesto para desarrollo de plugins y temas
packages/public-network
                  Validación de peticiones a redes públicas y utilidades de políticas de seguridad
packages/shared   Tipos compartidos, esquemas Zod, catálogos i18n, compresión de imágenes y conversión TipTap / Markdown
packages/wrangler Wrapper de CLI de Cloudflare Wrangler en el workspace
crates/desktop-sidecar
                  Sidecar en Rust para SQLite local, datos sin conexión, copias de seguridad y recursos
scripts           Wrapper de Wrangler, hash de contraseñas, CLI, puente stdio de MCP, importación ENEX de Evernote
migrations        Migraciones de base de datos D1/SQLite compartidas (solo adición)
docs              Documentación de arquitectura, migración y despliegue
.github/workflows CI para web, móvil, iOS, empaquetado de escritorio, despliegue y lanzamientos
wrangler.toml     Configuración de Cloudflare Workers, Assets, D1 y R2
```

</details>

#### Modelo de almacenamiento de datos

EdgeEver conserva el contenido de las notas simultáneamente en tres formatos para equilibrar el rendimiento de edición, la portabilidad abierta y la velocidad de búsqueda de texto completo:

```text
content_json      Documento TipTap/ProseMirror, la fuente de verdad del editor
content_markdown  Interoperabilidad con API, agentes, exportación y ecosistema externo
content_text      Búsqueda de texto completo, generación de resúmenes e indexación
```

### Mecanismos clave y decisiones de diseño

- **Compresión silenciosa multiplataforma y nitidez en capturas largas**: Para evitar consumir cuota de cómputo en entornos serverless como Cloudflare Workers, la compresión de imágenes se ejecuta de forma unificada en los clientes Web, escritorio, Android e iOS antes de la subida mediante políticas compartidas en `packages/shared` (convirtiendo PNG/JPEG/WebP/AVIF a WebP; imágenes normales limitadas a 2560 px en el lado mayor, mientras que capturas largas y diagramas anchos con relación de aspecto > 2,5 se limitan a 2048 px en el lado menor y 16 MP totales para mantener el texto nítido; se omiten imágenes menores de 100 KiB y se conserva el original si el ahorro sin reescalar es inferior al 15 % o el resultado no es menor). Los endpoints de la API REST y MCP almacenan directamente los binarios proporcionados por el cliente sin transcodificación en el servidor.
- **Prioridad sin conexión (Offline-First) y frecuencia de sincronización**: Los clientes Web y de escritorio suben automáticamente las modificaciones de notas tras 30 segundos de inactividad de escritura, y comprueban cambios remotos cada 5 minutos mientras la ventana permanece visible; al recuperar el foco o actualizar manualmente, la sincronización es inmediata. Estos parámetros son configurables a través de `DEFERRED_MEMO_SYNC_DELAY_MS` y `BACKGROUND_WORKSPACE_REFRESH_INTERVAL_MS` en [`apps/web/src/lib/workspace-refresh.ts`](../../apps/web/src/lib/workspace-refresh.ts).

### Contribuir con código

¡Las contribuciones de la comunidad son muy bienvenidas! Por favor, ten en cuenta las siguientes pautas:

- Consulta la [Guía de contribución](../../CONTRIBUTING.md) antes de enviar código.
- **Aislamiento del despliegue**: Si tu Fork de GitHub también se utiliza para desplegar EdgeEver, mantén su rama `main` limpia y dedicada exclusivamente al despliegue. Crea una rama independiente a partir de `upstream/main` oficial para funciones/correcciones y pull requests; no desarrolles ni ejecutes Sync fork directamente en la rama `main` de despliegue.

---

## Comunidad y comentarios

- **Problemas y sugerencias**: Para informar de errores, solicitar funciones y resolver dudas sobre el despliegue, envíalos a [GitHub Issues](https://github.com/tianma-if/edgeever/issues) para ayudar a la comunidad a crear soluciones indexables y consultables.

### Comunidad de Telegram

Te damos la bienvenida a la comunidad de EdgeEver, un punto de encuentro para desarrolladores y creadores que exploran el vibe coding y la IA. Únete a nosotros para debatir sobre productividad de vanguardia con IA y mejores prácticas para bases de conocimiento personales.

👉 [Unirse al grupo de Telegram de EdgeEver](https://t.me/+GvKYnL37feUwOTNl)

## Proyectos relacionados

- [Leeef Reader](https://github.com/tianma-if/leeef-reader) — Un lector de libros electrónicos multiplataforma y de código abierto del mismo autor, compatible con MCP nativo y sincronización automática de extractos y estadísticas de lectura con EdgeEver.

## Enlaces de interés

- [LINUX DO](https://linux.do/) — Una comunidad para compartir tecnología y proyectos de código abierto.

<a id="patrocinio-y-soporte"></a>
## Patrocinio y soporte

**¿Qué pasa si un proyecto mantenido solo por pasión se agota y deja de recibir mantenimiento?**

El núcleo de EdgeEver y sus capacidades de autoalojamiento **seguirán siendo siempre gratuitos y de código abierto bajo AGPL-3.0**, sin retirar funciones existentes y con exportación nativa de datos sin pérdidas garantizada. Para financiar de forma sostenible el desarrollo a tiempo completo en todas las plataformas (Web, macOS, Windows, Linux, iOS, Android), ofrecemos **[EdgeEver Cloud oficial](https://edgeever.org/en/pricing/?ref=gh-readme-sponsor)** para quienes prefieren no autoalojar (junto con próximos complementos opcionales para creadores como publicación multiplataforma y plantillas visuales y de sitios).

**Suscribirse a Cloud oficial es la forma más directa de apoyar el mantenimiento open source a largo plazo:**

- **[EdgeEver Cloud oficial](https://app.edgeever.app/?ref=gh-readme-sponsor)** — sin configuración ni mantenimiento, pase anual único sin renovación automática
- **[Apoyar a EdgeEver](../sponsor.md)** — Donación única voluntaria mediante WeChat Pay o Alipay
- **[Patrocinadores y colaboradores](../partners.md)** — Apoyo en infraestructura, herramientas de desarrollo, servicios o colaboración comunitaria

## Agradecimientos

- El diseño de producto para la toma de notas de EdgeEver también se inspiró en las experiencias de producto públicamente accesibles de herramientas maduras como [Evernote](https://evernote.com/) y [Notion](https://www.notion.com/). Las funciones correspondientes fueron diseñadas e implementadas de forma independiente por EdgeEver.
- El diseño de producto de las notas de mapas mentales y diagramas visuales se inspiró en las experiencias de producto públicamente accesibles de [XMind](https://xmind.com/) y [ProcessOn](https://www.processon.com/). Estas funciones fueron diseñadas e implementadas de forma independiente por EdgeEver.
- El espacio de diseño de pósteres de EdgeEver se inspira en [Qiaomu Design](https://github.com/joeseesun/qiaomu-cover-design) de 向阳乔木 (joeseesun), y adapta sus plantillas y motor tipográfico bajo la licencia MIT.
- Los temas visuales y la tipografía de las tarjetas para compartir notas como imágenes se inspiraron en [Firefly Card (流光卡片)](https://fireflycard.shushiai.com/). Gracias por la inspiración en el diseño.
- La publicación en WeChat con un solo clic y la tipografía de artículos destacados en EdgeEver se inspiran en [gzh-design-skill](https://github.com/isjiamu/gzh-design-skill) de isjiamu. Gracias por la inspiración en el diseño y la maquetación.

## Marcas comerciales y uso de la marca

El nombre EdgeEver, su logotipo y otros identificadores de marca distinguen al proyecto oficial. Los forks y las versiones modificadas pueden indicar que están basados en EdgeEver, pero no deben insinuar un estatus oficial ni inducir a error a los usuarios. La licencia de código abierto no otorga derechos sobre marcas comerciales; cualquier otro uso requiere autorización previa por escrito de los mantenedores del proyecto. Para consultar las directrices completas—incluidos los requisitos de marca al distribuir clientes modificados o integraciones de terceros—consulta [TRADEMARK.md](../../TRADEMARK.md).

## Descargo de responsabilidad

EdgeEver es una aplicación de notas independiente y de código abierto desarrollada y mantenida por particulares y la comunidad. No está afiliada, autorizada, patrocinada ni respaldada por Evernote Corporation ni por sus filiales.

EdgeEver es software autoalojado. Salvo en las instancias de demostración oficiales, los mantenedores del proyecto no alojan, controlan ni revisan el contenido de los usuarios. El contenido almacenado o mostrado por una instancia es responsabilidad de sus usuarios u operadores y no representa la opinión de los mantenedores.

Los plugins y temas de terceros y de la comunidad son desarrollados y mantenidos de forma independiente por sus respectivos autores y no están afiliados a EdgeEver ni a sus mantenedores. Su inclusión en el catálogo no constituye respaldo oficial ni garantía; los mantenedores no asumen responsabilidad por su seguridad, legalidad o riesgos—verifica la fuente antes de instalarlos o activarlos.

## Colaboradores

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
