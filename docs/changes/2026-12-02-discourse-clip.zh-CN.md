# Discourse 主题剪藏（#929）

通用网页提取可能只保留一个 article，丢失同一主题的其他楼层。在已有整页剪藏入口识别 Discourse 主题，按楼号保存当前帖子流里可读的正文、作者和图片。主楼随虚拟滚动卸载时，仅保存仍在页面中的楼层，在笔记内注明范围。选区剪藏沿用原流程。

识别依据为主题页的 DOM/Meta，无域名清单。复用 Markdown 转换、图片归档和笔记创建，不增加权限、后台补抓或自动滚动。主要风险是误认普通网页或混入重复回帖；撤回适配器及其入口即可回滚。

验收覆盖普通域名与子路径、主楼和回帖、缺主楼的非连续楼层、重复楼号、隐藏内容、图片资源回写以及非主题页。另用公开 Discourse 主题核对实际页面结构。

原站将引用头像和表情显示在行内，转成普通图片会在编辑器中占据整个正文宽度。剪藏时省略头像，表情使用页面提供的字符或名称，保留引用文字和普通配图。仅依据 Discourse 的图片类名识别，防止误删小尺寸正文图。用同一楼层的原帖与保存结果截图对照验收。

## 验收结果

修改前，两项工具栏用例均只识别为普通网页。修改后，完整插件测试、插件 TypeScript 检查、Chromium 和 Firefox 构建通过。打包脚本在 [Discourse Meta](https://meta.discourse.org/t/newbie-to-discourse/213342) 读出 #1、#2，在 [Linux.do](https://linux.do/t/topic/3208166) 读出页面已挂载的全部六层（#1、#3–#7）。

修正前的回归用例将头像、表情和配图都转成了 Markdown 图片。修正后，带有头像、自定义表情和 16 像素正文配图的主题只上传正文配图，图片链接成功回写。插件 550 项测试、插件 TypeScript 检查、Chromium 和 Firefox 构建均通过。

从 Chrome for Testing 的插件弹窗重新剪藏到独立 SQLite 实例，在 ego lite 的 Web 编辑器打开比对。Linux.do 保存了 #1、#3–#10；主楼两张引用卡片保留标题、链接和摘录。Discourse Meta 保存了 #1 和 #2；第 2 楼中的自定义表情以行内 `:discourse:` 保留。两份笔记均无头像或表情图片引用。

| 对照位置 | 原帖 | 剪藏结果 |
| --- | --- | --- |
| Linux.do 主楼的 FAQ 引用 | [原帖截图](evidence/2026-12-02-discourse-clip/linuxdo-source.png) | [笔记截图](evidence/2026-12-02-discourse-clip/linuxdo-replies.png) |
| Discourse Meta 第 2 楼的问候和引用 | [原帖截图](evidence/2026-12-02-discourse-clip/meta-source.png) | [笔记截图](evidence/2026-12-02-discourse-clip/meta-note.png) |
