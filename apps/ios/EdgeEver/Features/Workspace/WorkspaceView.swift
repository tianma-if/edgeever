import SwiftUI
import UIKit

/// Wrapper so `fullScreenCover(item:)` can present edit for a memo id.
struct EditingMemoRoute: Identifiable, Hashable {
    let id: String
    let initialFocus: MemoEditInitialFocus
}

private struct ShareImageMemoRoute: Hashable {
    let memoId: String
}

private struct SelectionSharePayload: Identifiable {
    let id = UUID()
    let message: String
    let url: URL
}

/// Keep each create editor's input fixed until its save and cover dismissal finish.
struct MemoCreatePresentation {
    struct Request: Identifiable {
        let id = UUID()
        let seed: CreateMemoSeed?
        let sharedImages: [ShareHandoffStore.SharedImage]

        init(seed: CreateMemoSeed?, sharedImages: [ShareHandoffStore.SharedImage] = []) {
            self.seed = seed
            self.sharedImages = sharedImages
        }
    }

    private(set) var current: Request?
    private(set) var pending: [Request] = []
    var shouldFinishForIncomingShare: Bool { !pending.isEmpty }

    /// Returns true only when a new cover can be presented immediately.
    mutating func open(_ request: Request) -> Bool {
        guard current == nil else {
            pending.append(request)
            return false
        }
        current = request
        return true
    }

    /// Called by fullScreenCover's onDismiss, after the old editor has gone away.
    mutating func didDismiss() -> Bool {
        current = pending.isEmpty ? nil : pending.removeFirst()
        return current != nil
    }
}

struct WorkspaceView: View {
    @Environment(AppEnvironment.self) var env
    @Environment(\.scenePhase) var scenePhase
    @State var store = WorkspaceStore()
    @State var path = NavigationPath()
    @State var showSettings = false
    @State var showNewNote = false
    @State private var createPresentation = MemoCreatePresentation()
    @State private var showCreateChoice = false
    @State private var showTemplatePicker = false
    @State private var createLongPressConsumed = false
    @State private var showMoveSheet = false
    @State private var showSelectionMore = false
    @State private var pendingMergeSelection = false
    @State private var pendingMemoShare: MemoSummary?
    @State private var pendingImageShareMemoId: String?
    @State private var selectionSharePayload: SelectionSharePayload?
    @State private var conflictItem: OutboxItem?
    /// Edit is presented from the workspace root — more reliable than cover on a pushed detail page.
    @State var editingMemo: EditingMemoRoute?
    @State var incomingClipURL: URL?
    @State var isImportingShare = false
    @State var isImportingWeChat = false
    @State var shareImportAlert: ShareImportAlert?

    /// Android SafeAreaView edges=[top,left,right] — bottom chrome owns home indicator.
    private var showsBottomChrome: Bool {
        store.selectionMode || path.isEmpty
    }

    /// Solid chrome height = nav band + home-indicator. Create button sits *inside* the band
    /// (below the top separator), so list padding must not invent a second empty strip.
    private var bottomChromeHeight: CGFloat {
        MobileUIMetrics.bottomChromeHeight
    }

    var body: some View {
        NavigationStack(path: $path) {
            // List pads the solid white chrome height; create button lives inside the tab bar under the separator.
            ZStack(alignment: .bottom) {
                VStack(spacing: 0) {
                    if showSettings {
                        SettingsView(onClose: { showSettings = false })
                    } else {
                        syncBanner
                        listHeader
                        NotesListView(
                            store: store,
                            path: $path,
                            onCreateNote: { openCreateNote() },
                            onCreateFromTemplate: { openCreateFromTemplate() },
                            onCreateNotebook: {
                                store.startCreatingNotebook = true
                                store.showNotebookPicker = true
                            }
                        )
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                    }
                }
                .background(AppTheme.background)
                .padding(.bottom, showsBottomChrome ? bottomChromeHeight : 0)

                if !store.selectionMode,
                   path.isEmpty,
                   !showSettings,
                   let feedback = store.moveFeedback {
                    moveFeedbackBanner(feedback)
                        .padding(.horizontal, 16)
                        .padding(.bottom, bottomChromeHeight + 10)
                }

                if store.selectionMode {
                    selectionBar
                } else if path.isEmpty {
                    bottomNav
                }
            }
            .ignoresSafeArea(.container, edges: .bottom)
            .navigationBarHidden(true)
            .enableInteractivePopGesture()
            .navigationDestination(for: String.self) { memoId in
                memoDetail(for: memoId)
            }
            .navigationDestination(for: ShareImageMemoRoute.self) { route in
                memoDetail(for: route.memoId, shareImage: true)
            }
            // Android CreateMemoModal is fullScreen — not a half sheet / Form.
            .fullScreenCover(isPresented: $showNewNote, onDismiss: {
                showNewNote = createPresentation.didDismiss()
                store.reload(env: env)
                consumeIncomingContent()
            }) {
                MemoEditView(
                    mode: .create(
                        notebookId: store.selectedNotebookId ?? store.notebooks.first?.id ?? "",
                        seed: createPresentation.current?.seed
                    ),
                    initialSharedImages: createPresentation.current?.sharedImages ?? [],
                    finishForIncomingShare: createPresentation.shouldFinishForIncomingShare,
                    onCreateFinished: { _ in
                        store.reload(env: env)
                    }
                )
                .id(createPresentation.current?.id)
            }
            .sheet(isPresented: $showCreateChoice) {
                CreateChoiceSheet(
                    canCreate: !store.notebooks.isEmpty,
                    onBlank: { openCreateNote() },
                    onTemplate: { openCreateFromTemplate() }
                )
            }
            .sheet(isPresented: $showTemplatePicker) {
                TemplatePickerSheet { seed in
                    openCreateNote(seed: seed)
                }
            }
            // Edit cover on workspace root; underlay is list (detail popped once cover is presented).
            .fullScreenCover(item: $editingMemo, onDismiss: consumeIncomingContent) { route in
                MemoEditView(
                    mode: .edit(memoId: route.id),
                    initialFocus: route.initialFocus,
                    onLeaveToList: {
                        // Pop detail first (no animation) while cover still covers the stack,
                        // then dismiss the cover so the user only ever sees the list.
                        store.reload(env: env)
                        var t = Transaction()
                        t.disablesAnimations = true
                        withTransaction(t) {
                            path = NavigationPath()
                        }
                        editingMemo = nil
                    }
                )
            }
            .sheet(isPresented: $store.showNotebookPicker) {
                NotebookPickerSheet(store: store)
            }
            .sheet(isPresented: $store.showActions) {
                ListActionsSheet(store: store)
            }
            .sheet(isPresented: $store.showTagFilterPicker) {
                MemoTagPickerSheet(
                    selectedTags: store.selectedTag.map { [$0] } ?? [],
                    allowCreate: false,
                    maxSelections: 1,
                    closeOnSelection: true,
                    title: "按标签筛选",
                    titleEN: "Filter by tag",
                    titlePL: "Filtruj według tagu"
                ) { tags in
                    store.selectTag(tags.first)
                    store.reload(env: env)
                }
                .presentationDetents([.medium, .large])
            }
            .sheet(isPresented: $showMoveSheet) {
                MoveNotebookSheet(
                    notebooks: store.notebooks,
                    selectedNotebookId: store.commonSelectionNotebookId
                ) { notebookId in
                    await store.moveSelection(env: env, notebookId: notebookId)
                }
            }
            .task(id: store.moveFeedback?.id) {
                guard let feedbackId = store.moveFeedback?.id else { return }
                try? await Task.sleep(nanoseconds: 4_500_000_000)
                guard !Task.isCancelled else { return }
                if store.moveFeedback?.id == feedbackId {
                    store.moveFeedback = nil
                }
            }
            .sheet(isPresented: $showSelectionMore, onDismiss: {
                if pendingMergeSelection {
                    pendingMergeSelection = false
                    Task {
                        let result = await store.mergeSelection(env: env)
                        if let merged = result.memo {
                            path.append(merged.id)
                        } else if let error = result.error {
                            shareImportAlert = ShareImportAlert(
                                title: env.preferences.t("合并失败", en: "Could not merge", pl: "Nie udało się scalić"),
                                message: error
                            )
                        }
                    }
                    return
                }
                if let memo = pendingMemoShare {
                    pendingMemoShare = nil
                    Task { await shareSelectedMemo(memo) }
                    return
                }
                guard let memoId = pendingImageShareMemoId else { return }
                pendingImageShareMemoId = nil
                store.clearSelection()
                path.append(ShareImageMemoRoute(memoId: memoId))
            }) {
                SelectionMoreSheet(
                    store: store,
                    onMerge: { pendingMergeSelection = true },
                    onShare: { memo in pendingMemoShare = memo },
                    onShareImage: { memo in pendingImageShareMemoId = memo.id }
                )
                    .presentationDetents([.height(440), .medium])
                    .presentationDragIndicator(.hidden)
            }
            .sheet(item: $selectionSharePayload) { payload in
                ActivityShareView(items: [payload.message, payload.url]) { _, _, error in
                    if let error {
                        shareImportAlert = ShareImportAlert(
                            title: env.preferences.t("分享失败", en: "Share failed", pl: "Udostępnianie nie powiodło się"),
                            message: error.localizedDescription
                        )
                    }
                    selectionSharePayload = nil
                }
            }
            .sheet(item: $conflictItem) { item in
                ConflictResolutionView(item: item) {
                    conflictItem = nil
                    store.reload(env: env)
                }
            }
            .onAppear {
                store.reload(env: env)
                consumeIncomingContent()
                detectConflicts()
            }
            .onReceive(NotificationCenter.default.publisher(for: .edgeEverShareReceived)) { _ in
                consumeIncomingContent()
            }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { consumeIncomingContent() }
            }
            .onChange(of: showSettings) { _, open in
                if !open { consumeIncomingContent() }
            }
            .onChange(of: env.session.session?.token) { _, _ in
                store.reload(env: env)
            }
            .onChange(of: env.isSyncing) { wasSyncing, isSyncing in
                // Refresh list when a background/bootstrap sync finishes.
                if wasSyncing && !isSyncing {
                    store.reload(env: env)
                    consumeIncomingContent()
                }
            }
            // Android invalidates the memo list on each bootstrap batch so the UI
            // can show progressive counts / partial notes during first login.
            .onChange(of: env.bootstrapProgress?.loadedCount) { _, _ in
                store.reload(env: env)
            }
            .onChange(of: env.bootstrapProgress?.totalCount) { _, _ in
                store.reload(env: env)
            }
            .onChange(of: env.preferences.showDescendantNotes) { _, _ in
                store.reload(env: env)
            }
            .refreshable {
                await env.runSyncCycle(force: true)
                store.reload(env: env)
                detectConflicts()
            }
            .overlay {
                if isImportingShare || isImportingWeChat {
                    ZStack {
                        Color.black.opacity(0.34).ignoresSafeArea()
                        VStack(spacing: 12) {
                            ProgressView()
                                .controlSize(.large)
                                .tint(AppTheme.accent)
                            Text(shareProgressTitle)
                                .font(.system(size: 17, weight: .bold))
                                .foregroundStyle(AppTheme.title)
                            Text(shareProgressDescription)
                                .font(.system(size: 13))
                                .foregroundStyle(AppTheme.secondary)
                                .multilineTextAlignment(.center)
                        }
                        .padding(24)
                        .background(AppTheme.card)
                        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))

                        if let incomingClipURL {
                            WebClipCaptureView(
                                url: incomingClipURL,
                                onCaptured: { page in finishRenderedClip(page, sourceURL: incomingClipURL) },
                                onFailed: { message in failRenderedClip(message, sourceURL: incomingClipURL) }
                            )
                            .frame(width: 1, height: 1)
                            .opacity(0.01)
                            .allowsHitTesting(false)
                        }
                    }
                    .accessibilityIdentifier("shareImportOverlay")
                }
            }
            .onChange(of: shareImportAlert?.id) { _, id in
                if id == nil {
                    consumeIncomingContent()
                }
            }
            .alert(item: $shareImportAlert) { alert in
                Alert(
                    title: Text(alert.title),
                    message: Text(alert.message),
                    dismissButton: .default(Text(env.preferences.t("好的", en: "OK", pl: "OK"))) {
                        if let draft = alert.draft { finishClip(draft) }
                    }
                )
            }
        }
        .preferredColorScheme(env.preferences.colorScheme)
    }

    // MARK: - Header (Android NotesView parity)

    private var listHeader: some View {
        let searchActive = !store.searchText.trimmingCharacters(in: .whitespaces).isEmpty
        return VStack(alignment: .leading, spacing: 0) {
            if store.selectionMode {
                HStack(spacing: 0) {
                    Button {
                        store.clearSelection()
                    } label: {
                        Image(systemName: "xmark")
                            .font(.system(size: 16, weight: .semibold))
                            .foregroundStyle(AppTheme.slate)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    Text(store.selectedMemoIds.isEmpty
                        ? env.preferences.t("选择笔记", en: "Select notes", pl: "Wybierz notatki")
                        : env.preferences.t("已选择 \(store.selectedMemoIds.count) 条", en: "\(store.selectedMemoIds.count) selected", pl: "Zaznaczone: \(store.selectedMemoIds.count)"))
                        .font(.system(size: 17, weight: .heavy))
                        .foregroundStyle(AppTheme.title)
                        .padding(.horizontal, 8)
                    Spacer(minLength: 0)
                }
                .frame(minHeight: 44)
            }

            HStack(alignment: .center) {
                Button {
                    if store.selectedTag != nil {
                        clearTagFilter()
                    } else {
                        store.showNotebookPicker = true
                    }
                } label: {
                    HStack(spacing: 4) {
                        if store.selectedTag != nil {
                            Image(systemName: "chevron.left")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(AppTheme.secondary)
                        }
                        Text(store.selectedTag.map { "#\($0)" } ?? store.activeNotebook?.name ?? env.preferences.t("全部笔记", en: "All notes", pl: "Wszystkie notatki"))
                            .font(AppTheme.notebookTitleFont)
                            .foregroundStyle(AppTheme.title)
                            .lineLimit(1)
                        if store.selectedTag == nil {
                            Image(systemName: "chevron.down")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(AppTheme.secondary)
                        }
                    }
                    .frame(minHeight: MobileUIMetrics.compactControlHeight)
                }
                .buttonStyle(.plain)
                .accessibilityLabel(
                    store.selectedTag == nil
                        ? env.preferences.t("切换笔记本", en: "Switch notebook", pl: "Przełącz notatnik")
                        : env.preferences.t("返回笔记列表", en: "Back to notes", pl: "Wróć do notatek")
                )
                Spacer(minLength: 8)
                Button {
                    store.showActions = true
                } label: {
                    Image(systemName: "ellipsis")
                        .font(.system(size: 18, weight: .semibold))
                        .foregroundStyle(AppTheme.slate)
                        .frame(minWidth: 44, minHeight: 44, alignment: .trailing)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(env.preferences.t("列表选项", en: "List options", pl: "Opcje listy"))
            }
            .padding(.bottom, 12)

            HStack(spacing: 4) {
                HStack(spacing: 8) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(searchActive ? AppTheme.accent : AppTheme.secondary)
                    TextField(env.preferences.t("搜索笔记", en: "Search notes", pl: "Szukaj notatek"), text: $store.searchText)
                        .font(AppTheme.searchFont)
                        .foregroundStyle(AppTheme.title)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    if searchActive {
                        Button {
                            withAnimation(Motion.search) {
                                store.searchText = ""
                            }
                            store.reload(env: env)
                        } label: {
                            Image(systemName: "xmark")
                                .font(.system(size: 11, weight: .bold))
                                .foregroundStyle(AppTheme.secondary)
                                .frame(minWidth: 44, minHeight: 44)
                                .contentShape(Rectangle())
                        }
                        .buttonStyle(.plain)
                        .padding(.trailing, -12)
                        .transition(.scale.combined(with: .opacity))
                    }
                }
                .padding(.horizontal, 12)
                .frame(height: MobileUIMetrics.compactControlHeight)
                .background(searchActive ? AppTheme.searchActiveFill : AppTheme.searchFill)
                .clipShape(Capsule())
                .overlay(
                    Capsule().stroke(searchActive ? AppTheme.accentBright : Color.clear, lineWidth: 1)
                )
                .animation(Motion.search, value: searchActive)
                .padding(.trailing, 4)

                filterChip(
                    active: store.filter == .pinned,
                    // Match Android pin filter glyph (star outline / filled when active)
                    systemImage: store.filter == .pinned ? "star.fill" : "star",
                    label: env.preferences.t("置顶", en: "Pinned", pl: "Przypięte")
                ) {
                    withAnimation(Motion.chip) {
                        store.toggleFilter(.pinned)
                    }
                    store.reload(env: env)
                }
                filterChip(
                    active: store.selectedTag != nil,
                    systemImage: store.selectedTag == nil ? "tag" : "tag.fill",
                    label: store.selectedTag.map { "#\($0)" }
                        ?? env.preferences.t("按标签筛选", en: "Filter by tag", pl: "Filtruj według tagu")
                ) {
                    store.showTagFilterPicker = true
                }
            }
            .edgeEverSelectionFeedback(store.filter)
            .animation(Motion.chip, value: store.selectedTag)
            .onChange(of: store.searchText) { _, _ in
                store.scheduleSearch(env: env)
            }

            if searchActive || store.filter != .all || store.selectedTag != nil {
                constraintBar
                    .padding(.top, 12)
                    .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .padding(.horizontal, 16)
        .padding(.top, 8)
        .padding(.bottom, 8)
        .background(AppTheme.background)
        .overlay(alignment: .bottom) {
            Rectangle().fill(AppTheme.border).frame(height: 1)
        }
        .animation(Motion.search, value: searchActive || store.filter != .all || store.selectedTag != nil)
    }

    private var constraintBar: some View {
        let searchActive = !store.searchText.trimmingCharacters(in: .whitespaces).isEmpty
        return HStack(spacing: 8) {
            if searchActive {
                HStack(spacing: 4) {
                    Image(systemName: "magnifyingglass")
                        .font(.system(size: 10, weight: .bold))
                    Text(env.preferences.t("正在搜索", en: "Searching", pl: "Wyszukiwanie"))
                        .font(.system(size: 12, weight: .bold))
                }
                .foregroundStyle(AppTheme.primaryActionText)
                .padding(.horizontal, 8)
                .padding(.vertical, 4)
                .background(AppTheme.accentAction)
                .clipShape(Capsule())

                Text(env.preferences.t("\(store.totalCount) 条结果", en: "\(store.totalCount) results", pl: "Wyniki: \(store.totalCount)"))
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(AppTheme.accentText)
                    .frame(maxWidth: .infinity, alignment: .leading)

                Button(env.preferences.t("退出搜索", en: "Exit", pl: "Zakończ")) {
                    store.searchText = ""
                    store.reload(env: env)
                }
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(AppTheme.accentText)
            } else {
                Text(env.preferences.t("筛选：\(localizedFilterLabel) · \(store.totalCount) 条", en: "Filter: \(localizedFilterLabel) · \(store.totalCount)", pl: "Filtr: \(localizedFilterLabel) · \(store.totalCount)"))
                    .font(.system(size: 12, weight: .bold))
                    .foregroundStyle(AppTheme.secondary)
                    .frame(maxWidth: .infinity, alignment: .leading)
                Button(env.preferences.t("重置", en: "Reset", pl: "Resetuj")) {
                    if store.selectedTag != nil {
                        clearTagFilter()
                    } else {
                        store.filter = .all
                        store.reload(env: env)
                    }
                }
                .font(.system(size: 12, weight: .bold))
                .foregroundStyle(AppTheme.slate)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .frame(minHeight: 32)
        .background(searchActive ? AppTheme.searchActiveFill : AppTheme.card)
        .overlay(
            RoundedRectangle(cornerRadius: 6)
                .stroke(searchActive ? AppTheme.accentBorder : AppTheme.border, lineWidth: 1)
        )
        .overlay(alignment: .leading) {
            if searchActive {
                RoundedRectangle(cornerRadius: 1.5)
                    .fill(AppTheme.accentBright)
                    .frame(width: 3)
                    .padding(.vertical, 1)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: 6))
    }

    private var localizedFilterLabel: String {
        if let selectedTag = store.selectedTag { return "#\(selectedTag)" }
        switch store.filter {
        case .pinned: return env.preferences.t("置顶", en: "Pinned", pl: "Przypięte")
        case .tagged: return env.preferences.t("有标签", en: "Tagged", pl: "Z tagami")
        case .untagged: return env.preferences.t("无标签", en: "Untagged", pl: "Bez tagów")
        case .all: return env.preferences.t("全部", en: "All", pl: "Wszystkie")
        }
    }

    private func clearTagFilter() {
        store.clearTagFilter()
        store.reload(env: env)
    }

    private func filterChip(active: Bool, systemImage: String, label: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: systemImage)
                .font(.system(size: 15, weight: .semibold))
                .foregroundStyle(active ? .white : AppTheme.slate)
                .frame(width: MobileUIMetrics.compactControlHeight, height: MobileUIMetrics.compactControlHeight)
                .background(active ? AppTheme.filterActive : AppTheme.card)
                .clipShape(Circle())
                .overlay(Circle().stroke(active ? AppTheme.filterActive : AppTheme.border, lineWidth: 1))
                .frame(minWidth: 44, minHeight: 44)
                .contentShape(Rectangle())
                .accessibilityLabel(label)
        }
        .buttonStyle(.plain)
    }

    /// Bottom tab chrome:
    /// 1. top separator
    /// 2. Home | Create | Me — all *below* the separator (create must not sit on the line)
    /// 3. home-indicator slab
    /// Create is slightly smaller than the 52pt Android float so it fits cleanly under the line.
    private var bottomNav: some View {
        let canCreate = !store.notebooks.isEmpty
        let bottomInset = MobileUIMetrics.bottomSafeInset
        let createSize = MobileUIMetrics.bottomCreateButtonSize

        return VStack(spacing: 0) {
            // Separator first — tab content is strictly below this line.
            Rectangle()
                .fill(AppTheme.border)
                .frame(height: 1)
                .frame(maxWidth: .infinity)

            HStack(spacing: 0) {
                bottomNavItem(
                    systemImage: "house.fill",
                    label: env.preferences.t("首页", en: "Home", pl: "Start"),
                    active: !showSettings
                ) {
                    showSettings = false
                    withAnimation(Motion.chip) {
                        path = NavigationPath()
                    }
                    if store.selectedTag != nil {
                        clearTagFilter()
                    }
                }

                Button {
                    if createLongPressConsumed {
                        createLongPressConsumed = false
                        return
                    }
                    openCreateNote()
                } label: {
                    Image(systemName: "plus")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(canCreate ? .white : AppTheme.disabledText)
                        .frame(width: createSize, height: createSize)
                        .background {
                            if canCreate {
                                AppTheme.newNoteGradient
                            } else {
                                AppTheme.disabledFill
                            }
                        }
                        .clipShape(Circle())
                        .overlay(Circle().stroke(AppTheme.card, lineWidth: 3))
                        .shadow(
                            color: canCreate ? AppTheme.newNoteFabShadow : .clear,
                            radius: 4,
                            y: 2
                        )
                        .contentShape(Circle())
                }
                .buttonStyle(.plain)
                .simultaneousGesture(
                    LongPressGesture(minimumDuration: 0.45)
                        .onEnded { _ in
                            guard canCreate else { return }
                            createLongPressConsumed = true
                            UIImpactFeedbackGenerator(style: .medium).impactOccurred()
                            showCreateChoice = true
                        }
                )
                .disabled(!canCreate)
                .accessibilityLabel(env.preferences.t("新建笔记", en: "New note", pl: "Nowa notatka"))
                .accessibilityHint(env.preferences.t("长按可从模板新建", en: "Long-press to create from a template", pl: "Przytrzymaj, aby utworzyć z szablonu"))
                .accessibilityIdentifier("bottomCreateButton")
                .frame(maxWidth: .infinity)

                bottomNavItem(
                    systemImage: "person",
                    label: env.preferences.t("我的", en: "Me", pl: "Profil"),
                    active: showSettings
                ) {
                    showSettings = true
                }
            }
            .padding(.horizontal, 28)
            .frame(height: MobileUIMetrics.bottomNavigationHeight)
            .frame(maxWidth: .infinity)

            // Home indicator — same white surface, continuous with the 52pt band.
            AppTheme.card
                .frame(height: bottomInset)
                .frame(maxWidth: .infinity)
        }
        .background(AppTheme.card)
        .accessibilityIdentifier("bottomNav")
    }

    private func bottomNavItem(
        systemImage: String,
        label: String,
        active: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            VStack(spacing: 2) {
                Image(systemName: systemImage)
                    .font(.system(size: 19, weight: active ? .semibold : .regular))
                    .foregroundStyle(active ? AppTheme.bottomTabActive : AppTheme.secondary)
                Text(label)
                    .font(active ? AppTheme.bottomNavActiveFont : AppTheme.bottomNavFont)
                    .foregroundStyle(active ? AppTheme.bottomTabActive : AppTheme.secondary)
            }
            .padding(.top, 3)
            .frame(width: 80, height: MobileUIMetrics.bottomNavigationHeight)
            .overlay(alignment: .top) {
                if active {
                    Capsule()
                        .fill(AppTheme.bottomTabActive)
                        .frame(width: 22, height: 2.5)
                        .padding(.top, 2)
                }
            }
        }
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity)
    }

    private func memoDetail(for memoId: String, shareImage: Bool = false) -> some View {
        MemoDetailView(memoId: memoId, initialShareImage: shareImage) { editId, initialFocus in
            editingMemo = EditingMemoRoute(id: editId, initialFocus: initialFocus)
            // Keep the list under the editor so dismissing it does not flash the detail page.
            DispatchQueue.main.async {
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) {
                    path = NavigationPath()
                }
            }
        }
    }

    private func shareSelectedMemo(_ memo: MemoSummary) async {
        do {
            let share = try await env.session.client.createMemoShare(memoId: memo.id)
            let base = env.session.session?.baseUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/")) ?? ""
            guard let url = URL(string: "\(base)/share/\(share.token)") else { return }
            let title = memo.title?.trimmingCharacters(in: .whitespacesAndNewlines)
            let displayTitle = title?.isEmpty == false
                ? title!
                : env.preferences.t("无标题笔记", en: "Untitled note", pl: "Notatka bez tytułu")
            selectionSharePayload = SelectionSharePayload(message: "\(displayTitle)\n\(url.absoluteString)", url: url)
        } catch {
            shareImportAlert = ShareImportAlert(
                title: env.preferences.t("分享失败", en: "Share failed", pl: "Udostępnianie nie powiodło się"),
                message: error.localizedDescription
            )
        }
    }

    private var selectionBar: some View {
        let bottomInset = MobileUIMetrics.bottomSafeInset
        return VStack(spacing: 0) {
            HStack(spacing: 0) {
                Button {
                    showMoveSheet = true
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: "folder")
                        Text(env.preferences.t("移动", en: "Move", pl: "Przenieś")).font(.caption2.weight(.bold))
                    }
                }
                .frame(maxWidth: .infinity)
                .disabled(store.selectedMemoIds.isEmpty)
                Button(role: .destructive) {
                    Task { await store.softDeleteSelection(env: env) }
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: "trash")
                        Text(env.preferences.t("删除", en: "Delete", pl: "Usuń")).font(.caption2.weight(.bold))
                    }
                }
                .frame(maxWidth: .infinity)
                .disabled(store.selectedMemoIds.isEmpty)
                Button {
                    showSelectionMore = true
                } label: {
                    VStack(spacing: 4) {
                        Image(systemName: "ellipsis")
                        Text(env.preferences.t("更多", en: "More", pl: "Więcej")).font(.caption2.weight(.bold))
                    }
                }
                .frame(maxWidth: .infinity)
            }
            .padding(.horizontal, 20)
            .padding(.top, 4)
            .frame(height: MobileUIMetrics.bottomNavigationHeight, alignment: .top)
            .frame(maxWidth: .infinity)

            AppTheme.card
                .frame(height: bottomInset)
                .frame(maxWidth: .infinity)
        }
        .background(AppTheme.card)
        .overlay(alignment: .top) {
            Rectangle().fill(AppTheme.border).frame(height: 1)
        }
        .accessibilityIdentifier("selectionBar")
    }

    private func moveFeedbackBanner(_ feedback: WorkspaceStore.MoveFeedback) -> some View {
        HStack(spacing: 10) {
            Text(
                feedback.isUndone
                    ? env.preferences.t("已撤销移动", en: "Move undone", pl: "Cofnięto przeniesienie")
                    : env.preferences.t(
                        "已将 \(feedback.count) 条笔记移动到「\(feedback.notebookName)」",
                        en: "Moved \(feedback.count) note(s) to \"\(feedback.notebookName)\"",
                        pl: "Przeniesiono \(feedback.count) notatek do „\(feedback.notebookName)”"
                    )
            )
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(AppTheme.title)
            .lineLimit(2)
            Spacer(minLength: 8)
            if !feedback.isUndone, !feedback.undoGroups.isEmpty {
                Button {
                    Task {
                        if let error = await store.undoLastMove(env: env) {
                            shareImportAlert = ShareImportAlert(
                                title: env.preferences.t("撤销失败", en: "Could not undo", pl: "Nie udało się cofnąć"),
                                message: error
                            )
                        }
                    }
                } label: {
                    if store.isUndoingMove {
                        ProgressView()
                            .controlSize(.small)
                            .tint(AppTheme.title)
                    } else {
                        Text(env.preferences.t("撤销", en: "Undo", pl: "Cofnij"))
                            .font(.system(size: 12, weight: .bold))
                            .foregroundStyle(AppTheme.title)
                    }
                }
                .buttonStyle(.plain)
                .disabled(store.isUndoingMove)
                .padding(.horizontal, 10)
                .frame(minHeight: 30)
                .background(AppTheme.searchFill)
                .clipShape(RoundedRectangle(cornerRadius: 6))
            }
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 10)
        .background(AppTheme.card)
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(AppTheme.border, lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: 10))
        .shadow(color: Color.black.opacity(0.08), radius: 10, x: 0, y: 4)
    }

    /// Quiet indicator for incremental sync only.
    /// First-login progress + sync-error banners live in `NotesListView` (Android MemoList parity).
    private var syncBanner: some View {
        Group {
            if env.isSyncing && env.bootstrapProgress == nil {
                HStack(spacing: 8) {
                    ProgressView()
                        .controlSize(.small)
                        .tint(AppTheme.accent)
                    Text(env.preferences.t("正在同步笔记", en: "Syncing notes", pl: "Synchronizowanie notatek"))
                        .font(.caption2)
                        .foregroundStyle(AppTheme.secondary)
                    Spacer(minLength: 0)
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 6)
                .background(AppTheme.background)
                .transition(.move(edge: .top).combined(with: .opacity))
            }
        }
        .animation(Motion.search, value: env.isSyncing)
        .animation(Motion.search, value: env.bootstrapProgress != nil)
    }

    func openCreateNote(
        seed: CreateMemoSeed? = nil,
        sharedImages: [ShareHandoffStore.SharedImage] = []
    ) {
        guard !store.notebooks.isEmpty else { return }
        if createPresentation.open(.init(seed: seed, sharedImages: sharedImages)) {
            showNewNote = true
        }
    }

    private func openCreateFromTemplate() {
        guard !store.notebooks.isEmpty else { return }
        showTemplatePicker = true
    }

    private func detectConflicts() {
        guard let scope = env.session.dataScope else { return }
        let items = (try? env.outbox.listItems(scope: scope)) ?? []
        conflictItem = items.first { $0.status == .conflict }
    }
}
