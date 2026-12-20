import SwiftUI

struct ShareImportAlert: Identifiable {
    let id = UUID()
    let title: String
    let message: String
    var draft: WebClipDraft? = nil
}

extension WorkspaceView {
    var shareProgressTitle: String {
        isImportingWeChat
            ? env.preferences.t("正在导入微信聊天记录", en: "Importing WeChat chat", ja: "WeChat のチャットを取り込んでいます", pl: "Importowanie czatu WeChat")
            : env.preferences.t("正在剪藏文章", en: "Clipping article", ja: "記事を取り込んでいます", pl: "Przechwytywanie artykułu")
    }

    var shareProgressDescription: String {
        isImportingWeChat
            ? env.preferences.t("正在保存消息和附件…", en: "Saving messages and attachments…", ja: "メッセージと添付ファイルを保存しています…", pl: "Zapisywanie wiadomości i załączników…")
            : env.preferences.t("正在提取标题、正文和图片链接…", en: "Extracting the title, body, and image links…", ja: "タイトル、本文、画像リンクを抽出しています…", pl: "Wyodrębnianie tytułu, treści i linków do obrazów…")
    }

    func consumeIncomingContent() {
        consumeShare()
        consumeWeChatArchive()
    }

    private func consumeWeChatArchive() {
        guard scenePhase == .active, !isImportingWeChat, !isImportingShare, shareImportAlert == nil,
              !showSettings, !showNewNote, editingMemo == nil,
              let scope = env.session.dataScope, let session = env.session.session,
              let baseURL = try? EdgeEverURLNormalizer.normalizeInstanceURL(session.baseUrl),
              let notebook = store.activeNotebook ?? store.notebooks.first(where: { $0.slug == "inbox" }) ?? store.notebooks.first,
              let directory = WeChatShareInbox.sharedDirectory, let item = WeChatShareInbox.next(in: directory)
        else { return }
        isImportingWeChat = true
        // Pin this import to the instance and account that accepted it.
        let client = APIClient(baseURL: baseURL, token: session.token)
        Task {
            var archive: WeChatChatArchive?
            var succeeded = false
            defer {
                if let archive { try? FileManager.default.removeItem(at: archive.temporaryDirectory) }
                try? FileManager.default.removeItem(at: item.directory)
                isImportingWeChat = false
                if succeeded {
                    consumeIncomingContent()
                }
            }
            do {
                guard let formatter = Bundle.main.url(forResource: "wechat-chat-transcript", withExtension: "cjs") else {
                    throw WeChatArchiveError.invalidArchive
                }
                let prepared = try await Task.detached(priority: .userInitiated) {
                    try WeChatChatArchive.prepare(item.archiveURL, formatterURL: formatter)
                }.value
                archive = prepared
                guard env.session.dataScope == scope else { return }
                // Release the original before making server writes. An interrupted
                // upload must not be replayed as a second note after relaunch.
                try FileManager.default.removeItem(at: item.directory)
                let memo = try await WeChatChatImport.save(prepared, notebookID: notebook.id, client: client)
                try? env.mirror.upsertMemo(scope: scope, memo: memo)
                guard env.session.dataScope == scope else { return }
                store.clearSelection()
                store.reload(env: env)
                path = NavigationPath()
                path.append(memo.id)
                succeeded = true
            } catch {
                guard env.session.dataScope == scope else { return }
                shareImportAlert = ShareImportAlert(
                    title: env.preferences.t("无法导入微信聊天记录", en: "Could not import the WeChat chat", ja: "WeChat のチャットを取り込めませんでした", pl: "Nie udało się zaimportować czatu WeChat"),
                    message: weChatImportErrorMessage(error, prepared: archive != nil)
                )
            }
        }
    }

    private func weChatImportErrorMessage(_ error: Error, prepared: Bool) -> String {
        switch error as? WeChatArchiveError {
        case .insufficientSpace:
            return env.preferences.t("手机存储空间不足。请释放一些空间，然后从微信重新分享。", en: "Free up storage on your iPhone, then share the chat again.", ja: "iPhone の空き容量を増やしてから、チャットを再共有してください。", pl: "Zwolnij miejsce na iPhonie, a następnie udostępnij czat ponownie.")
        case .expansionLimit:
            return env.preferences.t("解压后的聊天记录超过 256 MB。请分批从微信分享。", en: "The extracted chat exceeds 256 MB. Share it in smaller batches.", ja: "展開後のチャットが 256 MB を超えています。分割して共有してください。", pl: "Rozpakowany czat przekracza 256 MB. Udostępnij go w mniejszych partiach.")
        case .incompleteMemo:
            return env.preferences.t("导入中断，可能留下了一条未完成的笔记。", en: "The import was interrupted and may have left an incomplete note.", ja: "取り込みが中断され、不完全なノートが残っている可能性があります。", pl: "Import został przerwany i mógł pozostawić niekompletną notatkę.")
        default:
            return prepared
                ? env.preferences.t("请检查网络连接，然后从微信重新分享。", en: "Check your connection and share the chat from WeChat again.", ja: "ネットワーク接続を確認し、WeChat から再共有してください。", pl: "Sprawdź połączenie, a następnie udostępnij czat ponownie z WeChat.")
                : env.preferences.t("无法读取聊天压缩包。请从微信重新分享聊天记录。", en: "Could not read the chat archive. Share the chat from WeChat again.", ja: "チャットのアーカイブを読み込めませんでした。WeChat から再共有してください。", pl: "Nie udało się odczytać archiwum czatu. Udostępnij czat ponownie z WeChat.")
        }
    }

    private func consumeShare() {
        guard ShareHandoffStore.canConsumeIncomingShare(
            isActive: scenePhase == .active,
            isImportingWeChat: isImportingWeChat,
            isImportingShare: isImportingShare,
            hasAlert: shareImportAlert != nil,
            showSettings: showSettings,
            showNewNote: showNewNote,
            isEditingMemo: editingMemo != nil,
            isSyncing: env.isSyncing,
            hasNotebooks: !store.notebooks.isEmpty
        ) else { return }
        let payloads = env.shareHandoff.consumePending()
        guard !payloads.isEmpty else { return }
        let sharedImages = env.shareHandoff.sharedImages(from: payloads)
        if !sharedImages.isEmpty {
            guard !store.notebooks.isEmpty else {
                sharedImages.forEach(env.shareHandoff.removeImage)
                shareImportAlert = ShareImportAlert(
                    title: env.preferences.t("无法保存图片", en: "Unable to save images", pl: "Nie można zapisać obrazów"),
                    message: env.preferences.t("请先在 EdgeEver 中创建一个笔记本。", en: "Create a notebook in EdgeEver first.", pl: "Najpierw utwórz notatnik w EdgeEver.")
                )
                return
            }
            openCreateNote(
                seed: CreateMemoSeed(
                    title: sharedImages.count == 1
                        ? env.preferences.t("分享的图片", en: "Shared image", pl: "Udostępniony obraz")
                        : env.preferences.t("分享的图片（\(sharedImages.count) 张）", en: "Shared images (\(sharedImages.count))", pl: "Udostępnione obrazy (\(sharedImages.count))"),
                    contentMarkdown: "",
                    tagsText: ""
                ),
                sharedImages: sharedImages
            )
            return
        }
        guard let sourceURL = WebClipper.sharedWebURL(from: payloads) else {
            shareImportAlert = ShareImportAlert(
                title: env.preferences.t("无法剪藏", en: "Unable to clip", pl: "Nie można przechwycić strony"),
                message: env.preferences.t("分享内容里没有可识别的网页链接。", en: "The shared content does not contain a recognizable web link.", pl: "Udostępniona treść nie zawiera rozpoznawalnego linku do strony.")
            )
            return
        }
        guard !store.notebooks.isEmpty else {
            shareImportAlert = ShareImportAlert(
                title: env.preferences.t("无法保存剪藏", en: "Unable to save clip", pl: "Nie można zapisać wycinka"),
                message: env.preferences.t("请先在 EdgeEver 中创建一个笔记本。", en: "Create a notebook in EdgeEver first.", pl: "Najpierw utwórz notatnik w EdgeEver.")
            )
            return
        }

        isImportingShare = true
        if WebClipper.isWeChatArticle(sourceURL) {
            incomingClipURL = sourceURL
        } else {
            Task {
                let draft = await WebClipper.build(sourceURL, labels: webClipLabels)
                finishClip(draft)
            }
        }
    }

    func finishRenderedClip(_ page: RenderedWebPage, sourceURL: URL) {
        finishClip(WebClipper.buildRendered(sourceURL, page: page, labels: webClipLabels))
    }

    private var webClipLabels: WebClipLabels {
        WebClipLabels(
            sourceLabel: env.preferences.t("来源", en: "Source", ja: "出典", pl: "Źródło"),
            capturedAtLabel: env.preferences.t("剪藏时间", en: "Captured at", ja: "取り込み日時", pl: "Przechwycono"),
            unavailableBody: env.preferences.t(
                "正文暂时无法抓取，来源链接已保留，可稍后重试。",
                en: "Could not extract the page text. The source link is kept so you can retry later.",
                ja: "本文を取り込めませんでした。出典リンクは残してあるので、あとからやり直せます。",
                pl: "Nie udało się wyodrębnić tekstu strony. Link źródłowy został zachowany, więc możesz spróbować ponownie później."
            ),
            fallbackTitle: env.preferences.t("网页剪藏", en: "Web clip", ja: "ウェブクリップ", pl: "Wycinek strony"),
            imageAlt: env.preferences.t("图片", en: "Image", ja: "画像", pl: "Obraz"),
            usesFullwidthColon: env.preferences.uiLanguage.usesFullwidthColon
        )
    }

    private func localizedCaptureFailure(_ message: String) -> String {
        switch message {
        case "微信文章加载超时。":
            return env.preferences.t(
                "微信文章加载超时。",
                en: "The WeChat article took too long to load.",
                ja: "WeChat 記事の読み込みがタイムアウトしました。",
                pl: "Wczytywanie artykułu WeChat trwało zbyt długo."
            )
        case "页面加载完成，但没有找到可剪藏的正文。":
            return env.preferences.t(
                "页面加载完成，但没有找到可剪藏的正文。",
                en: "The page finished loading, but there was no article text to clip.",
                ja: "ページの読み込みは終わりましたが、取り込める本文がありません。",
                pl: "Strona została wczytana, ale nie zawiera tekstu artykułu do przechwycenia."
            )
        case "没有找到可剪藏的正文。":
            return env.preferences.t(
                "没有找到可剪藏的正文。",
                en: "No article text was found to clip.",
                ja: "取り込める本文が見つかりません。",
                pl: "Nie znaleziono tekstu artykułu do przechwycenia."
            )
        default:
            return message
        }
    }

    func failRenderedClip(_ message: String, sourceURL: URL) {
        incomingClipURL = nil
        Task {
            let draft = await WebClipper.build(sourceURL, labels: webClipLabels)
            isImportingShare = false
            shareImportAlert = ShareImportAlert(
                title: env.preferences.t("正文剪藏失败", en: "Article extraction failed", ja: "本文を取り込めませんでした", pl: "Nie udało się wyodrębnić artykułu"),
                message: localizedCaptureFailure(message) + " " + env.preferences.t(
                    "已保留文章链接，你可以稍后重新分享重试。",
                    en: "The article link was kept. Share it again later to retry.",
                    ja: "記事リンクは残してあります。あとから再共有してやり直せます。",
                    pl: "Link do artykułu został zachowany. Udostępnij go ponownie później, aby spróbować jeszcze raz."
                ),
                draft: draft
            )
        }
    }

    func finishClip(_ draft: WebClipDraft) {
        incomingClipURL = nil
        isImportingShare = false
        openCreateNote(seed: draft.createSeed)
    }
}
