import { describe, expect, test } from "bun:test";
import { formatMobileCopy, getMobileCatalog, localizeMissingNotebookName, localizeUntitledMemoTitle, toMobileSyncErrorSourceText, translateMobileText } from "./mobile-locale.tsx";

describe("mobile locale translation", () => {
  test("keeps Chinese copy unchanged for the Chinese locale", () => {
    expect(translateMobileText("正在同步笔记", "zh-CN")).toBe("正在同步笔记");
  });

  test("translates mobile-only static copy", () => {
    expect(translateMobileText("正在同步笔记", "en-US")).toBe("Syncing your notes");
    expect(translateMobileText("从相册选择", "en-US")).toBe("Choose from library");
    expect(translateMobileText("正在同步笔记", "ja")).toBe("ノートを同期しています");
    expect(translateMobileText("从相册选择", "ja")).toBe("ライブラリから選ぶ");
    expect(translateMobileText("正在同步笔记", "pl")).toBe("Synchronizowanie notatek");
    expect(translateMobileText("从相册选择", "pl")).toBe("Wybierz z galerii");
  });

  test("translates the buttons, statuses and errors that were shown in Chinese for every locale", () => {
    // These literals reach users through LocalizedText, Alert and Pressable,
    // which only translate copy that has a dictionary entry.
    const copy = [
      "确定", "好的", "登录", "删除失败", "删除中", "恢复中", "恢复失败", "创建失败", "请重试",
      "请检查网络后重试", "当前无法连接实例，请稍后重试", "换个关键词再试", "没有找到匹配笔记", "重试加载",
      "请先创建一个笔记本", "附件上传失败", "保存中", "准备中", "本地草稿", "未保存",
      "缺少笔记数据，无法打开富文本编辑器", "笔记加载失败", "进入编辑并聚焦标题", "编辑笔记标题",
      "更改笔记所属笔记本", "选择历史记录后可预览并恢复。", "当前无法读取附件。", "当前无法读取资源。",
      "请等待笔记同步完成。", "资源读取失败", "已取消下载", "当前设备无法打开系统分享面板",
      "下载失败，请重试", "存储与缓存", "附件缓存", "清理附件缓存", "附件缓存已清理",
      "登录成功但服务端没有返回移动端会话。请确认服务端已更新到支持 App 登录的版本。",
    ];
    // Japanese and Traditional Chinese write some terms with the same characters as Simplified Chinese.
    const sameInJapanese = new Set(["未保存"]);
    const sameInTraditionalChinese = new Set(["好的", "本地草稿"]);
    for (const locale of ["en-US", "ja", "pl", "ru", "zh-TW", "es", "de", "fr"]) {
      const untranslated = copy.filter((value) => translateMobileText(value, locale) === value
        && !(locale === "ja" && sameInJapanese.has(value))
        && !(locale === "zh-TW" && sameInTraditionalChinese.has(value)));
      expect({ locale, untranslated }).toEqual({ locale, untranslated: [] });
    }
    expect(translateMobileText("登录", "pl")).toBe("Zaloguj się");
    expect(translateMobileText("登录", "zh-TW")).toBe("登入");
    expect(translateMobileText("确定", "zh-CN")).toBe("确定");
  });

  test("translates settings, sign-in, sync, clip and resource copy in every locale", () => {
    const copy = [
      "登录设置", "AI 原生开源笔记与个人知识库", "默认颜色", "默认图标", "编辑外观 Work", "3 条笔记",
      "当前：Work", "切换到 Work", "展开 Work", "收起 Work",
      "当前工作区已暂停，请查收发送至注册邮箱的通知以了解账号状态。", "当前工作区不可用。",
      "当前工作区已暂停，请检查账号状态。", "当前工作区处于只读模式，暂不可保存更改。",
      "存储空间已达上限，请清理附件后重试。", "图片转存失败", "部分图片转存失败",
      "微信图片未能转存为笔记附件，已保留原图片链接，不影响保存当前剪藏。",
      "有 2 张微信图片未能转存为笔记附件，已保留原图片链接，其余图片已保存。",
      "没有找到可打开此文件的应用，请尝试「分享」或「下载」。", "资源操作失败，请重试。",
      "页面加载完成，但没有找到可剪藏的正文。",
    ];
    for (const locale of ["en-US", "ja", "pl", "ru", "zh-TW", "es", "de", "fr"]) {
      // Traditional Chinese writes "收起" with the same characters.
      const untranslated = copy.filter((value) => translateMobileText(value, locale) === value
        && !(locale === "zh-TW" && value === "收起 Work"));
      expect({ locale, untranslated }).toEqual({ locale, untranslated: [] });
    }
    expect(translateMobileText("登录设置", "en-US")).toBe("Account");
    expect(translateMobileText("有 2 张微信图片未能转存为笔记附件，已保留原图片链接，其余图片已保存。", "en-US")).toContain(": 2.");
  });

  test("prefers specific mobile-only templates over broader templates", () => {
    expect(translateMobileText("已加载 12 / 40 条笔记", "en-US")).toBe("Loaded 12 of 40 notes");
    expect(translateMobileText("筛选：Pinned · 3 条", "en-US")).toBe("Filter: Pinned · 3 notes");
    expect(translateMobileText("已加载 12 / 40 条笔记", "pl")).toBe("Wczytane notatki: 12 z 40");
    expect(translateMobileText("筛选：Przypięte · 3 条", "pl")).toBe("Filtr: Przypięte · notatki: 3");
  });

  test("uses shared translations for the descendant preference", () => {
    expect(translateMobileText("父笔记本中显示子笔记本笔记", "en-US")).toBe("Show notes from sub-notebooks");
    expect(translateMobileText("父笔记本中显示子笔记本笔记", "ja")).toBe("サブノートブックのノートを表示");
    expect(translateMobileText("是否在父笔记本中显示子笔记本中的笔记", "en-US")).toBe("Show notes from sub-notebooks in parent notebooks");
  });

  test("translates the hidden sub-notebook notes hint", () => {
    const hint = "子笔记本中还有 5 条笔记。可以打开子笔记本查看，或在设置中开启“父笔记本中显示子笔记本笔记”。";
    expect(translateMobileText(hint, "en-US"))
      .toBe("Its sub-notebooks still contain 5 notes. Open a sub-notebook to see them, or turn on \"Show notes from sub-notebooks\" in Settings.");
    expect(translateMobileText(hint, "ja"))
      .toBe("サブノートブックにはまだ 5 件のノートがあります。サブノートブックを開くか、設定で「サブノートブックのノートを表示」をオンにしてください。");
    expect(translateMobileText(hint, "pl"))
      .toBe("Notatki w podnotatnikach: 5. Otwórz podnotatnik, aby je zobaczyć, lub włącz w ustawieniach opcję „Pokazuj notatki z podnotatników”.");
    expect(translateMobileText("本级暂无笔记", "en-US")).toBe("No notes directly in this notebook");
    expect(translateMobileText("无法保存“父笔记本中显示子笔记本笔记”设置，请稍后重试", "en-US"))
      .toBe("Could not save the \"Show notes from sub-notebooks\" setting. Please try again.");
  });

  test("prefers specific shared templates over broader mobile-only templates", () => {
    expect(translateMobileText("永久删除 3 条笔记", "en-US")).toBe("Delete 3 notes permanently");
    expect(translateMobileText("当前：Inbox，3 条笔记", "en-US")).toBe("Current: Inbox, 3 notes");
    expect(translateMobileText("未匹配文案（括号详情）", "en-US")).toBe("未匹配文案（括号详情）");
  });

  test("translates the mixed English explanations from the Android locale report", () => {
    expect(translateMobileText("修改后会保留当前设备登录，并退出其他设备上的登录会话。", "en-US"))
      .toBe("Keeps this device signed in and signs out other sessions.");
    expect(translateMobileText("修改后会保留当前设备登录，并退出其他设备上的登录会话。", "ja"))
      .toBe("この端末のログインは維持し、他の端末のセッションは終了します。");
    expect(translateMobileText("添加标签", "en-US")).toBe("Add tags");
    expect(translateMobileText("没有找到适合这篇笔记的新标签。", "en-US")).toBe("No new tags fit this note.");
    expect(translateMobileText("切换产品界面的显示语言。", "en-US")).toBe("Choose the language used in the app.");
    expect(translateMobileText("当前密码不正确。", "en-US")).toBe("The current password is incorrect.");
    expect(translateMobileText("修改中...", "ja")).toBe("変更中...");
    expect(translateMobileText("正在剪藏文章", "en-US")).toBe("Clipping article");
    expect(translateMobileText("剪藏失败", "ja")).toBe("ページを取り込めませんでした");
    expect(translateMobileText("正文剪藏失败", "en-US")).toBe("Article extraction failed");
    expect(translateMobileText("微信文章请求失败（HTTP 404）。", "en-US")).toBe("The WeChat article request failed (HTTP 404).");
    expect(translateMobileText("分享的图片（2 张）", "ja")).toBe("共有された画像（2 枚）");
    expect(translateMobileText("分享的图片（2 张）", "pl")).toBe("Udostępnione obrazy (2)");
    expect(translateMobileText("剪藏失败", "pl")).toBe("Nie udało się zapisać strony");
    expect(translateMobileText("修改后会保留当前设备登录，并退出其他设备上的登录会话。", "pl"))
      .toBe("To urządzenie pozostanie zalogowane, a pozostałe sesje zostaną wylogowane.");
    expect(translateMobileText("来源：https://example.com", "en-US")).toBe("来源：https://example.com");
  });

  test("localizes only the default untitled title and the missing-notebook fallback", () => {
    expect(localizeUntitledMemoTitle("", "en-US")).toBe("Untitled note");
    expect(localizeUntitledMemoTitle("无标题笔记", "en-US")).toBe("Untitled note");
    expect(localizeUntitledMemoTitle("无标题笔记", "ja")).toBe("無題のノート");
    expect(localizeUntitledMemoTitle("  无标题笔记  ", "zh-CN")).toBe("无标题笔记");
    expect(localizeUntitledMemoTitle("会议记录", "en-US")).toBe("会议记录");
    expect(localizeMissingNotebookName("en-US")).toBe("Uncategorized");
    expect(localizeMissingNotebookName("ja")).toBe("未分類");
    expect(localizeMissingNotebookName("pl")).toBe("Nieprzypisane");
    expect(localizeMissingNotebookName("ru")).toBe("Без блокнота");
    expect(localizeMissingNotebookName("zh-TW")).toBe("未分類");
    expect(localizeMissingNotebookName("es")).toBe("Sin clasificar");
    expect(localizeMissingNotebookName("de")).toBe("Ohne Kategorie");
    expect(localizeMissingNotebookName("fr")).toBe("Non classé");
    expect(localizeMissingNotebookName("zh-CN")).toBe("未分类");
  });

  test("translates accessibility label templates for every locale", () => {
    expect(translateMobileText("编辑笔记标题：Plan", "pl")).toBe("Edytuj tytuł notatki: Plan");
    expect(translateMobileText("新建标签 praca", "pl")).toBe("Utwórz tag praca");
    expect(translateMobileText("标签 praca", "en-US")).toBe("Tag praca");
    expect(translateMobileText("已缓存 12.4 MB（上限 500 MB）", "en-US")).toBe("Cached 12.4 MB (limit 500 MB)");
    expect(translateMobileText("已缓存 12.4 MB（上限 500 MB）", "ja")).toBe("キャッシュ済み 12.4 MB（上限 500 MB）");
    expect(translateMobileText("Ustawienia，发现新版本", "pl")).toBe("Ustawienia, dostępna aktualizacja");
    expect(translateMobileText("新建标签 x", "ja")).toBe("タグ x を作成");
  });

  test("reads native copy from the shared catalog for every locale", () => {
    expect(getMobileCatalog("pl").mobile.update.title).toBe("Aktualizacje aplikacji");
    expect(getMobileCatalog("ja").mobile.update.title).toBe("アプリのアップデート");
    expect(getMobileCatalog("en-US").mobile.update.title).toBe("App updates");
    expect(getMobileCatalog("zh-CN").mobile.update.title).toBe("应用更新");
    expect(getMobileCatalog("zh-TW").mobile.update.title).toBe("應用更新");
    expect(getMobileCatalog("es").mobile.update.title).toBe("Actualizaciones de la app");
    expect(getMobileCatalog("de").mobile.update.title).toBe("App-Updates");
    expect(getMobileCatalog("fr").mobile.update.title).toBe("Mises à jour de l'application");
    expect(formatMobileCopy(getMobileCatalog("pl").mobile.login.serverError, { status: 503 }))
      .toBe("Instancja zwróciła błąd serwera (HTTP 503).");
    expect(formatMobileCopy("{{known}} {{missing}}", { known: "a" })).toBe("a {{missing}}");
  });

  test("localizes the suspicious overwrite sync error the server reports in English", () => {
    const source = toMobileSyncErrorSourceText("Save blocked because the title changed while most of the note content disappeared.");
    expect(translateMobileText(source, "pl")).toStartWith("Zapis zablokowany");
    expect(translateMobileText(source, "en-US")).toStartWith("Save blocked: the title changed");
    expect(translateMobileText(source, "zh-CN")).toStartWith("已阻止保存");
    expect(toMobileSyncErrorSourceText("Network request failed")).toBe("Network request failed");
    expect(toMobileSyncErrorSourceText(null)).toBeNull();
  });

  test("translates notebook directory drawer copy across locales", () => {
    expect(translateMobileText("笔记本目录", "en-US")).toBe("Notebooks");
    expect(translateMobileText("返回上一级", "en-US")).toBe("Back");
    expect(translateMobileText("查看「Work」笔记", "en-US")).toBe("View notes in Work");
    expect(translateMobileText("查看「Work」笔记", "ja")).toBe("「Work」のノートを表示");
    expect(translateMobileText("查看「Work」笔记", "zh-TW")).toBe("檢視「Work」筆記");
    expect(translateMobileText("查看「Work」笔记", "pl")).toBe("Zobacz notatki w „Work”");
  });

  test("translates clipboard clip copy across locales", () => {
    const keys = [
      "从剪贴板剪藏",
      "识别剪贴板中的链接或文本并创建笔记",
      "剪贴板为空",
      "请先复制网页链接或文本后再试。",
      "无法读取剪贴板",
      "请检查系统剪贴板权限后再试。",
      "检测到剪贴板链接",
      "剪藏",
      "忽略",
      "切回应用时识别剪贴板链接",
      "开启后，切换回 EdgeEver 时会读取剪贴板中的网页链接并提示剪藏；关闭可避免系统弹出读取剪贴板提示。",
      "是否在切回应用时识别剪贴板链接",
    ];
    for (const locale of ["en-US", "ja", "pl", "zh-TW", "ru", "es", "de", "fr"]) {
      const untranslated = keys.filter((key) => translateMobileText(key, locale) === key);
      expect({ locale, untranslated }).toEqual({ locale, untranslated: [] });
    }
  });

  test("translates redesigned general settings copy across locales", () => {
    const keys = [
      "外观与语言",
      "浏览与编辑",
      "媒体与存储",
      "外观",
      "浅色",
      "深色",
      "清理",
      "查看父笔记本时，一并列出子笔记本中的笔记。",
      "阅读时轻点正文即可落光标编辑；关闭时需双击或点编辑按钮。",
      "切回应用时检测网页链接并提示剪藏；关闭可减少系统读取提示。",
      "上传前将大图转为 WebP，保留长截图清晰度并跳过小图与动图。",
    ];
    const sameInTraditionalChinese = new Set(["清理", "深色"]);
    const sameInJapanese = new Set(["外观"]);
    for (const locale of ["en-US", "ja", "pl", "zh-TW", "ru", "es", "de", "fr"]) {
      const untranslated = keys.filter((key) => translateMobileText(key, locale) === key
        && !(locale === "zh-TW" && sameInTraditionalChinese.has(key))
        && !(locale === "ja" && sameInJapanese.has(key)));
      expect({ locale, untranslated }).toEqual({ locale, untranslated: [] });
    }
  });

  test("translates batch move feedback and error copy", () => {
    for (const locale of ["en-US", "ja", "pl", "zh-TW"]) {
      expect(translateMobileText("移动失败，请重试", locale)).not.toBe("移动失败，请重试");
      expect(translateMobileText("已将 3 条笔记移动到「旅行」", locale)).not.toBe("已将 3 条笔记移动到「旅行」");
      expect(translateMobileText("已撤销移动", locale)).not.toBe("已撤销移动");
      expect(translateMobileText("撤销失败", locale)).not.toBe("撤销失败");
      expect(translateMobileText("合并笔记", locale)).not.toBe("合并笔记");
      expect(translateMobileText("合并失败", locale)).not.toBe("合并失败");
    }
  });
});
