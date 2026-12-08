# AI 模型服务报错时展示网关的具体原因

New API 等自建网关对 Anthropic 兼容接口的失败会返回可读的 JSON 错误体，例如 HTTP 503 携带 `{"error":{"message":"分组 svip 下模型 GLM-5.3-Flash 无可用渠道"}}`。此前 EdgeEver 只透出状态码：拉取模型列表抛 "The model list endpoint responded with HTTP 503."；流式生成只显示 SDK 的通用 "Service Unavailable"（AI SDK 仅在响应体匹配官方厂商结构时才提取网关消息）；添加模型对话框也只显示固定失败文案，没有原因。

`packages/shared/src/ai-generation.ts` 新增 `describeAiProviderHttpFailure(status, body)` 生成面向用户的错误详情：提取 `message`/`detail`/`description`（嵌套 `error` 最多深入 3 层），否则回退到脱敏后的原始响应体，统一加 `HTTP <状态码>:` 前缀；响应体为空时保留仅有状态码的原句。该逻辑应用于模型发现（`packages/client/src/ai-provider-direct.ts`）、直连非流式请求（`ai-direct-text.ts`）、直连流式错误事件（`ai-direct-stream.ts`），以及 Vercel AI SDK 调用——`APICallError` 依据其 `statusCode`/`responseBody` 重新包装并保留原始错误为 `cause`（`ai-direct-generate.ts`）。添加模型对话框在固定文案下方渲染网关原因（`AiProviderCard.tsx`）。`redactAiProviderError` 的 Bearer 匹配改为在 JSON 引号处截断，脱敏后的响应体保持可读；无请求头前缀的凭证形态令牌（16 字符以上的 `sk-…`、30 字符以上的 `AIza…`）也会被脱敏。

AI 助手聊天诊断保持更严格：`companionFailureDiagnostics`（`packages/shared/src/companion.ts`）通过新增的 `aiGatewayExtractedFailureMessage` 仅附加结构化提取的网关消息——纯文本与无 message 字段的响应体（HTML 代理页、JSON 调试载荷）不再回退透出原始体，与诊断类型"绝不转发原始响应体"的边界一致。

成功路径不受影响；失败仅增加信息量。凭证仍被脱敏（`Bearer`/`x-api-key`/`x-goog-api-key` 及裸 `sk-`/`AIza` 令牌，1000 字符截断）。Web relay 与桌面桥接本就转发响应体，服务端与桥接无需改动。回滚时撤回三处客户端调用与对话框改动即可。

Lint、`bun run typecheck`、`bun run build:web` 与 67 个聚焦测试全部通过；完整非 E2E 回归在 Linux 容器内运行。对真实 New API 部署复现：原先只有 503 的场景，现在拉取列表、流式与非流式生成均显示 "HTTP 503: 分组 svip 下模型 GLM-5.3-Flash 无可用渠道"。
