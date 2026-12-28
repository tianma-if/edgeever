import SwiftUI

enum ImagePickerRoute: String, Identifiable {
    case camera
    case library

    var id: String { rawValue }
}

enum MemoEditMode: Equatable {
    /// `seed` pre-fills title/body/tags for an explicit template, clip, or share flow.
    /// A regular create always starts blank.
    case create(notebookId: String, seed: CreateMemoSeed? = nil)
    case edit(memoId: String)
}

enum MemoEditInitialFocus: Hashable {
    case body
    case bodyAt(TipTapBodyFocusTarget)
    case title

    var bodyFocusTarget: TipTapBodyFocusTarget? {
        if case let .bodyAt(target) = self { return target }
        return nil
    }
}

/// Android CreateMemoModal / rich-edit shell parity (createMemo* tokens).
struct MemoEditView: View {
    @Environment(AppEnvironment.self) var env
    @Environment(\.dismiss) var dismiss
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.scenePhase) private var scenePhase

    let mode: MemoEditMode
    var initialFocus: MemoEditInitialFocus = .body
    var initialSharedImages: [ShareHandoffStore.SharedImage] = []
    var finishForIncomingShare = false
    /// When set (edit-from-detail), close by popping to the list under the cover first —
    /// never `dismiss()` onto a still-pushed detail page.
    var onLeaveToList: (() -> Void)? = nil
    /// Create path: called after commit so the workspace can refresh its list.
    var onCreateFinished: ((String) -> Void)? = nil

    @State var viewModel = MemoEditViewModel()
    /// True after Back/Done commit starts — blocks late TipTap `change` from rewriting the
    /// `new` draft so the next create opens empty instead of the previous note body.
    /// False until `loadInitial` has filled title/body from mirror — prevents TipTap boot
    /// with empty defaults from overwriting a non-empty note via autosave / flush.
    /// Snapshot of body when edit opened (or last intentional load). Used to reject empty clobbers.
    @State private var showNotebookPicker = false
    @State private var showTagPicker = false
    @State private var showImageSourcePicker = false
    @State var pendingImageSourceAction: ImagePickerRoute?
    @State var imagePickerRoute: ImagePickerRoute?
    @State var isImportingImageBatch = false
    @State var showCameraAccessAlert = false
    @State var cameraAccessCanOpenSettings = false
    @State var cameraAccessMessage = ""
    @State var showUploadError = false
    @State private var showTemplatePicker = false
    @State private var showApplyTemplateConfirm = false
    @State private var pendingTemplateSeed: CreateMemoSeed?
    @State private var resourceTarget: ResourceTarget?
    @State private var videoPreviewTarget: ResourceTarget?
    @State private var aiSelection: AiEditorSelection?
    @State private var showEmptyAiSelectionAlert = false
    @State private var aiUndoToken: UUID?
    @State var didImportSharedImages = false
    @State private var initialShareImportFinished = false
    @State private var shareHandoffStarted = false
    @State var isSuggestingTags = false
    @State var smartTagsAdded = false
    @State var showSmartTagAlert = false
    @State var smartTagAlertTitle = ""
    @State var smartTagAlertMessage = ""
    @State var smartTagTask: Task<Void, Never>?
    @State private var didApplyInitialTitleFocus = false
    @FocusState private var titleFocused: Bool

    var title: String { get { viewModel.title } nonmutating set { viewModel.title = newValue } }
    var tagsText: String { get { viewModel.tagsText } nonmutating set { viewModel.tagsText = newValue } }
    var notebookId: String { get { viewModel.notebookId } nonmutating set { viewModel.notebookId = newValue } }
    var contentMarkdown: String { get { viewModel.contentMarkdown } nonmutating set { viewModel.contentMarkdown = newValue } }
    var contentJSON: String { get { viewModel.contentJSON } nonmutating set { viewModel.contentJSON = newValue } }
    var expectedRevision: Int? { get { viewModel.expectedRevision } nonmutating set { viewModel.expectedRevision = newValue } }
    var expectedContentHash: String? { get { viewModel.expectedContentHash } nonmutating set { viewModel.expectedContentHash = newValue } }
    var memoId: String? { get { viewModel.memoId } nonmutating set { viewModel.memoId = newValue } }
    var error: String? { get { viewModel.error } nonmutating set { viewModel.error = newValue } }
    var editGeneration: UInt64 { get { viewModel.editGeneration } nonmutating set { viewModel.editGeneration = newValue } }
    var isMaterializing: Bool { get { viewModel.isMaterializing } nonmutating set { viewModel.isMaterializing = newValue } }
    var isDirty: Bool { get { viewModel.isDirty } nonmutating set { viewModel.isDirty = newValue } }
    var isSaving: Bool { get { viewModel.isSaving } nonmutating set { viewModel.isSaving = newValue } }
    var isCreating: Bool { get { viewModel.isCreating } nonmutating set { viewModel.isCreating = newValue } }
    var isUploading: Bool { get { viewModel.isUploading || isImportingImageBatch } nonmutating set { viewModel.isUploading = newValue } }
    var editorReady: Bool { get { viewModel.editorReady } nonmutating set { viewModel.editorReady = newValue } }
    var suppressPersistence: Bool { get { viewModel.suppressPersistence } nonmutating set { viewModel.suppressPersistence = newValue } }
    var contentHydrated: Bool { get { viewModel.contentHydrated } nonmutating set { viewModel.contentHydrated = newValue } }
    var baselineMarkdown: String { get { viewModel.baselineMarkdown } nonmutating set { viewModel.baselineMarkdown = newValue } }

    var body: some View {
        ZStack {
            VStack(spacing: 0) {
                createHeader
                createMain
            }

            // Impossible-to-miss upload feedback (status chip alone was too easy to miss).
            if isUploading {
                Color.black.opacity(0.28)
                    .ignoresSafeArea()
                    .allowsHitTesting(true)
                VStack(spacing: 12) {
                    ProgressView()
                        .controlSize(.large)
                        .tint(.white)
                    Text(env.preferences.t("正在上传图片…", en: "Uploading image…", pl: "Przesyłanie obrazu…"))
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(.white)
                }
                .padding(24)
                .background(.ultraThinMaterial.opacity(0.9))
                .background(Color.black.opacity(0.55))
                .clipShape(RoundedRectangle(cornerRadius: 14, style: .continuous))
                .accessibilityIdentifier("createMemoUploadOverlay")
            }

            if aiUndoToken != nil {
                VStack {
                    Spacer()
                    HStack(spacing: 12) {
                        Text(env.preferences.t("AI 已更新选中内容。", en: "AI updated the selection.", pl: "AI zaktualizowało zaznaczenie."))
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(AppTheme.primaryActionText)
                        Spacer(minLength: 0)
                        Button(env.preferences.t("撤销", en: "Undo", pl: "Cofnij")) {
                            Task {
                                guard await SharedTipTapRuntime.editor.undoAiSelectionDraft() else {
                                    aiUndoToken = nil
                                    return
                                }
                                await pullEditorSnapshotIfPossible()
                                markDirtyAndScheduleSave()
                                aiUndoToken = nil
                            }
                        }
                        .font(.system(size: 13, weight: .bold))
                        .foregroundStyle(AppTheme.primaryActionText)
                        .underline()
                    }
                    .padding(.horizontal, 14)
                    .frame(minHeight: 48)
                    .background(AppTheme.charcoalAction)
                    .clipShape(RoundedRectangle(cornerRadius: 11, style: .continuous))
                    .shadow(color: .black.opacity(0.22), radius: 14, y: 6)
                    .padding(.horizontal, 14)
                    .padding(.bottom, 12)
                }
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .allowsHitTesting(true)
            }
        }
        .background(AppTheme.card.ignoresSafeArea())
        .accessibilityIdentifier(CreateMemoChrome.root)
        .sheet(isPresented: $showNotebookPicker) {
            EditNotebookPickerSheet(
                notebooks: availableNotebooks,
                selectedId: notebookId
            ) { id in
                notebookId = id
                markDirtyAndScheduleSave()
                showNotebookPicker = false
            }
            .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: $showTagPicker) {
            MemoTagPickerSheet(
                selectedTags: viewModel.tags
            ) { tags in
                tagsText = tags.joined(separator: ", ")
                markDirtyAndScheduleSave()
            }
            .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: $showTemplatePicker) {
            TemplatePickerSheet { seed in
                requestApplyTemplate(seed)
            }
        }
        .sheet(item: $aiSelection) { selection in
            AiAssistantSheet(
                title: title,
                selectedMarkdown: selection.markdown.isEmpty ? selection.text : selection.markdown
            ) { draft, mode in
                let applied = await SharedTipTapRuntime.editor.applyAiSelectionDraft(
                    draft,
                    append: mode == .append
                )
                guard applied else {
                    throw NSError(
                        domain: "EdgeEverAiSelection",
                        code: 1,
                        userInfo: [NSLocalizedDescriptionKey: env.preferences.t(
                            "选区已失效，请重新选择文本后再试。",
                            en: "The selection expired. Select the text again and retry.",
                            pl: "Zaznaczenie wygasło. Zaznacz tekst ponownie i spróbuj jeszcze raz."
                        )]
                    )
                }
                await pullEditorSnapshotIfPossible()
                markDirtyAndScheduleSave()
                presentAiUndo()
            }
            .presentationDetents([.large])
        }
        .alert(
            env.preferences.t("请先选择正文", en: "Select text first", pl: "Najpierw zaznacz tekst"),
            isPresented: $showEmptyAiSelectionAlert
        ) {
            Button(env.preferences.t("好的", en: "OK", pl: "OK"), role: .cancel) {}
        } message: {
            Text(env.preferences.t(
                "在正文中选中一段文字，然后再点 AI。",
                en: "Select some text in the note body, then tap AI again.",
                pl: "Zaznacz fragment tekstu w treści notatki, a potem ponownie dotknij AI."
            ))
        }
        .alert(smartTagAlertTitle, isPresented: $showSmartTagAlert) {
            Button(env.preferences.t("好的", en: "OK", pl: "OK"), role: .cancel) {}
        } message: {
            Text(smartTagAlertMessage)
        }
        .alert(
            env.preferences.t("应用模板？", en: "Apply template?", pl: "Zastosować szablon?"),
            isPresented: $showApplyTemplateConfirm
        ) {
            Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj"), role: .cancel) {
                pendingTemplateSeed = nil
            }
            Button(env.preferences.t("替换", en: "Replace", pl: "Zastąp"), role: .destructive) {
                if let seed = pendingTemplateSeed {
                    applyTemplateSeed(seed)
                }
                pendingTemplateSeed = nil
            }
        } message: {
            Text(env.preferences.t("当前内容将被模板内容替换。", en: "The current content will be replaced by the template.", pl: "Bieżąca treść zostanie zastąpiona szablonem."))
        }
        .sheet(item: $resourceTarget) { target in
            ResourceActionSheet(
                target: target,
                canMutate: {
                    if let id = memoId { return !id.hasPrefix("local:") }
                    if case .edit(let id) = mode { return !id.hasPrefix("local:") }
                    return false
                }(),
                onPlayVideo: { videoTarget in videoPreviewTarget = videoTarget },
                onContentChanged: {
                    Task { await reloadAfterResourceChange() }
                }
            )
            .presentationDetents([.height(420), .medium])
            .presentationDragIndicator(.hidden)
        }
        .fullScreenCover(item: $videoPreviewTarget) { target in
            ResourceVideoPlayerHost(
                target: target,
                baseURL: env.session.session.flatMap { URL(string: $0.baseUrl) },
                token: env.session.session?.token,
                onClose: { videoPreviewTarget = nil },
                canMutate: {
                    if let id = memoId { return !id.hasPrefix("local:") }
                    if case .edit(let id) = mode { return !id.hasPrefix("local:") }
                    return false
                }(),
                onContentChanged: {
                    Task { await reloadAfterResourceChange() }
                    videoPreviewTarget = nil
                }
            )
        }
        .sheet(isPresented: $showImageSourcePicker, onDismiss: {
            handlePendingImageSourceDismissal()
        }) {
            VStack(alignment: .leading, spacing: 14) {
                VStack(alignment: .leading, spacing: 4) {
                    Text(env.preferences.t("添加图片", en: "Add image", pl: "Dodaj obraz"))
                        .font(.system(size: 17, weight: .bold))
                        .foregroundStyle(AppTheme.title)
                    Text(env.preferences.t("直接拍照或选择已有照片", en: "Take a new photo or choose an existing one", pl: "Zrób nowe zdjęcie lub wybierz istniejące"))
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.secondary)
                }

                VStack(spacing: 10) {
                    Button {
                        pendingImageSourceAction = .camera
                        showImageSourcePicker = false
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "camera")
                                .font(.system(size: 16, weight: .semibold))
                                .frame(width: 22)
                            Text(env.preferences.t("拍照", en: "Take photo", pl: "Zrób zdjęcie"))
                                .font(.system(size: 15, weight: .semibold))
                            Spacer(minLength: 0)
                        }
                        .foregroundStyle(AppTheme.title)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 46)
                        .background(AppTheme.searchFill)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    .buttonStyle(.plain)

                    Button {
                        pendingImageSourceAction = .library
                        showImageSourcePicker = false
                    } label: {
                        HStack(spacing: 12) {
                            Image(systemName: "photo.on.rectangle")
                                .font(.system(size: 16, weight: .semibold))
                                .frame(width: 22)
                            Text(env.preferences.t("从相册选择", en: "Choose from library", pl: "Wybierz z biblioteki"))
                                .font(.system(size: 15, weight: .semibold))
                            Spacer(minLength: 0)
                        }
                        .foregroundStyle(AppTheme.title)
                        .padding(.horizontal, 14)
                        .frame(minHeight: 46)
                        .background(AppTheme.searchFill)
                        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    }
                    .buttonStyle(.plain)

                    Button(role: .cancel) {
                        pendingImageSourceAction = nil
                        showImageSourcePicker = false
                    } label: {
                        Text(env.preferences.t("取消", en: "Cancel", pl: "Anuluj"))
                            .font(.system(size: 15, weight: .semibold))
                            .foregroundStyle(AppTheme.secondary)
                            .frame(maxWidth: .infinity, minHeight: 42)
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 20)
            .padding(.top, 20)
            .padding(.bottom, 12)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(AppTheme.card)
            .presentationDetents([.height(256)])
            .presentationDragIndicator(.visible)
            .presentationBackground(AppTheme.card)
        }
        // fullScreenCover avoids nested-sheet bugs when MemoEditView itself is already a fullScreenCover.
        // PHPicker + NSItemProvider (not SwiftUI PhotosPicker/Transferable) is the reliable path.
        .fullScreenCover(item: $imagePickerRoute) { route in
            Group {
                switch route {
                case .camera:
                    SystemCameraPicker(onFinish: handleImagePickerResult)
                case .library:
                    SystemImagePicker(onFinish: handleImagePickerResult)
                }
            }
            .ignoresSafeArea()
        }
        .alert(
            env.preferences.t("无法使用相机", en: "Unable to use camera", pl: "Nie można użyć aparatu"),
            isPresented: $showCameraAccessAlert
        ) {
            Button(env.preferences.t("取消", en: "Cancel", pl: "Anuluj"), role: .cancel) {}
            if cameraAccessCanOpenSettings {
                Button(env.preferences.t("前往设置", en: "Open settings", pl: "Otwórz ustawienia")) {
                    guard let url = URL(string: UIApplication.openSettingsURLString) else { return }
                    UIApplication.shared.open(url)
                }
            }
        } message: {
            Text(cameraAccessMessage)
        }
        .alert(
            env.preferences.t("图片上传失败", en: "Image upload failed", pl: "Nie udało się przesłać obrazu"),
            isPresented: $showUploadError
        ) {
            Button(env.preferences.t("好的", en: "OK", pl: "OK"), role: .cancel) {}
        } message: {
            Text(error ?? env.preferences.t("请重试", en: "Please try again", pl: "Spróbuj ponownie"))
        }
        .task {
            await loadInitial()
            contentHydrated = true
            // Only TipTap's acknowledged content push may mark the body ready.
            try? await Task.sleep(nanoseconds: 800_000_000)
            if !Task.isCancelled, !editorReady {
                if initialFocus == .title {
                    focusTitleOnce()
                } else {
                    // One open-edit focus only (SharedTipTapRuntime also focuses once per document).
                    SharedTipTapRuntime.editor.focusBody()
                }
            }
            await importInitialSharedImagesIfNeeded()
            initialShareImportFinished = true
        }
        .onChange(of: canFinishForIncomingShare, initial: true) { _, ready in
            guard ready else { return }
            // Use the normal flush/commit path. Failure keeps the current cover
            // and queued shares intact; manual Done/Back can retry the save.
            shareHandoffStarted = true
            Task { await handleDone() }
        }
        .onChange(of: scenePhase) { _, phase in
            guard phase != .active else { return }
            handleAppLeavingForeground()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)) { _ in
            handleAppLeavingForeground()
        }
        .onReceive(NotificationCenter.default.publisher(for: UIApplication.didEnterBackgroundNotification)) { _ in
            handleAppLeavingForeground()
        }
        .onDisappear {
            smartTagTask?.cancel()
            smartTagTask = nil
            viewModel.cancelScheduledSave()
            if suppressPersistence { return }
            if contentHydrated,
               (isDirty || (isCreate && memoId == nil && viewModel.hasPersistableCreateContent(untitledTitle: untitledNoteTitle)))
            {
                let persisted = persistLocalToStore(allowCreateLocal: true)
                if persisted {
                    Task { await syncPersistedEdits() }
                }
            }
        }
        .preferredColorScheme(env.preferences.colorScheme)
    }

    // MARK: - Header (createMemoHeader)

    private var canFinishForIncomingShare: Bool {
        isCreate && finishForIncomingShare && !shareHandoffStarted
            && contentHydrated && editorReady && initialShareImportFinished
            && !isUploading && !isMaterializing && !isCreating && !isSaving
            && error == nil && !showUploadError
    }

    private var createHeader: some View {
        HStack(spacing: 8) {
            Button {
                Task { await handleBack() }
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(busyChrome ? AppTheme.muted : AppTheme.title)
                    .frame(width: 38, height: 38)
                    .contentShape(Circle())
            }
            .buttonStyle(.plain)
            .disabled(busyChrome)
            .accessibilityLabel(env.preferences.t("返回", en: "Back", pl: "Wstecz"))
            .accessibilityIdentifier(CreateMemoChrome.back)

            Spacer(minLength: 0)

            HStack(spacing: 8) {
                Text(statusLabel)
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(saveStatus.isActive ? AppTheme.accentStrong : AppTheme.secondary)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(saveStatus.isActive ? AppTheme.accentSoft : AppTheme.searchFill)
                    .clipShape(Capsule())
                    .lineLimit(1)
                    .accessibilityIdentifier(CreateMemoChrome.status)

                if isCreate {
                    Button {
                        showTemplatePicker = true
                    } label: {
                        Text(env.preferences.t("模板", en: "Template", pl: "Szablon"))
                            .font(.system(size: 13, weight: .bold))
                            .foregroundStyle(canUseTemplate ? AppTheme.title : AppTheme.secondary)
                            .frame(minHeight: 36)
                            .padding(.horizontal, 12)
                            .overlay(
                                Capsule().stroke(AppTheme.border, lineWidth: 1)
                            )
                    }
                    .buttonStyle(.plain)
                    .disabled(!canUseTemplate)
                    .accessibilityLabel(env.preferences.t("模板", en: "Template", pl: "Szablon"))
                    .accessibilityIdentifier(CreateMemoChrome.template)
                }

                Button {
                    Task {
                        if let selection = await SharedTipTapRuntime.editor.captureAiSelection() {
                            aiSelection = selection
                        } else {
                            showEmptyAiSelectionAlert = true
                        }
                    }
                } label: {
                    Image(systemName: "sparkles")
                        .font(.system(size: 15, weight: .bold))
                        .foregroundStyle(editorReady && !busyChrome ? AppTheme.accentStrong : AppTheme.muted)
                        .frame(width: 36, height: 36)
                        .background(AppTheme.accentSoft)
                        .clipShape(Circle())
                }
                .buttonStyle(.plain)
                .disabled(!editorReady || busyChrome)
                .accessibilityLabel(env.preferences.t("用 AI 处理选中内容", en: "Use AI on selection", pl: "Użyj AI na zaznaczeniu"))

                Button {
                    Task { await handleDone() }
                } label: {
                    Group {
                        if isCreating || isSaving && isCreate {
                            ProgressView()
                                .controlSize(.small)
                                .tint(AppTheme.secondary)
                        } else {
                            Text(env.preferences.t("完成", en: "Done", pl: "Gotowe"))
                                .font(.system(size: 14, weight: .bold))
                                .foregroundStyle(canSubmitDone ? AppTheme.primaryActionText : AppTheme.secondary)
                        }
                    }
                    .frame(minWidth: 58, minHeight: 36)
                    .padding(.horizontal, 12)
                    .background(canSubmitDone ? AppTheme.title : AppTheme.disabledFill)
                    .clipShape(Capsule())
                }
                .buttonStyle(.plain)
                .disabled(!canSubmitDone)
                .accessibilityLabel(env.preferences.t("完成", en: "Done", pl: "Gotowe"))
                .accessibilityIdentifier(CreateMemoChrome.done)
            }
            .accessibilityIdentifier(CreateMemoChrome.header)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .frame(minHeight: 52)
        .background(AppTheme.card)
        .overlay(alignment: .bottom) {
            Rectangle().fill(AppTheme.cardBorder).frame(height: 1)
        }
        .accessibilityIdentifier(CreateMemoChrome.header)
    }

    // MARK: - Main (createMemoMain)

    private var createMain: some View {
        VStack(alignment: .leading, spacing: 0) {
            TextField(
                env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu"),
                text: Binding(
                    get: { viewModel.title },
                    set: { viewModel.title = $0 }
                )
            )
            .font(.system(size: 28, weight: .heavy))
            .foregroundStyle(AppTheme.title)
            .textFieldStyle(.plain)
            .focused($titleFocused)
            .padding(.top, 14)
            .padding(.bottom, 8)
            .onChange(of: title) { _, _ in markDirtyAndScheduleSave() }
            .accessibilityLabel(env.preferences.t("笔记标题", en: "Note title", pl: "Tytuł notatki"))
            .accessibilityIdentifier(CreateMemoChrome.title)

            HStack(spacing: 10) {
                Button {
                    showNotebookPicker = true
                } label: {
                    HStack(spacing: 3) {
                        Text(selectedNotebookName)
                            .font(.system(size: 15, weight: .bold))
                            .foregroundStyle(AppTheme.secondary)
                            .lineLimit(1)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 11, weight: .semibold))
                            .foregroundStyle(AppTheme.secondary)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(.plain)
                .frame(maxWidth: 160, alignment: .leading)
                .frame(minHeight: 30)
                .layoutPriority(1)
                .accessibilityLabel(env.preferences.t("所在笔记本", en: "Notebook", pl: "Notatnik"))
                .accessibilityIdentifier(CreateMemoChrome.notebook)

                Button {
                    Task {
                        await pullEditorSnapshotIfPossible()
                        showTagPicker = true
                    }
                } label: {
                    HStack(spacing: 6) {
                        Text(viewModel.tags.isEmpty
                             ? env.preferences.t("添加标签", en: "Add tags", pl: "Dodaj tagi")
                             : viewModel.tags.map { "#\($0)" }.joined(separator: ", "))
                            .lineLimit(1)
                            .frame(maxWidth: .infinity, alignment: .leading)
                        Image(systemName: "chevron.down")
                            .font(.system(size: 11, weight: .semibold))
                    }
                    .font(.system(size: 15))
                    .foregroundStyle(viewModel.tags.isEmpty ? AppTheme.muted : AppTheme.secondary)
                    .frame(minHeight: 36)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(env.preferences.t("笔记标签", en: "Tags", pl: "Tagi"))
                .accessibilityIdentifier(CreateMemoChrome.tags)

                Button {
                    generateAndApplySmartTags()
                } label: {
                    Group {
                        if isSuggestingTags {
                            ProgressView()
                                .controlSize(.small)
                                .tint(AppTheme.accentStrong)
                        } else {
                            Image(systemName: smartTagsAdded ? "checkmark" : "tag.badge.plus")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(AppTheme.accentStrong)
                        }
                    }
                    .frame(width: 34, height: 34)
                    .background(smartTagsAdded ? AppTheme.accentSoft : Color.clear)
                    .clipShape(RoundedRectangle(cornerRadius: 8, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(isSuggestingTags || busyChrome || viewModel.tags.count >= 24
                    || (title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
                        && contentMarkdown.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty))
                .opacity((busyChrome || viewModel.tags.count >= 24) ? 0.45 : 1)
                .accessibilityLabel(env.preferences.t(
                    isSuggestingTags ? "正在生成智能标签" : smartTagsAdded ? "智能标签已添加" : "智能标签",
                    en: isSuggestingTags ? "Generating smart tags" : smartTagsAdded ? "Smart tags added" : "Smart tags",
                    pl: isSuggestingTags ? "Generowanie inteligentnych tagów" : smartTagsAdded ? "Dodano inteligentne tagi" : "Inteligentne tagi"
                ))
                .accessibilityIdentifier(CreateMemoChrome.smartTags)
            }
            .frame(minHeight: 40)
            .accessibilityIdentifier(CreateMemoChrome.metaRow)

            ZStack {
                // Mount TipTap only after local body is loaded — shared WebView must not
                // receive empty defaults first (that used to autosave-wipe demo notes).
                if contentHydrated {
                    TipTapWebView(
                        mode: .editor,
                        documentJSON: contentJSON,
                        markdown: contentMarkdown,
                        baseURL: env.session.session.map { URL(string: $0.baseUrl) } ?? nil,
                        token: env.session.session?.token,
                        locale: env.preferences.apiLocale,
                        theme: colorScheme == .dark ? "dark" : "light",
                        placeholder: env.preferences.t("开始输入…", en: "Start writing…", pl: "Zacznij pisać…"),
                        shouldAutoFocusBody: initialFocus != .title,
                        bodyFocusTarget: initialFocus.bodyFocusTarget,
                        onChange: { md, json in
                            guard contentHydrated, !suppressPersistence else { return }
                            // Accept the JSON and Markdown emitted by the same TipTap transaction.
                            // Native code only falls back to its compatibility serializer when the
                            // editor cannot provide Markdown at all.
                            viewModel.applyEditorPayload(markdown: md, json: json)
                            if !isUploading {
                                markDirtyAndScheduleSave()
                            } else {
                                isDirty = true
                            }
                        },
                        onResourcePress: { target in
                            resourceTarget = target
                        },
                        onVideoPreview: { target in
                            videoPreviewTarget = target
                        },
                        onImagePreview: nil,
                        onPickImage: {
                            guard !isUploading else { return }
                            UIApplication.shared.sendAction(
                                #selector(UIResponder.resignFirstResponder),
                                to: nil,
                                from: nil,
                                for: nil
                            )
                            error = nil
                            showImageSourcePicker = true
                        },
                        onSearchResult: nil,
                        onBodyReady: {
                            // Do not focusEnd here — bodyReady also fires on typing re-binds.
                            // Open-edit focus is owned by SharedTipTapRuntime (once per document).
                            editorReady = true
                            if initialFocus == .title {
                                focusTitleOnce()
                            }
                        }
                    )
                    .opacity(1)
                }

                if !editorReady || !contentHydrated {
                    VStack(spacing: 10) {
                        ProgressView()
                            .tint(AppTheme.title)
                        Text(env.preferences.t("正在启动本地编辑器", en: "Starting local editor", pl: "Uruchamianie lokalnego edytora"))
                            .font(.system(size: 13, weight: .medium))
                            .foregroundStyle(AppTheme.secondary)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .background(AppTheme.card)
                    .allowsHitTesting(false)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .stroke(AppTheme.border, lineWidth: 1)
            )
            .padding(.top, 4)
            .padding(.horizontal, -4)
            .accessibilityIdentifier(CreateMemoChrome.editorFrame)

            if let error {
                Text(error)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(AppTheme.danger)
                    .padding(.top, 8)
            }
        }
        .padding(.horizontal, 12)
        .padding(.bottom, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }

    // MARK: - Derived state

    var isCreate: Bool {
        if case .create = mode { return true }
        return false
    }

    var busyChrome: Bool {
        isCreating || isUploading
    }

    private var saveStatus: CreateSaveStatus {
        CreateSaveStatus.derive(
            editorReady: editorReady,
            isDirty: isDirty,
            isSaving: isSaving,
            isCreating: isCreating,
            isUploading: isUploading,
            hasError: error != nil
        )
    }

    private var statusLabel: String {
        env.preferences.t(saveStatus.labelZH, en: saveStatus.labelEN, pl: saveStatus.labelPL)
    }

    private var canSubmitDone: Bool {
        if isCreate {
            return !notebookId.isEmpty && !isCreating && !isUploading
        }
        return !isSaving && !isUploading && editorReady
    }

    private var canUseTemplate: Bool {
        isCreate && !isCreating && !isUploading
    }

    var availableNotebooks: [Notebook] {
        (try? env.mirror.listNotebooks(scope: env.session.dataScope ?? "")) ?? []
    }

    private var selectedNotebookName: String {
        if let name = availableNotebooks.first(where: { $0.id == notebookId })?.name {
            return name
        }
        return env.preferences.t("选择笔记本", en: "Choose notebook", pl: "Wybierz notatnik")
    }

    var untitledNoteTitle: String {
        env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu")
    }

    var tags: [String] {
        viewModel.tags
    }

    // MARK: - Actions

    func markDirtyAndScheduleSave() {
        viewModel.markDirty()
        guard !suppressPersistence, !isUploading else { return }
        scheduleSave()
    }

    private func requestApplyTemplate(_ seed: CreateMemoSeed) {
        let current = CreateMemoSeed(title: title, contentMarkdown: contentMarkdown, tagsText: tagsText)
        if current.hasContent {
            pendingTemplateSeed = seed
            showApplyTemplateConfirm = true
            return
        }
        applyTemplateSeed(seed)
    }

    private func applyTemplateSeed(_ seed: CreateMemoSeed) {
        title = seed.title
        tagsText = seed.tagsText
        contentMarkdown = seed.contentMarkdown
        // Empty stub JSON forces TipTapContentSource to open from markdown structure.
        contentJSON = MemoEditViewModel.emptyDocJSON
        baselineMarkdown = seed.contentMarkdown
        editorReady = false
        markDirtyAndScheduleSave()
        // Re-push body into the shared editor runtime.
        Task { @MainActor in
            try? await Task.sleep(nanoseconds: 50_000_000)
            SharedTipTapRuntime.editor.focusEnd()
        }
    }

    private func handleBack() async {
        // Android CreateMemoModal `requestClose`: flush editor then always run createMutation.
        // Text-only create must mint a local:/server memo + clear the new-note draft so:
        // 1) the note appears in the list, 2) the next "New note" opens empty.
        if isCreate {
            if busyChrome { return }
            await pullEditorSnapshotIfPossible()
            await commitCreate()
        } else {
            await flushPending()
            leaveEditor()
        }
    }

    private func handleDone() async {
        await pullEditorSnapshotIfPossible()
        if isCreate {
            await commitCreate()
        } else {
            await flushPending()
            leaveEditor()
        }
    }

    /// Edit-from-detail: parent pops path then clears the cover so list is revealed.
    /// Create / other hosts: standard environment dismiss.
    private func leaveEditor() {
        if let onLeaveToList {
            onLeaveToList()
        } else {
            dismiss()
        }
    }

    private func presentAiUndo() {
        let token = UUID()
        aiUndoToken = token
        Task {
            try? await Task.sleep(nanoseconds: 6_500_000_000)
            guard !Task.isCancelled, aiUndoToken == token else { return }
            aiUndoToken = nil
        }
    }

    private func focusTitleOnce() {
        guard !didApplyInitialTitleFocus else { return }
        didApplyInitialTitleFocus = true
        titleFocused = true
    }
}
