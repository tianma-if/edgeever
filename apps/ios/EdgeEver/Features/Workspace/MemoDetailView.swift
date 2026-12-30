import SwiftUI
import Pow
import UIKit

/// Android WorkspaceMemoDetail shell parity (detailHeader*, detailMeta*, detailEditFab).
struct MemoDetailView: View {
    @Environment(AppEnvironment.self) var env
    @Environment(\.dismiss) var dismiss
    @Environment(\.colorScheme) private var colorScheme
    let memoId: String
    var initialShareImage = false
    /// Present editor from the parent `WorkspaceView` (more reliable than cover on a pushed page).
    var onEdit: (String, MemoEditInitialFocus) -> Void = { _, _ in }

    @State var memo: MemoDetail?
    @State private var showRevisions = false
    @State var memoSharePayload: MemoSharePayload?
    @State var imageExportSharePayload: MemoImageExportSharePayload?
    @State var imageExportPreviewPayload: MemoImageExportPreviewPayload?
    @State var imageExportDocumentPayload: MemoImageExportDocumentPayload?
    @State var imageExportMessage: MemoImageExportMessage?
    @State var imageExporting = false
    @State var imageFontStatus = "ready"
    @State var imageFontRecoveryId: String?
    @State var imageFontsRecovered = false
    @State var retryImageFonts: (() -> Void)?
    @State var imageExportRequestId: String?
    @State var imageExportBuffer = MemoImageExportBuffer()
    @State var imageShareOptionsOpen = false
    @State var imageExportIntent: MemoImageExportIntent = .share
    @State var error: String?
    @State var conflictItem: OutboxItem?
    @State var outboxStatus: OutboxStatus?
    @State private var isSavingStructuredTable = false
    @State private var remoteTableRecords: [StructuredTableRecord] = []
    @State private var remoteTableRevision: Int?
    @State private var remoteTableNextCursor: String?
    @State private var isLoadingMoreRemoteTable = false
    @State var lastOutboxError: String?
    @State private var pinPulse = false
    @State var searchOpen = false
    @State private var titleCollapsed = false
    @State var searchQuery = ""
    @State var searchMatchCount = 0
    @State var searchMatchIndex = 0
    @State private var showDeleteConfirm = false
    @State private var showMoreMenu = false
    @State private var showOutline = false
    @State private var outlineItems: [TipTapOutlineItem] = []
    @State private var activeOutlinePos: Int? = nil
    @State private var collapsedOutlinePositions: Set<Int> = []
    @State private var showNoteIdCopied = false
    @State private var showMarkdownCopied = false
    @State private var showAiAssistant = false
    @State private var showNotebookPicker = false
    @State private var showTagPicker = false
    @State private var resourceTarget: ResourceTarget?
    @State private var videoPreviewTarget: ResourceTarget?
    @State private var imagePreview: (source: String, alt: String)?
    /// TipTap EditorBundle is ~4MB; keep native text visible until first setContent finishes.
    @State var bodyReady = false
    @State var initialShareImageHandled = false

    var body: some View {
        VStack(spacing: 0) {
            detailHeader
            if syncStatus == .conflict, memo != nil {
                conflictBanner
            } else if syncStatus == .error || syncStatus == .pending, memo != nil {
                syncBanner
            }
            if let memo {
                detailBody(memo)
            } else if let error {
                ContentUnavailableView(
                    env.preferences.t("加载失败", en: "Failed to load", pl: "Nie udało się wczytać"),
                    systemImage: "exclamationmark.triangle",
                    description: Text(error)
                )
            } else {
                // Should almost never flash: load() runs onAppear before next frame when mirror is warm.
                ProgressView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .background(AppTheme.card)
        // UIKit FAB in overlay — SwiftUI Button over WKWebView often receives zero taps.
        .overlay(alignment: .bottomTrailing) {
            if let memo, !memo.isDeleted, !blocksRichTextEdit(memo) {
                EditFabButton(
                    accessibilityLabel: env.preferences.t("编辑笔记", en: "Edit note", pl: "Edytuj notatkę")
                ) {
                    onEdit(memo.id, .body)
                }
                .frame(width: 56, height: 56)
                .padding(.trailing, 12)
                .padding(.bottom, 12)
            }
        }
        .background(AppTheme.card.ignoresSafeArea())
        .toolbar(.hidden, for: .navigationBar)
        .enableInteractivePopGesture()
        .accessibilityIdentifier(DetailMemoChrome.root)
        .sheet(isPresented: $showRevisions) {
            if let memo {
                RevisionsView(
                    memoId: memo.id,
                    memoTitle: memo.title,
                    isDeleted: memo.isDeleted
                ) {
                    showRevisions = false
                    load()
                }
            }
        }
        .sheet(item: $conflictItem) { item in
            ConflictResolutionView(item: item) {
                conflictItem = nil
                load()
                refreshSyncStatus()
            }
        }
        .sheet(item: $resourceTarget) { target in
            ResourceActionSheet(
                target: target,
                canMutate: memo.map { !$0.isDeleted && !$0.id.hasPrefix("local:") } ?? false,
                onPlayVideo: { videoTarget in videoPreviewTarget = videoTarget },
                onContentChanged: { load() }
            )
            .presentationDetents([.height(420), .medium])
            .presentationDragIndicator(.hidden)
        }
        .sheet(item: $memoSharePayload) { payload in
            ActivityShareView(items: [payload.message, payload.url]) { _, _, error in
                if let error { self.error = error.localizedDescription }
                memoSharePayload = nil
            }
        }
        .sheet(item: $imageExportSharePayload) { payload in
            ActivityShareView(items: [payload.url]) { _, _, shareError in
                if let shareError {
                    imageExportMessage = MemoImageExportMessage(
                        title: env.preferences.t("导出失败", en: "Export failed", pl: "Eksport nie powiódł się"),
                        message: shareError.localizedDescription
                    )
                }
                imageExportSharePayload = nil
            }
        }
        .sheet(item: $imageExportDocumentPayload) { payload in
            MemoImageDocumentExportView(fileURL: payload.url) { result in
                if case let .failure(exportError) = result {
                    imageExportMessage = MemoImageExportMessage(
                        title: env.preferences.t("保存失败", en: "Save failed", pl: "Nie udało się zapisać"),
                        message: exportError.localizedDescription
                    )
                }
                imageExportDocumentPayload = nil
            }
        }
        .sheet(item: $imageExportPreviewPayload, onDismiss: {
            imageFontRecoveryId = nil
            retryImageFonts = nil
            if let requestId = imageExportRequestId { imageExportBuffer.cancel(requestId: requestId) }
            imageExportRequestId = nil
            imageExporting = false
        }) { payload in
            let currentPayload = imageExportPreviewPayload ?? payload
            MemoImageExportPreviewView(
                payload: currentPayload,
                isLoadingFonts: imageExporting,
                onRetryFonts: { retryImageFonts?() },
                preferences: env.preferences,
                onCopy: {
                    guard let image = UIImage(contentsOfFile: currentPayload.url.path) else {
                        imageExportMessage = MemoImageExportMessage(
                            title: env.preferences.t("复制失败", en: "Copy failed", pl: "Nie udało się skopiować"),
                            message: env.preferences.t("无法读取生成的图片。", en: "The generated image could not be read.", pl: "Nie udało się odczytać wygenerowanego obrazu.")
                        )
                        return
                    }
                    UIPasteboard.general.image = image
                    imageExportMessage = MemoImageExportMessage(
                        title: env.preferences.t("复制成功", en: "Copied", pl: "Skopiowano"),
                        message: env.preferences.t("图片已复制到剪贴板。", en: "The image is on your clipboard.", pl: "Obraz jest w schowku.")
                    )
                },
                onSave: {
                    let fileURL = currentPayload.url
                    imageFontRecoveryId = nil
                    imageExportPreviewPayload = nil
                    Task { @MainActor in
                        do {
                            try await PhotoLibrarySaver.saveMedia(at: fileURL, kind: .photo)
                            imageExportMessage = MemoImageExportMessage(
                                title: env.preferences.t("已保存到相册", en: "Saved to Photos", ja: "写真に保存しました", pl: "Zapisano w Zdjęciach"),
                                message: env.preferences.t(
                                    "图片已保存到系统相册。",
                                    en: "The image has been saved to your Photos library.",
                                    ja: "画像を写真ライブラリに保存しました。",
                                    pl: "Obraz został zapisany w bibliotece Zdjęcia."
                                )
                            )
                        } catch PhotoLibrarySaveError.permissionDenied {
                            imageExportMessage = MemoImageExportMessage(
                                title: env.preferences.t("无法保存到相册", en: "Photos access denied", ja: "写真へのアクセスが必要です", pl: "Brak dostępu do Zdjęć"),
                                message: env.preferences.t(
                                    "请在「设置 > 隐私与安全性 > 照片」中允许 EdgeEver 添加照片。",
                                    en: "Allow EdgeEver to add photos in Settings > Privacy & Security > Photos.",
                                    ja: "「設定 > プライバシーとセキュリティ > 写真」で EdgeEver に写真の追加を許可してください。",
                                    pl: "Zezwól EdgeEver na dodawanie zdjęć w Ustawienia > Prywatność i ochrona > Zdjęcia."
                                )
                            )
                        } catch {
                            imageExportMessage = MemoImageExportMessage(
                                title: env.preferences.t("保存失败", en: "Save failed", pl: "Nie udało się zapisać"),
                                message: error.localizedDescription
                            )
                        }
                    }
                },
                onShare: {
                    imageFontRecoveryId = nil
                    imageExportPreviewPayload = nil
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
                        imageExportSharePayload = MemoImageExportSharePayload(url: currentPayload.url)
                    }
                }
            )
        }
        .sheet(isPresented: $imageShareOptionsOpen) {
            MemoImageShareOptionsSheet(
                preferences: env.preferences,
                canGenerate: !imageExporting && bodyReady && memo != nil,
                onCancel: { imageShareOptionsOpen = false },
                onGenerate: {
                    guard let memo else { return }
                    imageShareOptionsOpen = false
                    exportMemoImage(
                        memo,
                        format: env.preferences.noteImageShare.format,
                        theme: env.preferences.noteImageShare.theme,
                        fontStyle: env.preferences.noteImageShare.fontStyle,
                        fontSize: env.preferences.noteImageShare.fontSize,
                        cardWidth: env.preferences.noteImageShare.cardWidth,
                        showTitle: env.preferences.noteImageShare.showTitle,
                        showNotebook: env.preferences.noteImageShare.showNotebook,
                        showTags: env.preferences.noteImageShare.showTags,
                        showUpdatedAt: env.preferences.noteImageShare.showUpdatedAt,
                        showBranding: env.preferences.noteImageShare.showBranding,
                        intent: .preview
                    )
                }
            )
        }
        .overlay(alignment: .bottom) {
            if imageExporting && imageExportPreviewPayload == nil {
                ProgressView(imageFontStatus == "loading"
                    ? env.preferences.t("字体加载中…", en: "Loading font…", ja: "フォントを読み込み中…", pl: "Ładowanie czcionki…")
                    : env.preferences.t("正在生成图片…", en: "Generating image…", ja: "画像を生成中…", pl: "Generowanie obrazu…"))
                    .padding().background(.regularMaterial, in: RoundedRectangle(cornerRadius: 12)).padding()
            }
        }
        .alert(item: $imageExportMessage) { message in
            Alert(
                title: Text(message.title),
                message: Text(message.message),
                dismissButton: .default(Text(env.preferences.t("确定", en: "OK", pl: "OK")))
            )
        }
        .sheet(isPresented: $showAiAssistant) {
            if let memo {
                AiAssistantSheet(memo: memo) { draft, mode in
                    try await applyAiDraft(draft, mode: mode, to: memo)
                }
            }
        }
        .sheet(isPresented: $showNotebookPicker) {
            EditNotebookPickerSheet(
                notebooks: availableNotebooks,
                selectedId: memo?.notebookId ?? ""
            ) { notebookId in
                showNotebookPicker = false
                guard let memo else { return }
                Task { await moveMemoToNotebook(memo, notebookId: notebookId) }
            }
            .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: $showTagPicker) {
            MemoTagPickerSheet(
                selectedTags: memo?.tags ?? []
            ) { tags in
                guard let memo else { return }
                Task { await updateMemoTags(memo, tags: tags) }
            }
            .presentationDetents([.medium, .large])
        }
        .fullScreenCover(isPresented: Binding(
            get: { imagePreview != nil },
            set: { if !$0 { imagePreview = nil } }
        )) {
            if let imagePreview {
                ResourceImagePreviewHost(
                    source: imagePreview.source,
                    alt: imagePreview.alt,
                    baseURL: env.session.session.flatMap { URL(string: $0.baseUrl) },
                    token: env.session.session?.token,
                    onClose: {
                        self.imagePreview = nil
                    },
                    canMutate: memo.map { !$0.isDeleted && !$0.id.hasPrefix("local:") } ?? false,
                    onContentChanged: {
                        load()
                        // Rename/delete may invalidate the blob; close preview after mutation.
                        self.imagePreview = nil
                    }
                )
            }
        }
        .fullScreenCover(item: $videoPreviewTarget) { target in
            ResourceVideoPlayerHost(
                target: target,
                baseURL: env.session.session.flatMap { URL(string: $0.baseUrl) },
                token: env.session.session?.token,
                onClose: { videoPreviewTarget = nil },
                canMutate: memo.map { !$0.isDeleted && !$0.id.hasPrefix("local:") } ?? false,
                onContentChanged: { load(); videoPreviewTarget = nil }
            )
        }
        .confirmationDialog(
            env.preferences.t("笔记操作", en: "Note actions", pl: "Działania na notatce"),
            isPresented: $showMoreMenu,
            titleVisibility: .visible
        ) {
            if let memo {
                if !blocksRichTextEdit(memo) {
                    Button(env.preferences.t("编辑", en: "Edit", pl: "Edytuj")) { onEdit(memo.id, .body) }
                }
                if !memo.isDeleted && !isTemporaryMemoId(memo.id) && !blocksRichTextEdit(memo) {
                    Button(env.preferences.t("AI 笔记助手", en: "AI note assistant", pl: "Asystent AI notatek")) {
                        showAiAssistant = true
                    }
                }
                Button(
                    memo.isPinned
                        ? env.preferences.t("取消置顶", en: "Unpin", pl: "Odepnij")
                        : env.preferences.t("置顶", en: "Pin", pl: "Przypnij")
                ) {
                    Task {
                        await togglePin(memo)
                        pinPulse.toggle()
                    }
                }
                Button(env.preferences.t("分享链接", en: "Share link", pl: "Udostępnij link")) {
                    Task { await shareMemo(memo) }
                }
                Button(
                    imageExporting
                        ? env.preferences.t("正在导出图片…", en: "Exporting image…", pl: "Eksportowanie obrazu…")
                        : env.preferences.t("分享为图片", en: "Share as image", pl: "Udostępnij jako obraz")
                ) {
                    imageShareOptionsOpen = true
                }
                .disabled(imageExporting || !bodyReady)
                Button(env.preferences.t("高级导出 PNG", en: "Advanced export PNG", pl: "Zaawansowany eksport PNG")) {
                    exportMemoImage(memo, format: "png")
                }
                .disabled(imageExporting || !bodyReady)
                Button(env.preferences.t("导出 JPEG", en: "Export JPEG", pl: "Eksportuj JPEG")) {
                    exportMemoImage(memo, format: "jpeg")
                }
                .disabled(imageExporting || !bodyReady)
                Button(env.preferences.t("复制 Markdown", en: "Copy Markdown", pl: "Kopiuj Markdown")) {
                    UIPasteboard.general.string = memo.contentMarkdown
                    showMarkdownCopied = true
                }
                Button(
                    isTemporaryMemoId(memo.id)
                        ? env.preferences.t("同步后可复制笔记 ID", en: "Copy note ID after sync", pl: "Identyfikator notatki można skopiować po synchronizacji")
                        : env.preferences.t("复制笔记 ID", en: "Copy note ID", pl: "Kopiuj identyfikator notatki")
                ) {
                    UIPasteboard.general.string = memo.id
                    showNoteIdCopied = true
                }
                .disabled(isTemporaryMemoId(memo.id))
                Button(env.preferences.t("修订历史", en: "Revisions", pl: "Wersje")) { showRevisions = true }
                Button(env.preferences.t("删除", en: "Delete", pl: "Usuń"), role: .destructive) {
                    showDeleteConfirm = true
                }
            }
        }
        .alert(env.preferences.t("删除笔记", en: "Delete note", pl: "Usuń notatkę"), isPresented: $showDeleteConfirm) {
            Button(env.preferences.t("删除", en: "Delete", pl: "Usuń"), role: .destructive) {
                if let memo { Task { await deleteMemo(memo) } }
            }
            Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj"), role: .cancel) {}
        } message: {
            Text(env.preferences.t("笔记将移入回收站。", en: "The note will move to trash.", pl: "Notatka zostanie przeniesiona do kosza."))
        }
        .alert(
            env.preferences.t("已复制 Markdown", en: "Markdown copied", pl: "Skopiowano Markdown"),
            isPresented: $showMarkdownCopied
        ) {
            Button(env.preferences.t("好", en: "OK", pl: "OK"), role: .cancel) {}
        }
        .alert(
            env.preferences.t("笔记 ID 已复制", en: "Note ID copied", pl: "Skopiowano identyfikator notatki"),
            isPresented: $showNoteIdCopied
        ) {
            Button(env.preferences.t("好", en: "OK", pl: "OK"), role: .cancel) {}
        } message: {
            Text(memo?.id ?? memoId)
        }
        // Local SQLite mirror is sync and cheap — load before the first blank ProgressView frame.
        .onAppear {
            if memo == nil {
                load()
            }
            refreshSyncStatus()
            TipTapWarmPool.warmIfNeeded()
            SharedTipTapRuntime.viewer.resetReaderScroll()
            openInitialShareImageIfReady()
        }
        .onDisappear {
            if let requestId = imageExportRequestId {
                imageExportBuffer.cancel(requestId: requestId)
            }
            imageExportRequestId = nil
            imageFontRecoveryId = nil
            retryImageFonts = nil
            imageExporting = false
        }
        .onChange(of: bodyReady) { _, _ in
            openInitialShareImageIfReady()
        }
        .task(id: memoId) {
            // Re-load if mirror was empty on first paint (rare race during bootstrap).
            if memo == nil {
                load()
            }
            refreshSyncStatus()
        }
        .onChange(of: env.isSyncing) { _, _ in
            refreshSyncStatus()
        }
        .sheet(isPresented: $showOutline) {
            MemoOutlineSheet(
                items: outlineItems,
                activePos: activeOutlinePos,
                collapsedPositions: $collapsedOutlinePositions,
                onSelectHeading: { pos in
                    activeOutlinePos = pos
                    SharedTipTapRuntime.viewer.scrollToHeading(pos: pos)
                }
            )
            .environment(env)
        }
        .onChange(of: memoId) { _, _ in
            bodyReady = false
            titleCollapsed = false
            showOutline = false
            outlineItems = []
            activeOutlinePos = nil
            collapsedOutlinePositions = []
            SharedTipTapRuntime.viewer.resetReaderScroll()
            searchQuery = ""
            searchMatchCount = 0
            searchMatchIndex = 0
            showNotebookPicker = false
            showTagPicker = false
            load()
            refreshSyncStatus()
        }
        .preferredColorScheme(env.preferences.colorScheme)
    }

    // MARK: - Header

    private var detailHeader: some View {
        HStack(spacing: 0) {
            Button {
                dismiss()
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(AppTheme.slate)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(env.preferences.t("返回列表", en: "Back to list", pl: "Wróć do listy"))
            .accessibilityIdentifier(DetailMemoChrome.back)

            if titleCollapsed && !searchOpen, let memo {
                collapsedHeaderTitle(memo)
                    .padding(.leading, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
            } else {
                Spacer(minLength: 4)
            }

            HStack(spacing: 0) {
                if !(titleCollapsed && syncStatus == .synced) {
                    Button {
                        handleSyncStatusPress()
                    } label: {
                        Text(syncLabel)
                            .font(.system(size: 11, weight: syncStatus == .conflict || syncStatus == .error ? .bold : .medium))
                            .foregroundStyle(syncStatus.foreground)
                            .padding(.horizontal, 8)
                            .padding(.vertical, 4)
                            .background(syncStatus.background)
                            .clipShape(Capsule())
                            .lineLimit(1)
                            .frame(maxWidth: 88)
                    }
                    .buttonStyle(.plain)
                    .disabled(!syncStatus.isInteractive || memo == nil)
                    .accessibilityLabel(syncLabel)
                    .accessibilityIdentifier(DetailMemoChrome.syncStatus)
                }

                if let memo, !memo.isDeleted {
                    headerIconButton(
                        systemImage: "square.and.arrow.up",
                        label: env.preferences.t("分享笔记", en: "Share note", pl: "Udostępnij notatkę"),
                        id: DetailMemoChrome.share
                    ) {
                        Task { await shareMemo(memo) }
                    }
                    headerIconButton(
                        systemImage: "clock.arrow.circlepath",
                        label: env.preferences.t("版本历史", en: "Version history", pl: "Historia wersji"),
                        id: DetailMemoChrome.history
                    ) {
                        showRevisions = true
                    }
                    if !outlineItems.isEmpty {
                        headerIconButton(
                            systemImage: "list.bullet.indent",
                            label: env.preferences.t("文档大纲", en: "Outline", ja: "アウトライン", pl: "Spis treści"),
                            id: DetailMemoChrome.outline
                        ) {
                            showOutline = true
                        }
                    }
                    headerIconButton(
                        systemImage: "magnifyingglass",
                        label: env.preferences.t("搜索当前笔记", en: "Search in note", pl: "Szukaj w notatce"),
                        id: DetailMemoChrome.search
                    ) {
                        withAnimation(Motion.chip) {
                            if searchOpen {
                                closeSearch()
                            } else {
                                searchOpen = true
                            }
                        }
                    }
                    headerIconButton(
                        systemImage: "ellipsis",
                        label: env.preferences.t("笔记操作", en: "Note actions", pl: "Działania na notatce"),
                        id: DetailMemoChrome.more
                    ) {
                        showMoreMenu = true
                    }
                }
            }
            .accessibilityIdentifier(DetailMemoChrome.header)
        }
        .padding(.horizontal, 6)
        .frame(minHeight: 48)
        .background(AppTheme.card)
        .overlay(alignment: .bottom) {
            Rectangle().fill(AppTheme.cardBorder).frame(height: 1)
        }
        .accessibilityIdentifier(DetailMemoChrome.header)
    }

    private func headerIconButton(
        systemImage: String,
        label: String,
        id: String,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 16, weight: .semibold))
                .foregroundStyle(AppTheme.slate)
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(label)
        .accessibilityIdentifier(id)
    }

    @ViewBuilder
    private func collapsedHeaderTitle(_ memo: MemoDetail) -> some View {
        if memo.isDeleted || blocksRichTextEdit(memo) {
            Text(localizedTitle(for: memo))
                .font(.system(size: 14, weight: .semibold))
                .foregroundStyle(AppTheme.title)
                .lineLimit(1)
        } else {
            Button {
                onEdit(memo.id, .title)
            } label: {
                Text(localizedTitle(for: memo))
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(AppTheme.title)
                    .lineLimit(1)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(env.preferences.t("编辑笔记标题", en: "Edit note title", pl: "Edytuj tytuł notatki"))
            .accessibilityHint(env.preferences.t("进入编辑并聚焦标题", en: "Opens editing with the title focused", pl: "Otwiera edycję z kursorem w tytule"))
            .accessibilityIdentifier(DetailMemoChrome.title)
        }
    }

    // MARK: - Body

    private func detailBody(_ memo: MemoDetail) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            VStack(alignment: .leading, spacing: 0) {
                if !titleCollapsed || searchOpen {
                    detailTitleRow(memo)
                        .padding(.top, 8)
                        .edgeEverSuccessShine(trigger: pinPulse)

                    HStack(spacing: 8) {
                        notebookAffiliationControl(memo)

                        tagsAffiliationControl(memo)
                    }
                    .frame(minHeight: 32)
                    .padding(.top, 6)
                    .accessibilityIdentifier(DetailMemoChrome.metaRow)

                    Text(
                        "\(env.preferences.t("创建于", en: "Created", pl: "Utworzono")) \(MemoDetailDate.format(memo.createdAt, locale: env.preferences.resolvedLocale))"
                        + " · "
                        + "\(env.preferences.t("更新于", en: "Updated", pl: "Zaktualizowano")) \(MemoDetailDate.format(memo.updatedAt, locale: env.preferences.resolvedLocale))"
                    )
                    .font(.system(size: 12))
                    .foregroundStyle(AppTheme.muted)
                    .padding(.top, 4)
                    .textSelection(.enabled)
                }

                if searchOpen {
                    HStack(spacing: 8) {
                        Image(systemName: "magnifyingglass")
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(AppTheme.secondary)
                        TextField(
                            env.preferences.t("在当前笔记内搜索", en: "Search in this note", pl: "Szukaj w tej notatce"),
                            text: $searchQuery
                        )
                        .font(.system(size: 14))
                        .textFieldStyle(.plain)
                        .onChange(of: searchQuery) { _, query in
                            searchMatchIndex = 0
                            SharedTipTapRuntime.viewer.search(query, index: 0)
                        }
                        Text(searchMatchCount == 0 ? "0/0" : "\(searchMatchIndex + 1)/\(searchMatchCount)")
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(AppTheme.secondary)
                            .monospacedDigit()
                        Button {
                            guard searchMatchCount > 0 else { return }
                            let next = (searchMatchIndex - 1 + searchMatchCount) % searchMatchCount
                            SharedTipTapRuntime.viewer.search(searchQuery, index: next)
                        } label: {
                            Image(systemName: "chevron.up")
                                .font(.system(size: 12, weight: .bold))
                                .frame(minWidth: 44, minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(searchMatchCount == 0)
                        .accessibilityLabel(env.preferences.t("上一个匹配项", en: "Previous match", pl: "Poprzednie dopasowanie"))
                        Button {
                            guard searchMatchCount > 0 else { return }
                            let next = (searchMatchIndex + 1) % searchMatchCount
                            SharedTipTapRuntime.viewer.search(searchQuery, index: next)
                        } label: {
                            Image(systemName: "chevron.down")
                                .font(.system(size: 12, weight: .bold))
                                .frame(minWidth: 44, minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .disabled(searchMatchCount == 0)
                        .accessibilityLabel(env.preferences.t("下一个匹配项", en: "Next match", pl: "Następne dopasowanie"))
                        Button {
                            closeSearch()
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 12, weight: .bold))
                                .foregroundStyle(AppTheme.title)
                                .frame(minWidth: 44, minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel(env.preferences.t("关闭搜索", en: "Close search", pl: "Zamknij wyszukiwanie"))
                    }
                    .padding(.leading, 10)
                    .padding(.trailing, 2)
                    .frame(minHeight: 44)
                    .background(AppTheme.background)
                    .clipShape(RoundedRectangle(cornerRadius: 8))
                    .overlay(
                        RoundedRectangle(cornerRadius: 8)
                            .stroke(AppTheme.border, lineWidth: 1)
                    )
                    .padding(.top, 14)
                }

                Rectangle()
                    .fill(AppTheme.border)
                    .frame(height: 1)
                    .padding(.top, titleCollapsed && !searchOpen ? 0 : 16)
                    .padding(.bottom, 8)
            }
            .padding(.horizontal, 16)

            Group {
                if isStructuredTable(memo), let tableDoc = StructuredTableDocument.parse(memo.contentMarkdown) {
                    let isPagedLargeTable = memo.tableTruncated == true || (memo.tableRecordCount ?? 0) > 2000
                    let activeTableDoc: StructuredTableDocument = {
                        guard isPagedLargeTable else { return tableDoc }
                        var next = tableDoc
                        if !remoteTableRecords.isEmpty {
                            next.records = remoteTableRecords
                        }
                        return next
                    }()
                    let totalRemote = memo.tableRecordCount ?? activeTableDoc.records.count
                    let hasMoreRemote = isPagedLargeTable && (remoteTableNextCursor != nil || (remoteTableRecords.isEmpty && totalRemote > 0))
                    StructuredTableView(
                        document: activeTableDoc,
                        readOnly: memo.isDeleted,
                        isSaving: isSavingStructuredTable,
                        totalServerRecordCount: memo.tableRecordCount,
                        hasMoreRemoteRecords: hasMoreRemote,
                        isLoadingMoreRemote: isLoadingMoreRemoteTable,
                        onLoadMoreRemote: !isPagedLargeTable ? nil : {
                            guard !isLoadingMoreRemoteTable else { return }
                            isLoadingMoreRemoteTable = true
                            defer { isLoadingMoreRemoteTable = false }
                            do {
                                let page = try await env.session.client.queryTableRecords(
                                    memoId: memo.id,
                                    revision: remoteTableRevision,
                                    cursor: remoteTableNextCursor
                                )
                                let incoming = page.records.map { StructuredTableRecord(id: $0.id, cells: $0.cells) }
                                if remoteTableNextCursor == nil {
                                    remoteTableRecords = incoming
                                } else {
                                    var seen = Set(remoteTableRecords.map(\.id))
                                    for rec in incoming where seen.insert(rec.id).inserted {
                                        remoteTableRecords.append(rec)
                                    }
                                }
                                remoteTableRevision = page.revision
                                remoteTableNextCursor = page.next
                            } catch {
                                self.error = error.localizedDescription
                            }
                        },
                        onCommitLocal: { nextDoc in
                            isSavingStructuredTable = true
                            defer { isSavingStructuredTable = false }
                            do {
                                self.memo = try await StructuredTablePersistence.saveLocally(env: env, memo: memo, document: nextDoc)
                                refreshSyncStatus()
                            } catch { self.error = error.localizedDescription; load() }
                        },
                        onCommitServerOps: { ops in
                            isSavingStructuredTable = true
                            defer { isSavingStructuredTable = false }
                            do {
                                let updated = try await StructuredTablePersistence.saveViaServer(
                                    env: env,
                                    memo: memo,
                                    operations: ops,
                                    compactTable: isPagedLargeTable
                                )
                                self.memo = updated
                                if updated.tableTruncated == true || (updated.tableRecordCount ?? 0) > 2000 {
                                    remoteTableRevision = updated.sharedTableRevision
                                    remoteTableNextCursor = nil
                                    remoteTableRecords = []
                                    let page = try await env.session.client.queryTableRecords(
                                        memoId: updated.id,
                                        revision: updated.sharedTableRevision,
                                        cursor: nil
                                    )
                                    remoteTableRecords = page.records.map { StructuredTableRecord(id: $0.id, cells: $0.cells) }
                                    remoteTableRevision = page.revision
                                    remoteTableNextCursor = page.next
                                }
                                refreshSyncStatus()
                            } catch { self.error = error.localizedDescription }
                        }
                    )
                } else {
                    // Always show TipTap at full opacity. A plain contentText overlay looked like a
                    // "broken layout" (one wall of text) when bodyReady failed to flip.
                    ZStack {
                        TipTapWebView(
                            mode: .viewer,
                            documentJSON: (try? memo.contentJson.jsonString())
                                ?? "{\"type\":\"doc\",\"content\":[{\"type\":\"paragraph\"}]}",
                            markdown: memo.contentMarkdown,
                            baseURL: env.session.session.flatMap { URL(string: $0.baseUrl) },
                            token: env.session.session?.token,
                            locale: env.preferences.apiLocale,
                            theme: colorScheme == .dark ? "dark" : "light",
                            placeholder: env.preferences.t("开始输入…", en: "Start writing…", pl: "Zacznij pisać…"),
                            tapToEdit: env.preferences.tapBodyToEdit && !memo.isDeleted && !blocksRichTextEdit(memo),
                            onChange: nil,
                            onResourcePress: { target in
                                resourceTarget = target
                            },
                            onVideoPreview: { target in
                                videoPreviewTarget = target
                            },
                            onImagePreview: { source, alt in
                                imagePreview = (source, alt)
                            },
                            onDoubleTap: memo.isDeleted || blocksRichTextEdit(memo) ? nil : { target in
                                onEdit(memo.id, target.map { .bodyAt($0) } ?? .body)
                            },
                            onTapToEdit: memo.isDeleted || blocksRichTextEdit(memo) || !env.preferences.tapBodyToEdit ? nil : { target in
                                onEdit(memo.id, target.map { .bodyAt($0) } ?? .body)
                            },
                            onPickImage: nil,
                            onSearchResult: { count, index in
                                searchMatchCount = count
                                searchMatchIndex = index
                            },
                            onOutlineChange: { items, activePos in
                                outlineItems = items
                                activeOutlinePos = activePos
                                let valid = Set(items.map(\.pos))
                                let filtered = collapsedOutlinePositions.intersection(valid)
                                if filtered.count != collapsedOutlinePositions.count {
                                    collapsedOutlinePositions = filtered
                                }
                            },
                            onReaderScroll: { collapsed in
                                titleCollapsed = collapsed
                            },
                            onImageExportEvent: { event in
                                handleImageExportEvent(event)
                            },
                            onBodyReady: {
                                bodyReady = true
                            }
                        )

                        if !bodyReady {
                            ProgressView()
                                .tint(AppTheme.title)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .background(AppTheme.card.opacity(0.92))
                                .allowsHitTesting(false)
                        }
                    }
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .accessibilityIdentifier(DetailMemoChrome.body)
            .task(id: memo.id) {
                // Safety net: never leave the spinner forever if a ready callback is missed.
                try? await Task.sleep(nanoseconds: 1_200_000_000)
                if !bodyReady {
                    bodyReady = true
                }
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    private func notebookAffiliationLabel(_ memo: MemoDetail) -> some View {
        HStack(spacing: 4) {
            Text(notebookName(for: memo))
                .font(.system(size: 12))
                .foregroundStyle(AppTheme.secondary)
                .lineLimit(1)
            Image(systemName: "chevron.down")
                .font(.system(size: 11, weight: .semibold))
                .foregroundStyle(AppTheme.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .layoutPriority(0)
    }

    @ViewBuilder
    private func notebookAffiliationControl(_ memo: MemoDetail) -> some View {
        if memo.isDeleted {
            notebookAffiliationLabel(memo)
                .accessibilityIdentifier(DetailMemoChrome.notebook)
        } else {
            Button {
                showNotebookPicker = true
            } label: {
                notebookAffiliationLabel(memo)
            }
            .buttonStyle(.plain)
            .accessibilityLabel(env.preferences.t("所在笔记本", en: "Notebook", pl: "Notatnik"))
            .accessibilityHint(env.preferences.t("更改笔记所属笔记本", en: "Change the notebook for this note", pl: "Zmień notatnik tej notatki"))
            .accessibilityIdentifier(DetailMemoChrome.notebook)
        }
    }

    @ViewBuilder
    private func tagsAffiliationControl(_ memo: MemoDetail) -> some View {
        if memo.isDeleted {
            if !memo.tags.isEmpty {
                HStack(spacing: 6) {
                    Image(systemName: "tag")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(AppTheme.secondary)
                    Text(memo.tags.map { "#\($0)" }.joined(separator: ", "))
                        .font(.system(size: 12))
                        .foregroundStyle(AppTheme.secondary)
                        .lineLimit(1)
                        .textSelection(.enabled)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityIdentifier(DetailMemoChrome.tags)
            }
        } else {
            Button {
                showTagPicker = true
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "tag")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(AppTheme.secondary)
                    Text(
                        memo.tags.isEmpty
                            ? env.preferences.t("添加标签", en: "Add tags", pl: "Dodaj tagi")
                            : memo.tags.map { "#\($0)" }.joined(separator: ", ")
                    )
                    .font(.system(size: 12))
                    .foregroundStyle(memo.tags.isEmpty ? AppTheme.muted : AppTheme.secondary)
                    .lineLimit(1)
                }
                .frame(maxWidth: .infinity, minHeight: 32, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(env.preferences.t("笔记标签", en: "Tags", pl: "Tagi"))
            .accessibilityHint(env.preferences.t("编辑笔记标签", en: "Edit tags for this note", pl: "Edytuj tagi tej notatki"))
            .accessibilityIdentifier(DetailMemoChrome.tags)
        }
    }

    private func detailTitleRow(_ memo: MemoDetail) -> some View {
        HStack(spacing: 6) {
            if memo.isPinned {
                Text("★")
                    .font(.system(size: 16))
                    .foregroundStyle(AppTheme.secondary)
            }
            Button {
                onEdit(memo.id, .title)
            } label: {
                Text(localizedTitle(for: memo))
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(AppTheme.title)
                    .lineLimit(4)
                    .multilineTextAlignment(.leading)
            }
            .buttonStyle(.plain)
            .disabled(memo.isDeleted || blocksRichTextEdit(memo))
            .accessibilityLabel(isInfographic(memo)
                ? env.preferences.t("信息图标题", en: "Infographic title", pl: "Tytuł infografiki")
                : isStructuredTable(memo)
                ? env.preferences.t("表格标题", en: "Database title", pl: "Tytuł bazy danych")
                : isVisualDiagram(memo)
                ? env.preferences.t("图表标题", en: "Diagram title", pl: "Tytuł diagramu")
                : env.preferences.t("编辑笔记标题", en: "Edit note title", pl: "Edytuj tytuł notatki"))
            .accessibilityHint(memo.contentMarkdown.contains("<!-- edgeever-poster-v1:")
                ? env.preferences.t("海报请在 Web 或桌面端编辑", en: "Edit posters on Web or desktop", pl: "Plakaty edytuj w wersji webowej lub desktopowej")
                : isInfographic(memo)
                ? env.preferences.t("信息图请在 Web 或桌面端编辑", en: "Edit infographics on Web or desktop", pl: "Infografiki edytuj w wersji webowej lub desktopowej")
                : isStructuredTable(memo)
                ? env.preferences.t("多维表格请在 Web 或桌面端编辑", en: "Edit databases on Web or desktop", pl: "Bazy danych edytuj w wersji webowej lub desktopowej")
                : isVisualDiagram(memo)
                ? env.preferences.t("可视化图表请在 Web 或桌面端编辑", en: "Edit visual diagrams on Web or desktop", pl: "Diagramy wizualne edytuj w wersji webowej lub desktopowej")
                : env.preferences.t("进入编辑并聚焦标题", en: "Opens editing with the title focused", pl: "Otwiera edycję z kursorem w tytule"))
            .accessibilityIdentifier(DetailMemoChrome.title)
        }
    }
}
