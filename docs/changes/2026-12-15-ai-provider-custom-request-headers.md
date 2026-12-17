# AI provider custom request headers (#1069)

[简体中文](2026-12-15-ai-provider-custom-request-headers.zh-CN.md) · Baseline `63e3f50b`

## Problem and goal

Services such as OpenCode Go require extra HTTP request headers beyond the protocol's fixed headers, for example `x-opencode-session`, `cf-aig-authorization` or `anthropic-beta`. EdgeEver previously generated only protocol-mandated headers, so model services could not store these values and OpenCode Go showed "model list works, connection test and generation fail". This change adds generic per-provider custom HTTP request headers across the server, shared contracts, TS clients and Web settings; the native iOS client is left to a separate follow-up PR.

## Behavior

- In Web Settings → AI models, users can enter custom headers when adding or editing a model service, one `Name: Value` per line. Input is validated locally, and error messages never include header values.
- Saved headers show only their names and count in settings, never their values; settings responses and audit logs omit values, and audit records only the count. Leaving the edit input blank preserves saved headers, entering new content replaces the whole set, and "remove all saved headers" clears them (cancellable before saving). Connection tests can use saved, replacement or cleared headers; enabling or disabling a provider preserves saved headers.
- Header values are encrypted with the existing AI credential AES-GCM key. If decryption or validation fails, the provider is marked credentials-unavailable and direct requests, prepare and relay return `503 ai_credentials_unavailable` without contacting upstream.

## Header rules

- Limits: at most 20 headers; names up to 64 characters; values up to 4096 characters; total size up to 16 KB. Names allow HTTP token characters and normalize to lowercase, with case-insensitive duplicate rejection. Values are trimmed, must be non-empty and cannot contain CR, LF, NUL or other control characters.
- Forbidden headers: framing/hop-by-hop (`host`, `content-length`, `connection`, `keep-alive`, `transfer-encoding`, `te`, `trailer`, `upgrade`, `proxy-*`, `via`), browser/request semantics (`cookie`, `cookie2`, `set-cookie`, `origin`, `referer`, `user-agent`, `accept`, `accept-encoding`, `content-type`, `content-encoding`, `content-language`, `expect`, `date`, `range`), forwarding/identity (`forwarded`, `x-forwarded-*`, `x-real-ip`, `true-client-ip`, `sec-*`, `x-edgeever-*`), Cloudflare platform headers (`cf-*`) and built-in auth headers (`authorization`, `x-api-key`, `x-goog-api-key`). `cf-aig-authorization` is the only `cf-*` exception.
- The rules live once in `packages/shared/src/ai-request-headers.ts` and are reused by Zod schemas, Web input parsing, API persistence, relay reads and client header merging. Invalid or forbidden headers are rejected on save and validated again on read and relay injection.

## Delivery and compatibility

- Direct requests: Web, desktop and Android share `packages/client`. Clients parse validated `requestHeaders` from `direct-credential` and prepare responses and merge them into model discovery, connection tests, streaming/non-streaming generation, tag suggestions, companion turns and capability detection. Built-in auth headers keep their protocol-generated values and cannot be overridden by custom headers.
- Web relay: `/api/v1/ai/provider-relay` still accepts only its fixed client header whitelist and never trusts or forwards browser-supplied custom headers. After matching an enabled model service in the workspace, the relay decrypts and injects that service's saved headers server-side while preserving streaming, cancellation and redirect refusal.
- Compatibility both ways: migration `0123` only adds nullable `custom_headers_encrypted TEXT` to `ai_provider_configs` (LF, `NULL` for old rows). New servers return `customRequestHeadersSupported: true` and provider `customHeaderNames` when headers exist (omitted when empty). New Web clients show and submit custom headers only when that support flag is `true`, so older servers hide the input and receive no `customHeaders`. Clients treat responses without `requestHeaders` as having no custom headers and keep existing direct behavior; older clients ignore the new fields, the Web fallback still gets server-injected saved headers, and older desktop/iOS direct clients will not send them.

## Verification results

- `bun run lint` passed (`oxlint --deny-warnings apps packages`, no warnings); `bun run typecheck`, `bun run typecheck:mobile` and `bun run build:web` passed. The Web build reported existing warnings: Vite config-loader extensionless-import notes, `stream` externalization for `sax`, and large chunks.
- Focused tests passed: 26 tests in 2 shared files, 65 in 5 client files, 126 in 3 API files, 23 in 3 Web/i18n files, and 8 in 1 desktop file — 248 pass, 0 fail across 14 files. Re-running all 14 files in one `bun test` command passed again (248 pass, 0 fail, 1371 assertions, 16.19s). Client test logs included an existing AI SDK warning that `deepseek-v4.1-flash` does not support `responseFormat`.
- Local migration check: after renumbering the migration to `0123`, the local D1 state was reinitialized; `bun run dev` applied migrations through `0123` (including upstream `0118_resource_download_tokens.sql` through `0122_table_history_restorations.sql`). `/api/health` reported `migration: "0123"`, and `/api/v1/auth/session` through the Web port returned `authenticated: true`. The local provider/model tables had no rows, so there were no existing provider/model records to compare; schema inspection confirmed `custom_headers_encrypted` is nullable with default `NULL`. Unit tests cover preserving, replacing and clearing headers, encrypted storage, name-only settings and damaged ciphertext.
- Real OpenCode Go manual check: verification succeeded in the local Web UI using the user's own API key and an `x-opencode-session` custom header. Added an `openai-compatible` service at `https://opencode.ai/inference/go/openai/v1`, fetched models and selected `deepseek-v4.1-flash`; the connection test, summaries and tag suggestions succeeded. DevTools showed the browser's direct CORS failure followed by fallback to `/api/v1/ai/provider-relay`, where the server injected the saved header and returned success. The key and header value used for testing are not written to the repository, documentation or logs.
- Compatibility unit-test evidence: `AiProviderAddDialog.test.mjs` verifies the field is hidden and not submitted when support is not declared; `ai-provider-headers.test.mjs` runs `AiProviderCard.fixture.mjs`, whose legacy case has no support flag or `customHeaderNames` and verifies hidden UI without crashing; `ai-direct-stream.test.mjs`, `ai-direct-generate.test.mjs` and `companion-direct-stream.test.mjs` verify responses without `requestHeaders` omit the field and existing requests work; `ai-routes.test.mjs` verifies omitted `customHeaders` keeps existing behavior and legacy `direct-credential` exact responses; `ai-service.test.mjs` verifies credentials omit `requestHeaders` when none are saved; `ai-provider-relay.test.mjs` verifies client-forged headers are dropped and saved headers are injected server-side.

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

## Known limitations and follow-ups

- The native iOS Swift client is not included; it needs a separate follow-up PR with macOS/CI verification.
- Desktop installers and Android physical devices were not verified; Android and desktop share `packages/client`, which passed unit tests and `typecheck:mobile`.
- The desktop bridge keeps its own transport-layer denylist: it allows headers the AI protocol/SDK must send itself (`authorization`, `x-api-key`, `x-goog-api-key`, `content-type`, `accept`, `user-agent`, `anthropic-*`); shared rules already reject those names from user-configured headers before they reach the transport. `cookie`, `origin`, `referer`, `x-forwarded-*`, `sec-*` and `cf-*` (except `cf-aig-authorization`) remain blocked.
- When multiple enabled providers in one workspace share the same Base URL, the Web relay uses only the first matching configuration ordered by creation time and ID; headers from other providers are not merged.
- Session-like headers such as an OpenCode session ID are stored statically per provider; dynamic per-session values are a future enhancement. Speech transcription providers are unchanged and do not support custom headers.
- The full non-E2E suite was not run locally on Windows (covered by Ubuntu CI); packaged releases and production data volumes were not verified.
