# 桌面端本机 Agent 新增 opencode

[English](2026-12-03-desktop-opencode-agent.md)

## 问题与目标

opencode（anomalyco/opencode，原 sst/opencode）自 v0.15.10 起内置 stdio ACP 入口（`opencode acp`），但 EdgeEver 本机 Agent 列表此前没有它。新增内置本机 Agent **OpenCode**，直接以 ACP 驱动用户自行安装的 opencode，在 EdgeEver 现有本机 Agent 功能集内与其他内置 Agent 同等能力。

## 允许变更与验收

1. 在桌面端适配器注册表与设置页/侧边栏登记 `openCode`（"OpenCode"）。以 `opencode acp`（stdio，ACP 协议版本 1）启动。不做托管安装：未安装时设置页提示用户自行安装 opencode（v0.15.10 及以上；EdgeEver 直接使用本机 `opencode` 命令，无需下载单独适配器）。
2. 解析：POSIX 复用共享 CLI 查找（PATH、`~/.local/bin`、Homebrew 目录，并为 shim 安装补充 PATH 环境变量）；Windows 需要专用 resolver，因为 npm 包只在 PATH 放置 `.cmd`/`.ps1` 垫片（无法以 `shell:false` 启动），按顺序探测：PATH 中的 `opencode.exe`、`~/.opencode/bin/opencode.exe`（官方安装脚本）、以及各桌面工具目录与 PATH 目录下的 `<目录>/node_modules/@opencode/cli/bin/opencode.exe`（npm 布局，含 scoop nodejs 目录 junction）。
3. 与所有现有 Agent 一致不做 `--version` 探测；最低版本（v0.15.10，首个支持 ACP 的版本）仅在本文档标注。
4. OpenCode 与其他本机 Agent 一样注入 EdgeEver 笔记访问 MCP 服务器：`wantsNotes` 包含 openCode，仅 OpenClaw 保留排除。此处相对最初计划修订：原计划依据上游文档「不支持 MCP over ACP」加入排除；在 opencode v2.4.4 真机实验证明会话级 stdio MCP 注入可用（`session/new` 接受、opencode 主动拉起、完成 MCP 握手并成功调用工具）后，移除排除与设置页提示文案。
5. 登录不进应用内：opencode 的 `opencode-login` 方式需要 EdgeEver 未声明的终端登录客户端能力，因此 openCode 不显示通用登录按钮与「可用登录方式」提示；`needs_login` 显示 OpenCode 专属状态文案，并提示在终端运行 `opencode auth login`。
6. 前端：适配器列表与单选项、AI 侧边栏 Logo（lobe-icons 的 `opencode` 图标，来源记录于 `sources.json`）、九种语言文案。

## 边界、风险与恢复

- 改动为注册表新增分支加界面/文案面；共享的 spawn/握手/warm session/prompt 主链路未动。唯一涉及共享路径的是从 `wantsNotes` 排除中移除 `openCode`（OpenClaw 保留排除），由现有 OpenClaw 会话测试与 opencode 会话测试（断言注入笔记访问 MCP 服务器）覆盖。
- 不涉及 EdgeEver 自身账号、数据存储或迁移；回滚撤回本次提交即可，opencode 凭据保存在 CLI 自己的配置目录。
- 上游 issue anomalyco/opencode#64686（「Windows 上 session 方法全部挂起」，报告覆盖至 v1.19.6）在 Windows v2.4.4 未复现；旧 V1 安装可能仍受影响，文档基线为 v2.4.x 一类安装，硬性最低为 v0.15.10。

## 实现与验收结论

- 单元测试：POSIX 经 PATH 解析与未安装兜底；Windows 从 npm 包布局、官方安装布局及两者皆无时解析；opencode 会话测试断言注入 EdgeEver 笔记访问 MCP 服务器且权限请求自动放行；设置卡状态（未安装提示、需要登录的状态与提示、不出现应用内登录按钮）。
- Windows 真机验证（opencode v2.4.4，npm `@opencode/cli` 安装）：
  - 仓库 resolver 在 PATH 只有 `.cmd` 垫片的情况下仍从 npm 布局找到真身可执行文件（`...\node_modules\@opencode\cli\bin\opencode.exe`）。
  - 仓库自身 `probeAdapter` 约 6.4 秒返回 `available`，上报 `opencode-login` 登录方式与 `image`、`embeddedContext` 提示能力。
  - 裸 ACP 握手确认 `initialize`（约 4.4 秒）与 `session/new`（约 6.4 秒）完成，无 #64686 挂起。
  - ACP 笔记访问（2026-12-04 补充）：通过 `session/new` 的 `mcpServers` 注入最小 stdio MCP 服务器，真实 opencode v2.4.4 接受并主动拉起、完成 MCP 握手、成功调用工具（initialize 声明 `mcpCapabilities: {http:true, sse:false}`）；上游文档「不支持 MCP over ACP」对 v2 已过时，因此修订最初的 `wantsNotes` 排除。
- `bun run typecheck` 通过。Windows 本地：i18n 键齐备测试（`catalog.test.mjs`、`locales.test.mjs`）、设置卡与 `desktop-acp` 测试、AI 侧边栏本机进程测试均通过。完整 `bun run test:desktop` 在本机（单核瓶颈的 Windows）运行 4 小时后终止；`acp-host.test.mjs` 在 Windows 上本就无法加载（其顶层 `/bin/echo` 探测为存量问题），完整套件（含 ACP 会话测试）须在 CI（Ubuntu）运行。
