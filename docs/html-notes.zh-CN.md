# HTML 笔记

[English](html-notes.md)

通过「新建笔记 → HTML」创建自包含的 HTML 笔记。Web 编辑器默认打开预览，在沙框中渲染文档；切换到「编辑源码」可修改完整 HTML 文档（标记、内联样式与内联脚本），保存后刷新预览。工具栏设置的是**最小高度**（CSS 像素，240–2400，默认 720）：预览 iframe 会按文档完整内容自动撑高，实际高度为规范化后的存储最小高度与上报内容高度的较大值（上报高度夹到 0–100,000 px），短内容仍保留最小高度。编辑器和公开分享页因此只保留外层滚动条，不再出现 iframe 内部文档滚动条；在该 `content` 自动撑高模式下，iframe 从首帧起仅抑制自身根视口滚动条（`scrolling="no"`），避免传统非悬浮滚动条轨道占宽或残留，同时不影响作者 HTML 内部自身的滚动面板。桌面编辑器进入专注模式后即为全屏预览（`fit="fill"`）：隐藏笔记头部、工具栏、卡片内边距、圆角与边框，iframe 以 100% 宽高填满编辑器区域（整个视口），并保留文档在 iframe 内的原生滚动。始终可见的浮层按钮可退出专注模式，有未保存改动时浮层同时显示保存状态，从源码模式进入时会切回预览且保留未保存的源码草稿，`Ctrl/Cmd+S` 与离开提醒保持有效。标题、标签、移动笔记本、固定、回收站、恢复、版本历史、复制与模板仍使用普通笔记元数据链路。笔记列表右键菜单仅保留对 HTML 笔记真正可用的操作：「导出 HTML」直接下载解码后的原始源码（不导出存储信封或纯文本回退），Markdown 导出、PDF 导出、分享为图片与微信复制对 HTML 笔记隐藏；「另存为模板」沿用普通模板链路。可在笔记本菜单选择「导入 HTML」，或在本地文件导入来源中选择「HTML」（`.html`/`.htm`，支持一个或多个文件），把 HTML 文件导入为原生 HTML 笔记；也可将单个 `.html`/`.htm` 文件拖入笔记列表。导入源码原样保存在标准信封中并使用默认最小高度，空文件、读取失败或超出大小限制的文件会在扫描阶段报错。版本历史左右两侧都显示解码后的完整 HTML 源码（仍使用普通文本 diff 的行号与高亮），当前内容同样解码显示；损坏或非 HTML 的旧版本回退为去除标记后的可读纯文本投影，不显示 Base64；恢复版本仍恢复其存储的信封。

预览工具栏还提供「手机预览」开关：开启后预览 iframe 的视口收窄为约 390 CSS px 的居中手机外框，`@media` 媒体查询按这个宽度生效并重排文档，切换时会重新测量内容高度；关闭后恢复原来的 `max-w-6xl` 桌面预览。该开关只保存前端显示偏好，不影响存储、编辑、保存、只读模式或专注模式的全屏预览，默认关闭。

从笔记列表或快速切换器打开另一篇笔记时，会先保存当前 HTML 修改。保存失败或保存期间又有输入时，编辑器会保持打开，草稿仍标记为未保存。搜索等操作如果暂时关闭编辑器，草稿会保留在当前工作区会话的内存中，重新打开该笔记即可继续编辑。关闭或刷新工作区前请先保存。

对比大型历史版本时，窗口随滚动渲染可见行。如果剩余的对比矩阵超过 200 万个单元，会按行位置对齐。两侧源码都完整保留，插入行后可能有更多行被标记为变化。

## 存储、摘要与安全

源码直接保存在笔记内容中，不创建附件资源。经过校验并带版本号的文档结构为 `{ schemaVersion: 1, html, height }`。`contentMarkdown` 先保存可读纯文本投影（供摘要、列表搜索和全文索引），后跟 URI 安全 Base64 编码的 JSON 信封，放在 `edgeever-html-v1` HTML 注释中。HTML 源码上限为 1,000,000 个字符，编码信封上限为 1,500,000 个字符（包含多字节文本时也为 Cloudflare D1 的 2 MB 行大小留出余量）。源码可原样往返。列表摘要带 `html: true`；现有备注标记让列表和搜索 SQL 无需迁移即可快速识别类型。`get_memo` / `get_html_note` 可读取保存的 HTML 源码。

所有 Web 渲染路径共用一个 iframe 组件：`sandbox="allow-scripts"`，**绝不**加入 `allow-same-origin`、顶部导航、弹窗、表单或下载权限。编辑器、公开分享页与公开笔记本站点都通过 `srcdoc` 设置文档，作者 HTML 不会直接写入宿主 DOM。作者标记之前会注入 CSP meta 策略，其后紧接一段内联高度上报脚本，然后才是原样保留的作者字节：

`default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'`。

高度脚本仍处在不透明来源中，只向父页面发送固定类型的 `{ type: "edgeever:html-preview-height", height }` 消息，不读取宿主 DOM、不发起网络请求。父组件校验 `event.source === iframe.contentWindow`、固定消息类型与有限正数后夹到安全上限，忽略其它来源或格式的消息。为避免首次消息早于监听注册，父组件在布局阶段注册监听，并在 iframe 加载后发送一次固定类型的 `edgeever:html-preview-height-request`；脚本确认消息来自父窗口后强制重发当前高度。脚本通过 `DOMContentLoaded`、`load`、窗口 resize、`document.fonts.ready`、`ResizeObserver` 与合并到动画帧的 `MutationObserver` 跟踪内容变化，仅在整数高度变化时上报；内容缩小时可回落（使用 `min-height:100vh` 的页面在 iframe 已撑大后可能无法收缩，这是该 CSS 的固有限制）。自动测量不改变上述沙箱权限与 CSP 强度。

作者自带的 CSP 标签只能进一步收紧策略。内联脚本和样式可在不透明来源的沙箱内运行；脚本发起的网络请求（如 `fetch`、XHR、WebSocket）以及外部字体、框架、对象和表单目标都被 CSP 禁止。图片可使用内联 `data:` 或生成的 `blob:` 内容。沙箱还禁止访问宿主同源存储、顶层导航和弹窗，但内联脚本仍可在 iframe 内自行导航到其他地址（如修改 `location` 或 meta refresh）。这是浏览器隔离而不是 HTML 清洗：文档仍可在自己的框架内绘制内容或消耗 CPU，公开分享会把渲染后的页面作为 HTML 分享内容提供。无法解析的信封不会进入 iframe，读者看到的是安全的纯文本投影。

所有普通内容写入都有门禁：通用 Markdown 客户端和 MCP `update_memo` 不能替换已有 HTML 笔记的源码，也不能把普通笔记注入/转换为 HTML 笔记（`html_update_required`）；MCP `create_memo` 同样拒绝 HTML 标记，须改用 `create_html_note`。格式错误或重复的 `edgeever-html-v1` 标记会被拒绝（`invalid_html`），混用 HTML 与其他特殊笔记标记会被拒绝（`conflicting_note_markers`）；所有 HTML 写入都会规范化序列化信封并重算纯文本与 JSON 投影，同时按 UTF-8 字节校验 `content_markdown`、`content_json` 与 `content_text` 总大小不超过 1,900,000 字节（`payload_too_large`）。专用 HTML 编辑入口（`update_html_note` 与 Web HTML 编辑器）会显式传入 `allowDestructiveOverwrite`，避免把大段文本页面改标题并替换为图形/短文本页面时误触覆写保护。仅更新元数据仍然可用。复制笔记会原样保留源码。合并包含 HTML 信封的笔记会在服务端及离线／桌面端准备路径被拒绝（`html_merge_unsupported`），不会把它交给 ProseMirror 编解码器压平。备份与通用导出保留存储的信封，而 HTML 笔记自身的「导出 HTML」下载解码后的源码；历史版本恢复仍恢复存储的信封。

## MCP

- `create_html_note` 接收 `notebookId`、`title`、`html`、可选 `height` 和可选 `tags`，返回笔记元数据、完整 `html` 与 `height`。
- `get_html_note` 返回 `{ memo, html, height }`，其中包含后续编辑需要的版本号。`get_memo` 也会返回带 `html: true` 的笔记及保存的 `contentMarkdown` 信封。
- `update_html_note` 接收 `memoId` 以及 `html`、`title`、`height`、`expectedRevision` 中任意字段。未传 `expectedRevision` 时，工具使用本次调用开始时读到的版本。如遇并发修改，返回 `revision_conflict`。如果编辑依据来自更早的读取，请显式传入当时的版本。仅更新元数据仍可使用不带 `contentMarkdown` 的 `update_memo`。
- 这些工具沿用 `read:memos` / `write:memos` 权限范围与按笔记本的读写授权。外部 Agent 可以创建、读取、修改 HTML 源码并触发重新渲染；不涉及海报式渲染工作进程。

## 兼容与上线

React Native Android 应用与原生 iOS 应用不会在富文本查看器中执行 HTML 文档。两端均显示明确的本地化不支持占位提示，锁定富文本编辑，且不改动存储源码。旧原生客户端连接旧服务端时，新的服务端写入门禁尚不生效。

公开分享页与公开笔记本站点复用同一个受限 iframe 和相同的自动撑高逻辑：存储的 `height` 继续作为最小高度/回退高度生效，iframe 随内容全部撑开，只保留页面文档自身的外层滚动条。笔记引用卡片使用代码图标和普通摘要，不嵌入预览 iframe。复制到微信使用纯文本投影，不复制编码信封。

本功能不需要数据库迁移、认证调整或渲染工作进程。回滚界面时撤下新建与编辑入口，保留已存源码、写入保护与沙箱公开阅读器；不要去除标记或把 HTML 笔记转换为普通 Markdown。修改信封结构必须使用新的 schema 版本并保留旧防护行为。

## 验证

单元测试与本地 SQLite 测试覆盖信封往返与限制、纯文本提取、列表／搜索检测、沙箱／CSP 属性、高度上报消息的来源校验与上限夹取、自动撑高与 `fill` 渲染、手机预览开关与切换重测高、高度字段的九语言标签、专注模式布局、公开分享正文解析、MCP 创建／读取／更新、权限范围与笔记本授权检查、通用 Markdown 写入与合并拒绝，以及原生占位投影。每次发布必须通过 Web 与移动端类型检查和 Web 构建。大样例的真实浏览器渲染（编辑器预览自动撑高、专注模式全屏预览与公开分享页单滚动条）、原生真机界面及已安装桌面端跨版本链路仍须在相关路径变化时单独完成发布验证。
