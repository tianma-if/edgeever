# 从全部笔记中隐藏笔记本（#889）

## 问题与范围

[原帖](https://github.com/tianma-if/edgeever/issues/889)中的工具通过 MCP 和 API 高频更新日志，占据「全部笔记」顶部。[最新讨论](https://github.com/tianma-if/edgeever/issues/889#issuecomment-7663688915)建议先做账号级开关。基线为上游 `main` 的 `864ed692`。

Web 和 Electron 的笔记本菜单提供隐藏和恢复操作。默认显示，仅排除本笔记本直属的普通和置顶笔记，子笔记本独立。直接进入笔记本、全局搜索、标签、回收站、快速切换、分享、权限、普通 API 和 MCP 保持原行为。原生移动端、命名视图管理和通用规则引擎不在本次范围内。

## 方案与风险

- 现有启动和子笔记本显示偏好仅保存在本机。迁移 `0117` 按用户和笔记本保存排除关系，避开上游 `0115` 和 [#1051](https://github.com/tianma-if/edgeever/pull/1051) 的 `0116`。复用笔记本更新、首次同步、增量同步和离线队列。Web 按实例和账号隔离 IndexedDB，桌面端使用对应账号的 SQLite。离线操作立即生效，重连后同步，未确认的选择须保留。
- 仅工作区的「全部笔记」显式指定列表范围。集中解析排除条件，供查询和缓存共用。服务端、Web 镜像和桌面 SQLite 均在计数、排序、游标和分页前排除。变更范围时重建列表，协调单选和多选。保留完整同步数据，以便离线搜索和直接打开。后续命名视图可复用查询入口。
- 存储与迁移属于高风险改动。最坏后果包括偏好串号、离线覆盖、页面漏项、选中已移出的笔记和重复扫描增加 D1 读取。只保存显示偏好，不改写笔记正文或授权。可关闭开关恢复显示。回退时保留数据库和待同步记录，撤回应用代码并重新打开列表。旧客户端仍按原规则显示。新版服务端和客户端须配套验证。

## 列表复核

合成数据复现了两个影响验收的问题。进入子本读取详情后，父本首页会把后续页面的已有笔记计作新增，131 条显示为 132 条。恢复 280 条笔记后，每次追加页面都会滚回第一条选中笔记，连续发生五次。详情刷新保留未加载条目的原有计数，翻页仅在选中 ID 或位置变化时自动定位。检查父子本来回切换、远程编辑和完整滚动中的计数、顺序与选中项，避免影响主动切换笔记时的定位。回退可单独撤回缓存与滚动调整。

复核还发现，直接进入笔记本并选中 50 条笔记后，切换该本在「全部笔记」的可见性会清空多选。应由当前列表按可见笔记协调选中项。验证直接进入时保留多选，回到「全部笔记」后排除项不再可操作。

## 验收

1. 用隔离的旧版 D1 和桌面用户目录升级，核对数据、默认值、同账号跨端同步、异账号隔离、离线保存、重连及重启。
2. 用超过一页的最新及置顶笔记验证隐藏、恢复、子本独立、时间及标题双向排序、筛选、总数和翻页无重漏。记录代表性数据的累计读取和计数次数。
3. 在 Web 和 macOS Electron 开发版验证菜单、选中项、搜索与直接打开、标签、回收站、快速切换、分享、保存、移动以及 API 更新。保留合成数据截图和脱敏日志。
4. 运行相关真实依赖测试、类型检查、lint 和 Web 构建，按正确性、简化和设计适配性复审。

## 实现和验证结果

- 在笔记本「更多」或右键菜单选择「从全部笔记中隐藏」，同一位置可恢复。会话用户通过 `PATCH /api/v1/notebooks/:id` 提交 `hiddenFromAllNotes`。仅修改偏好时写入排除关系并产生笔记本同步事件，笔记本时间戳保持不变。只有工作区的全部笔记请求带 `scope=all-notes`。指定笔记本、搜索、标签或回收站时忽略该范围。令牌和 MCP 保持原有访问范围。
- [升级与读取记录](evidence/2026-12-13-hide-from-all-notes/verification.json)覆盖本地 D1 和桌面 SQLite。上游 `864ed692` 的旧库从 `0115` 升至 `0117`，D1 保留 280 条有效笔记，桌面保留旧笔记本、笔记和两条待同步记录。四份升级前后数据库均通过完整性检查。复核上游 `76d46a93` 时没有新增迁移，未合并的 #1051 仍使用 `0116`。
- [接口与权限](evidence/2026-12-13-hide-from-all-notes/api.txt)验证两个账号、两个会话、完整和增量同步、普通 REST 和 MCP、受限令牌、站内共享与本地公开分享。Web 在同一浏览器切换两个含同名笔记本的[账号](evidence/2026-12-13-hide-from-all-notes/web-accounts.jsonl)，第二个账号的总数按 15、14、15 变化，首个账号仍为 156。
- [Web](evidence/2026-12-13-hide-from-all-notes/web-pages.jsonl) 和 [macOS arm64 Electron 44.10.2 开发版](evidence/2026-12-13-hide-from-all-notes/electron.txt)使用同一隔离实例和合成数据。每页 50 条，隐藏直属 124 条后共 156 条，含子本 7 条和置顶 63 条。更新时间、创建时间和标题双向排序均与服务端逐条比对。置顶分两页，恢复 280 条分六页，无重漏。子本再隐藏后剩 149 条。移入、移出后为 155、156 条。直接打开父本保留 131 条，切换时 50 条多选不变。全部笔记中隐藏选中项后不再可操作。
- 搜索直达、快速切换、标签编辑、回收站恢复、分享与撤销、编辑后立即隐藏和外部 API 更新均通过。Web 的[离线记录](evidence/2026-12-13-hide-from-all-notes/web-offline.jsonl)包含连续切换后再重命名，两项修改均在重连后写入服务端。桌面断网恢复显示后，在重连时同步到 Web。独立用户目录重启读回加密会话、正文和显示设置。桌面日志中两处定位超时已核实为标签包含 `#` 和只读链接框省略 `type` 属性，使用真实标签文字和可访问名称[补测通过](evidence/2026-12-13-hide-from-all-notes/electron-followup.txt)。
- 迁移增加两个活动笔记时间索引，会增加建索引和写入成本。按置顶分段后，以时间和 ID 定位。每页 40 条、隐藏一半时，320 条和 1,280 条分别读取 4 页和 16 页，六种排序的本地 D1 累计 `rows_read` 分别为 1,157–1,525 和 4,625–6,084，每次遍历计数一次。Web 在首页建立有序 ID 列表，后续按页取值。桌面在当前 SQLite 连接缓存排序结果，写入后重建。
- 通过 37 项服务端测试、53 项 Web 与共享逻辑测试、23 项 Rust 测试及下列检查。复核了查询边界、保存与移动、队列确认竞态和迁移成本。验证限于本地开发环境，未覆盖正式安装包、自动升级、其他操作系统或生产数据量。新版开关依赖已迁移的服务端。


```sh
bun test apps/api/src/{all-notes.integration,memo-title-order.integration,memo-list-service,notebook-service,sync-routes}.test.mjs
bun test tests/web-memo-list-cache.test.ts packages/shared/src/{notebooks,startup-notebook,memo-title}.test.mjs apps/web/src/lib/{memo-list-virtual,startup-notebook-preference}.test.mjs
cargo test --locked --manifest-path crates/desktop-sidecar/Cargo.toml
rustfmt --edition 2021 --check --config skip_children=true crates/desktop-sidecar/src/{catalog,memo,sync}.rs
bun run typecheck
bun run typecheck:mobile
bun run lint
bun run build:web
git diff --check
```

## 同步上游 main

同步至 `28ebe64d`，保留原功能范围。复核与行笔记的兼容性，复跑相关测试、类型检查和 Web 构建，单独记录上游已有的 CI 失败。

125 项 Bun 测试与 23 项 Rust 测试通过。在 Chromium 中先隐藏目标笔记本，再执行行笔记用例，搜索打开表格、编辑行笔记、标题同步和分享权限均通过。改动文件的静态检查、类型检查和 Web 构建通过。桌面界面验收沿用同步前记录。
