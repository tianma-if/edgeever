# 自托管与 Docker 架构预留

EdgeEver 通过 Docker 支持 VPS、NAS 和家庭服务器自托管，同时不会形成第二套
产品实现。Cloudflare 与 Docker 执行同一个 Hono 应用，仅在薄运行入口和基础
设施适配器边界存在差异。

## 当前边界

API 的业务逻辑和路由逻辑应依赖
`apps/api/src/storage-contract.ts` 中的存储契约，而不是直接依赖
Cloudflare SDK 类型。目前的具体实现位于
`apps/api/src/cloudflare-storage-adapter.ts`：

- `DatabaseAdapter`：SQL 语句与批处理。
- `BlobStoreAdapter`：附件的 `get`、`put` 和 `delete` 操作。

Cloudflare 将 D1/R2 适配器注入 `fetchEdgeEverApp`；Bun 入口则向同一个函数
注入 SQLite/文件系统或 SQLite/S3 适配器。两个入口均不得包含路由或业务判断。

共享的自托管配置结构定义为 `SelfHostedStorageConfig`，包含统一的应用
数据目录、SQLite 数据库文件和附件目录。

PostgreSQL 已通过与驱动无关的 `RelationalDatabaseAdapter` 和
`PostgreSQLStorageConfig` 契约预留为第二种关系数据库后端，但当前尚未实现。
SQLite 仍是自托管默认数据库；未来 PostgreSQL 更适合较大团队、更高写入并发
以及独立数据库运维场景。

## Docker 形态

正式支持的容器部署为单应用容器，只需挂载一个持久化 `/data` 目录：

```text
EdgeEver 容器
├── SQLite 数据库          -> /data/edgeever.sqlite
├── 凭据加密根密钥         -> /data/edgeever-secrets.json
└── 附件存储               -> /data/resources
```

自托管适配器继续复用现有 SQLite 结构和 `migrations/*.sql`；附件继续使用
`resources.object_key` 中保存的不透明对象键。运行入口支持本地文件系统和
S3 兼容对象存储两种后端。

未来实现 PostgreSQL 时，必须明确处理 SQL 方言以及 PostgreSQL 专用的全文搜索
和事务行为，并提供独立迁移策略，不能让现有 SQLite/D1 migration 文件产生歧义。

## 兼容性要求

- 保持 `/api/*`、`/mcp`、`/api/health` 以及探活用的 `/api/openapi.json` 不变。`/api/openapi.json` 不是 API 目录。
- 继续追加 `migrations/*.sql`，禁止为 Docker 分叉数据库结构。
- 根密钥必须通过环境变量或 Docker secrets 注入，不能写入镜像或数据库。自托管运行入口可以把副本写在 `/data`（SQLite 之外），以便 NAS/GUI 升级丢掉容器环境变量后仍能加密凭据。Cloudflare 继续只使用 Worker Secret。对象存储 Secret 与个人 AI 模型 API Key 默认从已有实例认证 Secret 派生各自用途的专用密钥；高级 AI 密钥轮换场景可选用 `EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY` 覆盖。所有凭据在数据库中只能保存为 AES-GCM 密文。
- 将 `/data` 作为唯一必需的应用持久化路径，方便 NAS 用户备份一个卷。
- 生产入口保持 `scripts/self-hosted-server.js`，并保留
  `scripts/self-hosted-server.mjs` 别名，以便 NAS/GUI 继续使用 v1.62 及更早版本
  保存的启动命令。
- 容器入口需要支持 `EDGE_EVER_AUTH_USERNAME`、`EDGE_EVER_AUTH_PASSWORD` 和
  会话配置，同时不能把 Cloudflare 专有配置当作前置条件。
- 登录暴力破解防护必须使用应用层的 SQLite/D1 兼容存储实现；Cloudflare
  Rate Limiting 和 WAF 只能作为部署层的可选增强，不能作为运行前提。
- 健康检查应区分进程可用、数据库就绪和附件存储就绪。

Secret、HTTPS、备份、升级与 NAS 权限等运维说明请查看
[使用 Docker 部署 EdgeEver](deploy-docker.zh-CN.md)。

Docker 镜像与本地开发共用同一个 Bun 运行入口：

```sh
bun run build:web
EDGE_EVER_AUTH_PASSWORD='<强密码>' bun run start:self-hosted
```

可通过 `EDGE_EVER_DATA_DIR` 指定需要由 Docker 或 NAS 卷持久化的目录。
长时间流式响应默认使用 120 秒空闲超时。可将
`EDGE_EVER_IDLE_TIMEOUT_SECONDS` 设置为 10 到 255 之间的值进行覆盖。

同一个入口也可以使用 S3 兼容对象存储：

```sh
EDGE_EVER_STORAGE_BACKEND=s3 \
EDGE_EVER_S3_ENDPOINT='http://minio:9000' \
EDGE_EVER_S3_REGION='us-east-1' \
EDGE_EVER_S3_BUCKET='edgeever' \
EDGE_EVER_S3_ACCESS_KEY_ID='<access-key>' \
EDGE_EVER_S3_SECRET_ACCESS_KEY='<secret-key>' \
bun run start:self-hosted
```

实现使用 `@aws-sdk/client-s3`，Cloudflare Worker 入口不会加载该 SDK。

## AI 模型请求

AI 模型请求默认由客户端直接发起，包括笔记生成、对话、标签建议、发现、信息图、连接测试、模型列表和扩展视频摘要。Web 端初始请求遇到浏览器网络或 CORS 限制时，通过已认证的实例中转兜底。中转仅允许访问当前工作区已保存并启用的模型服务接口，保留流式输出和取消能力，不转发浏览器 Cookie。已有 HTTP 响应或开始接收结果后的错误不会触发第二次模型调用。桌面端及原生移动端继续直连，内网端点须能从设备访问；Web 端兜底则要求实例能访问模型地址。旧生成接口仍要求升级客户端；中转复用客户端的 AI 编排逻辑，不在后端重复实现。模型服务可配置自定义 HTTP 请求头，值复用 AI 凭据的加密密钥保存，设置接口只返回请求头名称；客户端直连会合并这些请求头，Web relay 则只从服务端已保存配置解密注入，不信任浏览器传入的自定义头。
