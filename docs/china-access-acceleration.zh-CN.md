# 中国大陆免代理访问加速指南

> 面向部署在 **Cloudflare Workers** 上的 EdgeEver 实例。下文中的第三方加速方案来自社区实践，非官方托管或 SLA 承诺；各平台免费政策、备案要求与服务条款以最新规定为准，请自行合规使用。

## 选型速览

`*.workers.dev` 在国内通常不稳定或无法直连，**请先为 Worker 绑定自定义域名**；仅当直连仍偏慢、晚高峰丢包严重且不便开代理时，再叠加以下方案：

| 方案 | 原理 | 门槛与备案 | 特点与代价 |
| :--- | :--- | :--- | :--- |
| **自定义域名直连**（默认） | 脱离 `*.workers.dev` 直连 Cloudflare | 1 个域名，免备案 | 100% 兼容；部分运营商晚高峰可能绕路抖动 |
| **方案一：腾讯云 EdgeOne 免费版** | 边缘缓存 `/assets/*`，HTTPS 回源至 Worker | 同域名拆 2 个子域名；大陆节点需 ICP 备案 | 存在 5 项因回源改写 Host 引起的已知限制；动态 API 仍跨洋；免费版多靠活动且无 SLA |
| **方案二：Cloudflare SaaS + 优选域名** | Custom Hostnames 回退源直进 Worker，DNS 指向低延迟 CF 节点 | 2 个域名（或分线 DNS）+ 绑卡开 SaaS（100 免费） | 100% 兼容、不改 Host、少一跳；节点失效需维护，且属 CF 服务条款灰色地带 |
| **方案三：国内 OSS / Docker 自托管** | 附件挂国内对象存储，或整站 Docker 部署境内 VPS / NAS | OSS 按量计费；国内 80 / 443 需备案 | 100% 兼容；有服务器或存储成本 |

## 方案一：腾讯云 EdgeOne 反代 Cloudflare Workers

- **备案与区域**：Cloudflare 侧域名免备案；EdgeOne 仅使用**中国大陆节点**时需 ICP 备案（且走腾讯云中国站完成大陆实名），未备案仅可选**全球可用区（不含中国大陆）**走亚太节点；国际站（`edgeone.ai`）通常不支持大陆身份证实名。
- **平台边界**：EdgeEver 依赖 D1 / R2 / Durable Objects，**无法迁移至 EdgeOne Pages**；前端静态产物随 Worker 自动发布，切勿手动把 JS / CSS 拆到 COS（会破坏官方自动同步更新工作流）。
- **双子域名与回源**：
  - `origin.<domain>` 绑到 Worker 自定义域名仅供回源（勿用 `*.workers.dev` 当源站，易触发风控）；
  - `notes.<domain>` 通过 CNAME 接入 EdgeOne，在 Cloudflare DNS 必须设为**灰云（仅 DNS）**且不要绑到 Worker；
  - EdgeOne 回源协议设为 **HTTPS（443）**、回源 Host（及 SNI）设为 `origin.<domain>`；Cloudflare SSL/TLS 设为 **Full (Strict)**（或 Full），**禁用 Flexible**（防 525 与跳转死循环）。
- **缓存与 WAF**：仅允许边缘缓存 `/assets/*`；`/api/*`、`/mcp`、`/share/*`、`/s/*`、`/form/*` 及 HTML 入口须设为**不缓存**并遵循源站响应头（切勿开启「忽略源站 Cache-Control」）。若启用 WAF / Bot 防护，需放行 `/api/*`，避免拦截 iOS、Android 与桌面客户端。

### ⚠️ 已知限制（EdgeOne 方案）

日常全端登录同步、笔记读写、附件上传与绝大多数 MCP 工具均可正常使用；因回源改写 `Host` 为 `origin.<domain>` 并覆盖 `CF-Connecting-IP`，以下 5 项受影响：

1. Web 端海报实时渲染 WebSocket 返回 `403`（桌面端不受影响）。
2. MCP `create_resource_upload_url` / `create_resource_download_url` 生成的 URL 指向 `origin.<domain>`（执行上传/下载会绕过 EdgeOne）。
3. 公开分享页与知识库站点的 `canonical`、`og:url` 及 `.md` 链接露出 `origin.<domain>`。
4. 携带浏览器 `Origin` 头的 `/mcp` 请求返回 `403`（常规非浏览器 MCP 客户端不受影响）。
5. 会话管理显示的 IP / 地区为 EdgeOne 节点，登录防爆破的 IP 维度限流按回源出口 IP 聚合。

### 实测参考（HTTP 测速）

以下为群友使用 ITDOG（全国 333 节点 HTTP 测速，单次采样受运营商与时段影响，仅供参考）在接入 EdgeOne 前后的对比：

**加速前（Cloudflare 源站直连，全国大面积超时）：**

![Cloudflare 源站直连 HTTP 测速](assets/china-access/edgeone-before-http.webp)

**加速后（套腾讯云 EdgeOne 免费版，电信均 1.34s / 移动均 1.40s / 总平均 2.20s）：**

![腾讯云 EdgeOne 加速后 HTTP 测速](assets/china-access/edgeone-after-http.webp)

## 方案二：Cloudflare SaaS + 优选域名

通过 Cloudflare for SaaS 将回退源指向 Worker，并在外部分线 DNS 将访问域名指向低延迟 CF 节点。请求全程留在 CF 内部，**无方案一的 5 项限制**。  
注意：优选节点随时可能失效需自行维护；手动导流至非分配边缘 IP 属 **Cloudflare 服务条款灰色地带**（正规低流量个人笔记实操风险较低，切勿混用代理或大带宽分发）。本文不提供也不背书第三方公共优选域名。

**实测参考（Ping 延迟，非 HTTP 完整耗时，单次采样仅供参考）**：群友使用 ITDOG（全国 332 节点）实测电信均 86ms、移动均 87ms、联通均 167ms、总平均 107ms：

![Cloudflare 优选方案全国 Ping 测速](assets/china-access/cf-saas-ping.jpg)

## 方案三：官方原生替代

- **仅加速附件**：挂载 S3 兼容的国内对象存储（腾讯云 COS、阿里云 OSS 等）或配合 PicGo / PicList，见 [README.zh-CN.md](../README.zh-CN.md#存储扩展与第三方图床)。
- **全链路低延迟**：在境内 VPS / 家庭 NAS 使用 Docker 自托管，见 [使用 Docker 部署 EdgeEver](deploy-docker.zh-CN.md)。

## 致谢

感谢 [天马 AI 交流群](../README.zh-CN.md#wechat-group) 群友 **小歪**、**碧云无渡**、**Kory**、**天下**、**鹏程** 等分享的一线实测经验、延迟对比与踩坑讨论（包括小歪整理的腾讯云 EdgeOne 加速 Cloudflare Workers 部署笔记，以及多位群友在备案边界、D1/R2 迁移限制、自动更新兼容性与 Cloudflare 优选域名方案上的补充）。
