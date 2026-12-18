# AI 模型服务自定义请求头（#1069）

[English](2026-12-15-ai-provider-custom-request-headers.md) · 基线 `63e3f50b`

## 问题与目标

OpenCode Go 等服务会在协议固定请求头之外要求额外请求头，例如 `x-opencode-session`、`cf-aig-authorization` 或 `anthropic-beta`。此前 EdgeEver 只按协议生成固定请求头，模型服务无法填写这类配置，OpenCode Go 会出现“能拉取模型，但连接测试和生成失败”。本次为模型服务增加通用的自定义 HTTP 请求头配置，覆盖服务端、共享契约、TS 客户端和 Web 设置页；iOS 原生客户端留待后续 PR。

## 用户行为

- 在 Web 设置 → AI 模型中，添加或编辑模型服务时可填写自定义请求头，每行一条 `Name: Value`。输入会在本地校验，错误提示不包含请求头值。
- 已保存的请求头在设置中只显示名称和数量，不返回值；设置接口和审计日志同样不记录值，审计只记录数量。编辑时留空保留已保存的请求头，输入新内容会整体替换，使用“移除全部已保存头”可清空（保存前可取消）。连接测试可使用已保存、替换或清空后的请求头；启用/禁用模型服务不会清除已保存的请求头。
- 请求头值复用现有 AI 凭据的 AES-GCM 密钥加密保存。解密或校验失败时，模型服务标记为凭据不可用，直连、prepare 和 relay 返回 `503 ai_credentials_unavailable`，不会向上游发送请求。

## 请求头规则

- 限制：最多 20 个头；名称不超过 64 字符；值不超过 4096 字符；总大小不超过 16 KB。名称只允许 HTTP token 字符并统一转为小写，大小写不敏感判重；值去除首尾空白后必须非空，且禁止 CR、LF、NUL 和其他控制字符。
- 禁止头：框架/逐跳头（`host`、`content-length`、`connection`、`keep-alive`、`transfer-encoding`、`te`、`trailer`、`upgrade`、`proxy-*`、`via`），浏览器和请求语义头（`cookie`、`cookie2`、`set-cookie`、`origin`、`referer`、`user-agent`、`accept`、`accept-encoding`、`content-type`、`content-encoding`、`content-language`、`expect`、`date`、`range`），转发和身份头（`forwarded`、`x-forwarded-*`、`x-real-ip`、`true-client-ip`、`sec-*`、`x-edgeever-*`），Cloudflare 平台头（`cf-*`）以及内置认证头（`authorization`、`x-api-key`、`x-goog-api-key`）。其中 `cf-aig-authorization` 是唯一的 `cf-*` 例外。
- 校验规则集中在 `packages/shared/src/ai-request-headers.ts`，Zod schema、Web 输入解析、API 持久化、relay 读取和客户端请求头合并共用同一份实现；非法或禁止头在保存时拒绝，读取和 relay 时再次校验。

## 生效方式与兼容性

- 直连：Web、桌面和 Android 共用 `packages/client`。客户端从 `direct-credential` 和 prepare 响应解析校验后的 `requestHeaders`，并合并到模型发现、连接测试、流式/非流式生成、标签建议、伴读和能力探测请求中；内置认证头保持协议生成，不被自定义头覆盖。
- Web relay：`/api/v1/ai/provider-relay` 仍只接受固定白名单内的客户端请求头，浏览器传入的自定义头不会被信任或转发。匹配到当前工作区已启用模型服务后，relay 在服务端解密并注入该服务保存的请求头，流式转发、取消和拒绝重定向行为不变。
- 双向兼容：迁移 `0123` 只给 `ai_provider_configs` 增加可空列 `custom_headers_encrypted TEXT`（LF，旧数据为 `NULL`）。新服务端返回 `customRequestHeadersSupported: true`，并在有头时返回 `customHeaderNames`（无头则省略该字段）。新 Web 客户端只在支持标志为 `true` 时显示并提交自定义请求头，因此旧服务端不显示输入框，也不会收到 `customHeaders`。响应缺少 `requestHeaders` 时客户端视为没有自定义头，原有直连行为不变；旧客户端忽略新增字段，Web 兜底仍由新版服务端注入已保存头，但旧桌面/iOS 直连不会携带这些头。

## 验证结果

- `bun run lint` 通过（`oxlint --deny-warnings apps packages`，无告警）；`bun run typecheck`、`bun run typecheck:mobile`、`bun run build:web` 通过。Web 构建输出既有告警：Vite 配置加载器的无扩展名导入提示、`sax` 的 Node `stream` 外部化提示以及部分分包体积较大。
- 定向测试通过：共享 2 个文件 26 项、客户端 5 个文件 65 项、API 3 个文件 126 项、Web/i18n 3 个文件 23 项、桌面 1 个文件 8 项，共 14 个文件 248 项通过、0 项失败。将 14 个文件放在同一条 `bun test` 命令中再次运行仍为 248 项通过、0 项失败（1371 个断言，16.19s）。客户端测试日志有一条既有 AI SDK 告警：`deepseek-v4.1-flash` 不支持 `responseFormat`。
- 本地迁移验证：在迁移编号调整为 `0123` 后重新初始化本地 D1；执行 `bun run dev` 时应用迁移至 `0123`（包含上游 `0118_resource_download_tokens.sql` 至 `0122_table_history_restorations.sql`）；`/api/health` 报告 `migration: "0123"`，通过 Web 端口请求 `/api/v1/auth/session` 返回 `authenticated: true`。本地模型服务/模型表没有数据行，因此没有既有 provider/model 记录可比对；表结构检查确认 `custom_headers_encrypted` 可空且默认 `NULL`。相关单测覆盖保留、替换、清空、密文存储、只返回名称和密文损坏。
- 真实 OpenCode Go 手动验证：在本地 Web 界面使用用户自己的 API Key 和 `x-opencode-session` 自定义头完成验证。添加 `openai-compatible` 服务（Base URL `https://opencode.ai/inference/go/openai/v1`），拉取模型并选择 `deepseek-v4.1-flash`，连接测试、摘要和标签建议均成功；DevTools 可见浏览器直连因 CORS 失败后落到 `/api/v1/ai/provider-relay`，由服务端注入已保存的请求头并返回成功。测试所用的 Key 和请求头值未写入仓库、文档或日志。
- 兼容性单测证据：`AiProviderAddDialog.test.mjs` 验证未声明支持时隐藏输入框且不提交字段；`ai-provider-headers.test.mjs` 运行 `AiProviderCard.fixture.mjs`，其中旧服务端场景不带支持标志和 `customHeaderNames`，验证界面隐藏且不崩溃；`ai-direct-stream.test.mjs`、`ai-direct-generate.test.mjs`、`companion-direct-stream.test.mjs` 验证缺少 `requestHeaders` 的响应不产生该字段且原有请求正常；`ai-routes.test.mjs` 验证省略 `customHeaders` 时行为不变以及旧格式 `direct-credential` 精确响应；`ai-service.test.mjs` 验证未配置头时不返回 `requestHeaders`；`ai-provider-relay.test.mjs` 验证丢弃客户端伪造头并由服务端注入已保存头。

```sh
bun run lint
bun run typecheck
bun run typecheck:mobile
bun run build:web
bun test packages/shared/src/ai-request-headers.test.mjs packages/shared/src/ai-generation.test.mjs
bun test packages/client/src/ai-direct-stream.test.mjs packages/client/src/ai-direct-generate.test.mjs packages/client/src/ai-provider-direct.test.mjs packages/client/src/ai-model-capabilities-direct.test.mjs packages/client/src/companion-direct-stream.test.mjs
bun test apps/api/src/ai-routes.test.mjs apps/api/src/ai-service.test.mjs apps/api/src/ai-provider-relay.test.mjs
bun test apps/web/src/components/settings/ai-provider-headers.test.mjs apps/web/src/components/settings/AiProviderAddDialog.test.mjs packages/shared/src/i18n/catalog.test.mjs
bun test apps/desktop/src/main/ai-direct.test.mjs
```

## 已知限制与后续事项

- iOS 原生 Swift 客户端未包含在本次改动中，需单独后续 PR 并补充 macOS/CI 验证。
- 未验证桌面安装包打包流程和 Android 真机；Android 与桌面共用 `packages/client`，已通过单测和 `typecheck:mobile`。
- 桌面桥接保留独立的传输层禁止列表：它会放行 AI 协议/SDK 必须自行发送的 `authorization`、`x-api-key`、`x-goog-api-key`、`content-type`、`accept`、`user-agent`、`anthropic-*`；用户自定义头在到达传输层前已由共享规则拒绝这些名称。`cookie`、`origin`、`referer`、`x-forwarded-*`、`sec-*` 和 `cf-*`（`cf-aig-authorization` 除外）仍会阻止。
- 同一工作区有多个已启用模型服务共用同一 Base URL 时，Web relay 只使用按创建时间和 ID 排序后的首个匹配配置，不合并其他配置的头。
- 类似 OpenCode 会话 ID 的请求头按模型服务静态保存，会话级动态更新属于后续增强；语音转写 provider 保持不变，不支持自定义请求头。
- 本地 Windows 环境未运行完整非 E2E 套件（由 Ubuntu CI 负责）；打包发布产物和生产数据规模未验证。
