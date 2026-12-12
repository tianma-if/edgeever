# 使用 Floo 部署 EdgeEver

EdgeEver 在 Floo 与 Docker 中共用同一套 Web 应用、Hono 路由、业务服务、鉴权、
MCP 实现和只增不改的 migration。Floo 部署以托管服务的方式运行官方 Docker
镜像，因此同样使用 Bun + SQLite + 本地文件（或 S3 兼容对象存储），见
[使用 Docker 部署 EdgeEver](deploy-docker.zh-CN.md)。区别仅在托管层：Floo
负责运行容器、终止 HTTPS，并将实例配置保存为 Secret，无需维护宿主机、
Docker 安装或反向代理。

[Floo](https://getfloo.com) 是供 Agent 构建和运行生产 Web 应用的平台，提供
托管、Postgres、鉴权、定时任务和存储，全部通过其 MCP 服务器和 API 管理。
连接到 Floo 的 Agent 会为你部署和运维 EdgeEver 服务。

## 环境要求

- Floo 账号和 Floo API 密钥，以 `FLOO_KEY` 环境变量的形式提供给你的 Agent。
- 一个已连接到 Floo MCP 服务器的 Agent（见下文）。
- 为新建的 EdgeEver 数据库设置高强度管理员密码。生产环境没有默认密码。

## 将 Agent 连接到 Floo

Floo 提供远程 MCP 服务器，使用 Streamable HTTP，地址为
`https://api.getfloo.com/mcp`。在 Agent 的 MCP 设置中按如下方式配置，并将
API 密钥作为 Bearer 令牌传入：

```json
{
  "mcpServers": {
    "floo": {
      "type": "streamable-http",
      "url": "https://api.getfloo.com/mcp",
      "headers": { "Authorization": "Bearer ${FLOO_KEY}" }
    }
  }
}
```

OAuth 和各客户端的具体设置见 [Floo MCP 指南](https://getfloo.com/docs/guides/mcp)。

## 部署

让你的 Agent 按以下设置创建服务，配置以仓库的 `compose.yaml` 为参照：

| 设置 | 值 |
| ---- | -- |
| 镜像 | `ghcr.io/tianma-if/edgeever`，固定到正式版本标签（如 `vX.Y.Z`），不要使用 `latest` |
| 端口 | `8787`（镜像默认值；健康检查为 `GET /api/health`） |
| 持久化存储 | 挂载到 `/data` 的持久卷 |
| 重启策略 | 除非手动停止，否则自动重启 |

实例配置必须保存为 Floo 的 Secret 和环境变量，不得写入受版本控制的文件：

| 变量 | 默认值 | 用途 |
| ---- | ------ | ---- |
| `EDGE_EVER_AUTH_USERNAME` | `admin` | 初始管理员用户名 |
| `EDGE_EVER_AUTH_PASSWORD` | 无 | 初始密码；新建数据库时必填，必须保存为 Secret |
| `EDGE_EVER_AUTH_PASSWORD_HASH` | 无 | 明文初始密码的 PBKDF2 哈希替代方案 |
| `EDGE_EVER_SESSION_TTL_DAYS` | `400` | 登录会话有效期 |
| `EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY` | 持久化于 `/data` | 可选的独立 AI 凭据加密密钥。未设置时，EdgeEver 将生成的密钥保存在 `/data/edgeever-secrets.json`。 |
| `EDGE_EVER_CONTAINER_IMAGE` | 无 | 设置为 `ghcr.io/tianma-if/edgeever`，使系统信息能报告镜像来源 |

`EDGE_EVER_ALLOW_UNAUTHENTICATED=true` 仅供隔离的开发环境使用。不要将未鉴权
的实例暴露到网络中。

可选的 S3 兼容附件存储与 Docker 指南完全一致：设置
`EDGE_EVER_STORAGE_BACKEND=s3`，并将 `EDGE_EVER_S3_*` 变量保存为 Floo 的
Secret 和环境变量。SQLite 仍保留在 `/data` 卷中。

## 验证

部署完成后确认：

- `https://<your-floo-domain>/api/health` 返回 `200` 且包含 `"ok": true`
- `admin`（或你配置的 `EDGE_EVER_AUTH_USERNAME`）可以使用通过
  `EDGE_EVER_AUTH_PASSWORD` Secret 提供的密码登录

Floo 通过其域名以 HTTPS 提供实例访问，也可以在 Floo 中绑定自定义域名。
不要公开 SQLite、`/data` 或对象存储的管理端口。

## 数据、备份与恢复

所有需要在重新部署后保留的数据都位于持久化的 `/data` 卷中，布局与 Docker
一致：

```text
/data/edgeever.sqlite            SQLite 数据库
/data/edgeever-secrets.json      凭据加密根密钥
/data/resources/                 本地图片与附件
```

使用 EdgeEver 的 ZIP 导出进行可移植的内容备份。如需完整恢复实例，还应在
服务停止时为 `/data` 卷做快照，并将显式设置的
`EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY` 另行保存在 Secret 备份中。恢复只能
在 EdgeEver 停止时写入空卷。启用 S3 存储时，须单独备份存储桶。

## 升级与回滚

先备份，再让你的 Agent 使用新的正式版本标签重新部署服务：

```text
EDGE_EVER_VERSION=vX.Y.Z
```

容器在开始接受流量前会应用与 D1 相同的只增不改的 `migrations/*.sql`。
应用回滚不会撤销数据库 migration；需要回滚数据时，恢复升级前的卷备份。
Docker 指南中关于受笔记本限制令牌的回滚警告同样适用于此处，因为 Floo
运行的是相同的镜像和 migration。

在 Floo、Docker 与 Cloudflare 之间迁移时，使用 EdgeEver 完整的备份/导出与
恢复流程。不要复制正在运行的数据库文件，也不要改写 migration 历史。
