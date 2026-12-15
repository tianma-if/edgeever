# 中国大陆免代理访问加速指南

本文面向部署在 **Cloudflare Workers** 上的 EdgeEver 实例，整理中国大陆**免代理（不翻墙）**访问的进阶加速思路、EdgeEver 专属配置红线与已知限制。文档聚焦容易踩坑的架构约束（不包含易过时的控制台点按步骤），可直接配合 AI Agent 实操。

> **免责声明**：下文中的第三方加速方案（腾讯云 EdgeOne、Cloudflare SaaS 优选域名等）来自社区实践整理，不属于 EdgeEver 官方托管或 SLA 承诺。第三方服务的免费政策、备案要求与服务条款以各平台最新规定为准，请自行确认并合规使用。

## 选型速览

`*.workers.dev` 在中国大陆通常不稳定或无法直连，**第一步请先为 Worker 绑定自定义域名**；仅当直连仍偏慢、晚高峰丢包严重且不便常开代理时，再叠加以下方案：

| 方案 | 原理 | 门槛与备案 | 兼容性与主要代价 |
| :--- | :--- | :--- | :--- |
| **自定义域名直连**（默认） | 脱离 `*.workers.dev` 直连 Cloudflare | 1 个域名，免备案 | 100% 原生兼容；部分运营商晚高峰可能绕路抖动 |
| **方案一：腾讯云 EdgeOne 免费版** | 亚太 / 国内边缘缓存 `/assets/*`，HTTPS 回源至 Worker | 同域名拆 2 个子域名；大陆节点需 ICP 备案，无备案走香港 / 新加坡等亚太节点 | 日常读写同步可用，有 **5 项因回源改写 Host 引起的已知限制**；动态 API 仍跨洋；免费版多靠活动获取且无 SLA |
| **方案二：Cloudflare SaaS + 优选域名** | Custom Hostnames 回退源直进 Worker，DNS 指向低延迟 CF 节点 | 需 2 个域名（或分线 DNS）+ 绑卡开 SaaS（100 免费） | 100% 兼容、不改 Host、少一跳；优选节点会失效需维护，且原理上处于 CF 服务条款灰色地带 |
| **方案三：国内 OSS / Docker 自托管** | 附件挂国内对象存储，或整站 Docker 部署至境内 VPS / NAS | OSS 按量计费；国内公网 80 / 443 需备案 | 100% 原生兼容；有服务器或存储成本 |

---

## 方案一：腾讯云 EdgeOne 反代 Cloudflare Workers

### 前提与边界

- **备案与加速区域**：Cloudflare 侧域名本身免备案；EdgeOne 仅在使用**中国大陆节点**时要求加速域名已完成 ICP 备案（且需在**腾讯云中国站**完成大陆实名）。未备案域名在 EdgeOne 中仅能选**全球可用区（不含中国大陆）**，走香港 / 新加坡 / 日韩等亚太节点（通常仍明显优于 CF 免费默认绕美节点）。腾讯云国际站（`edgeone.ai`）通常不支持大陆身份证实名，个人基本无法在国际站开启大陆节点。
- **平台边界**：EdgeEver 依赖 Cloudflare D1 / R2 / Durable Objects，**无法直接迁移部署到 EdgeOne Pages**；前端静态资源由 Worker 随版本自动发布，配好 `/assets/*` 缓存即可，不要手动把 JS / CSS 拆到 COS（不仅多余，还会破坏官方自动同步更新工作流）。

### 配置约束（必守）

1. **双子域名分工（无需买第二个域名）**：
   - `origin.<domain>`：绑定在 Cloudflare Worker 自定义域名，仅作后台回源源站（不要直接拿 `*.workers.dev` 当源站，易触发 CF 对机房 IP 的 522 / 403 风控）。
   - `notes.<domain>`：作为日常访问入口，通过 **CNAME 接入** EdgeOne；在 Cloudflare DNS 中必须设为**灰云（仅 DNS）**，且**不要**绑定在 Worker 的 Domains & Routes 中。
2. **回源协议与 TLS**：
   - EdgeOne 回源协议设为 **HTTPS（443）**，回源 Host（及默认跟随的回源 SNI）设为 `origin.<domain>`；可在 EdgeOne 开启 HTTP/3 (QUIC) 优化弱网建连。
   - Cloudflare SSL/TLS 模式设为 **Full (Strict)**（或至少 Full），**严禁使用 Flexible**（易引发 525 或重定向死循环）。
3. **⚠️ 缓存与安全红线（EdgeEver 专属）**：
   - EdgeEver 部分登录态接口（如 `/api/v1/memos`、`/api/v1/notebooks`、`/api/v1/auth/session`）未显式输出 `Cache-Control`，附件接口 `/api/v1/resources/*/blob` 返回 `private, max-age=3600`。
   - EdgeOne 规则引擎必须配置：`/api/*`、`/mcp`、`/share/*`、`/s/*`、`/form/*` 以及入口文件（`/`、`/index.html`、`/sw.js`、`/manifest.webmanifest`）**强制不缓存**，且**严禁开启「忽略源站 Cache-Control」或按后缀全站强缓存**，防止脏数据、登录异常与多账号私有内容被边缘误缓存。
   - 仅 `/assets/*`（Vite 带内容哈希的构建产物）允许节点缓存。
   - 若开启 EdgeOne WAF / Bot 防护，确认不会对 `/api/*` 弹出交互式验证，避免拦截 iOS、Android 和桌面客户端。
4. **排查要点**：先直访 `https://origin.<domain>/api/health` 区分源站还是代理层故障；若出现 522 / 403 / 423，在 Cloudflare **Security → Analytics → Events** 核查是否拦截了 EdgeOne 回源 IP。

### ⚠️ 当前版本的已知限制

因 EdgeOne 回源会改写 `Host` 为 `origin.<domain>` 并覆盖 `CF-Connecting-IP`，**日常全端登录同步、笔记读写、图片与 5 MiB 分片附件上传及绝大多数 MCP 工具均可正常使用**，但以下 5 项边缘功能受影响：

1. **Web 端海报实时渲染 WebSocket 返回 `403`**（`Origin` 与源站域名不一致；桌面端不受影响）。
2. **MCP 预签名上传 / 下载链接指向源站**：`create_resource_upload_url` 与 `create_resource_download_url` 生成 `origin.<domain>`，执行 `curl` 时会绕过 EdgeOne。
3. **公开分享页与知识库站点露出源站域名**：`canonical`、`og:url` 及 Raw Markdown（`.md`）链接会指向 `origin.<domain>`。
4. **带浏览器 `Origin` 头的 `/mcp` 请求返回 `403`**（Claude Code、Codex、Antigravity 等非浏览器 MCP 客户端不发 `Origin`，不受影响）。
5. **会话 IP 与登录限流口径变化**：会话管理显示的 IP / 地区为 EdgeOne 节点，登录防爆破的 IP 维度限流也会按回源出口 IP 聚合。

---

## 方案二：Cloudflare SaaS + 优选域名

- **原理与优势**：用托管在 Cloudflare 的域名作为回退源（Fallback Origin）指向 Worker，开通 Cloudflare for SaaS（需绑卡，含 100 个免费 Custom Hostnames），再将访问域名通过分线 DNS 指向国内低延迟的 CF 边缘节点。请求在 CF 内部直达 Worker，**不改写 `Host`、无方案一的 5 项限制、保留真实客户端 IP 且动态请求少一跳**。
- **风险与代价**：需 2 个域名（或分线 DNS）；优选节点具有时效性，失效需自行更换；将流量引导至非 CF 分配的边缘 IP 在原理上处于 **Cloudflare 服务条款（TOS）灰色地带**（个人低流量正规笔记实操风险较低，但请严格守规，切勿混用代理或大带宽分发）。本文不提供、也不背书第三方公共优选域名。

---

## 方案三：官方原生替代（零反代兼容问题）

- **附件挂载国内对象存储**：正文体积很小，在 EdgeEver 后台挂载 S3 兼容的国内对象存储（腾讯云 COS、阿里云 OSS、MinIO 等）或配合 PicGo / PicList 图床即可大幅提速附件加载（见 [README.zh-CN.md](../README.zh-CN.md#存储扩展与第三方图床)）。
- **国内 Docker 自托管**：使用同一套代码在境内 VPS / 家庭 NAS 部署，彻底消除动态请求跨洋延迟（见 [使用 Docker 部署 EdgeEver](deploy-docker.zh-CN.md)）。

---

## 致谢

感谢 [天马 AI 交流群](../README.zh-CN.md#wechat-group) 群友 **小歪**、**碧云无渡**、**Kory**、**天下**、**鹏程** 等分享的一线实测经验、延迟对比与踩坑讨论（包括小歪整理的腾讯云 EdgeOne 加速 Cloudflare Workers 部署笔记，以及多位群友在备案边界、D1/R2 迁移限制、自动更新兼容性与 Cloudflare 优选域名方案上的补充）。
