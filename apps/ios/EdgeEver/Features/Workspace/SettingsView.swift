import SwiftUI

/// Android `WorkspaceSettingsView` parity: full-height “我的” content above the shared bottom navigation.
struct SettingsView: View {
    @Environment(AppEnvironment.self) var env
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.scenePhase) private var scenePhase
    let onClose: () -> Void

    private enum RootTab: Hashable {
        case general
        case account
        case system
        // Extended (not on Android root Me, but reachable from system/account extras)
        case tags
        case tokens
        case devices
        case users
    }

    @State private var tab: RootTab?
    @State private var edgeSwipeOffset: CGFloat = 0
    @State private var isEdgeSwiping = false
    @State private var cloudAccountEmail: String?
    @State private var cloudAccountStatus: CloudAccountStatus?
    @State var copiedSystemInfo = false
    @State var instanceHealth: InstanceHealth?
    @State var instanceVersion: String?
    @State var instanceLatencyMilliseconds: Int?
    @State var instanceDiagnosticsFailed = false

    private var accountSectionTitle: String {
        if isCloudSession {
            return env.preferences.t(
                "账号与方案",
                en: "Account & plan",
                ja: "アカウントとプラン",
                pl: "Konto i plan"
            )
        }
        return env.preferences.t("登录设置", en: "Account", pl: "Konto")
    }

    private var title: String {
        switch tab {
        case .general: return env.preferences.t("常规设置", en: "General", pl: "Ogólne")
        case .account: return accountSectionTitle
        case .system: return env.preferences.t("系统信息", en: "System info", pl: "Informacje o systemie")
        case .tags: return env.preferences.t("标签管理", en: "Tags", pl: "Tagi")
        case .tokens: return "API Token"
        case .devices: return env.preferences.t("登录设备", en: "Devices", pl: "Urządzenia")
        case .users: return env.preferences.t("用户管理", en: "Users", pl: "Użytkownicy")
        case nil: return env.preferences.t("我的", en: "Me", pl: "Profil")
        }
    }

    private var headerIcon: String {
        switch tab {
        case .general: return "slider.horizontal.3"
        case .account: return "shield.checkered"
        case .system: return "info.circle"
        case .tags: return "tag"
        case .tokens: return "key"
        case .devices: return "iphone"
        case .users: return "person.2"
        case nil: return "person"
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            settingsHeader
            ScrollView {
                Group {
                    if let tab {
                        detailContent(tab)
                            .transition(.opacity.combined(with: .move(edge: .trailing)))
                    } else {
                        rootMenu
                            .transition(.opacity)
                    }
                }
                .padding(16)
                .padding(.bottom, 96)
                .offset(x: tab != nil ? edgeSwipeOffset : 0)
                .animation(Motion.listContent, value: tab)
            }
            .refreshable {
                await refreshCurrentSettingsView()
            }
            .background(AppTheme.background)
        }
        .background(AppTheme.background.ignoresSafeArea())
        .contentShape(Rectangle())
        .simultaneousGesture(leftEdgeBackGesture)
        .preferredColorScheme(env.preferences.colorScheme)
        .task(id: tab) {
            guard tab == .system else { return }
            await loadInstanceDiagnostics()
        }
        .onChange(of: env.session.session?.entitlementFingerprint) { _, _ in
            cloudAccountStatus = nil
        }
        .onChange(of: scenePhase) { previousPhase, nextPhase in
            guard previousPhase != .active, nextPhase == .active, isCloudSession else { return }
            Task { await refreshCurrentSettingsView() }
        }
        .onChange(of: env.session.session?.token) { _, _ in
            cloudAccountEmail = nil
            cloudAccountStatus = nil
        }
    }

    private var leftEdgeBackGesture: some Gesture {
        DragGesture(minimumDistance: 16, coordinateSpace: .local)
            .onChanged { value in
                guard EdgeSwipeBackGesture.isEligibleStart(x: value.startLocation.x) else { return }
                if !isEdgeSwiping {
                    guard EdgeSwipeBackGesture.isHorizontalSwipe(translation: value.translation) else { return }
                    isEdgeSwiping = true
                }
                if tab != nil {
                    edgeSwipeOffset = max(0, value.translation.width)
                }
            }
            .onEnded { value in
                defer {
                    isEdgeSwiping = false
                    if edgeSwipeOffset != 0 {
                        withAnimation(Motion.chip) {
                            edgeSwipeOffset = 0
                        }
                    }
                }
                guard isEdgeSwiping else { return }
                guard EdgeSwipeBackGesture.shouldComplete(
                    translation: value.translation,
                    predictedEndTranslation: value.predictedEndTranslation
                ) else { return }
                if tab != nil {
                    withAnimation(Motion.chip) {
                        tab = nil
                        edgeSwipeOffset = 0
                    }
                } else {
                    onClose()
                }
            }
    }

    // MARK: - Header (Android settingsHeader)

    private var settingsHeader: some View {
        HStack(spacing: 0) {
            Button {
                if tab != nil {
                    withAnimation(Motion.chip) { tab = nil }
                } else {
                    onClose()
                }
            } label: {
                Image(systemName: "chevron.left")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(AppTheme.secondary)
                    .frame(width: 36, height: 36)
            }
            .buttonStyle(.plain)

            HStack(spacing: 8) {
                Image(systemName: headerIcon)
                    .font(.system(size: 16, weight: .semibold))
                    .foregroundStyle(AppTheme.meta)
                Text(title)
                    .font(.system(size: 16, weight: .heavy))
                    .foregroundStyle(AppTheme.title)
                    .lineLimit(1)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.leading, 4)

            if tab == nil {
                Button {
                    withAnimation(Motion.chip) {
                        env.preferences.theme = resolvedDarkMode ? "light" : "dark"
                    }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: resolvedDarkMode ? "sun.max" : "moon")
                            .font(.system(size: 16, weight: .semibold))
                        Text(themeToggleLabel)
                            .font(.system(size: 14, weight: .bold))
                            .lineLimit(1)
                    }
                    .foregroundStyle(AppTheme.slate)
                    .padding(.horizontal, 8)
                    .frame(height: 36)
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.horizontal, 12)
        .frame(minHeight: 56)
        .background(AppTheme.card)
        .overlay(alignment: .bottom) {
            Rectangle().fill(AppTheme.border).frame(height: 1)
        }
    }

    private var themeToggleLabel: String {
        // Android shows the *action* text: switch to light when dark, else switch to dark
        if resolvedDarkMode {
            return env.preferences.t("切换到浅色模式", en: "Light mode", pl: "Tryb jasny")
        }
        return env.preferences.t("切换到深色模式", en: "Dark mode", pl: "Tryb ciemny")
    }

    private var resolvedDarkMode: Bool {
        env.preferences.theme == "dark" || (env.preferences.theme == "system" && colorScheme == .dark)
    }

    // MARK: - Root Me menu (Android activeTab === null)

    private var rootCloudPlanSummary: CloudPlanSummary? {
        guard isCloudSession else { return nil }
        return CloudAccountService.resolvePlanSummary(
            status: cloudAccountStatus,
            session: env.session.session
        )
    }

    private var rootAccountCard: some View {
        let planSummary = rootCloudPlanSummary
        let planDisplay = planSummary.map {
            CloudAccountSettingsPanel.formatPlanDisplay(
                summary: $0,
                preferences: env.preferences
            )
        }

        return Button {
            withAnimation(Motion.chip) { tab = .account }
        } label: {
            HStack(spacing: 14) {
                ZStack {
                    Circle()
                        .fill(AppTheme.avatarSurface)
                        .frame(width: 48, height: 48)
                        .overlay(
                            Circle()
                                .stroke(AppTheme.border, lineWidth: 1)
                        )
                    if let initials = accountInitials {
                        Text(initials)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(AppTheme.title)
                    } else {
                        Image(systemName: "person")
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundStyle(AppTheme.title)
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    HStack(alignment: .center, spacing: 8) {
                        Text(accountTitleName)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(AppTheme.title)
                            .lineLimit(1)
                        if let planSummary, let planDisplay {
                            planBadgeView(badge: planDisplay.badge, summary: planSummary)
                        }
                    }
                    if let subtitle = accountSubtitle {
                        Text(subtitle)
                            .font(.system(size: 13))
                            .foregroundStyle(AppTheme.secondary)
                            .lineLimit(1)
                    }
                    if let detail = planDisplay?.detail {
                        Text(detail)
                            .font(.system(size: 12, weight: planSummary?.isAlert == true ? .medium : .regular))
                            .foregroundStyle(planSummary?.isAlert == true ? AppTheme.danger : AppTheme.secondary)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(AppTheme.muted)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(AppTheme.border, lineWidth: 1)
            )
            .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private func planBadgeView(badge: String, summary: CloudPlanSummary) -> some View {
        let fg: Color
        let bg: Color
        let border: Color
        if summary.isAlert {
            fg = AppTheme.danger
            bg = AppTheme.dangerSurface
            border = AppTheme.dangerBorder
        } else if summary.kind == .ultra {
            fg = AppTheme.primaryActionText
            bg = AppTheme.charcoalAction
            border = AppTheme.charcoalAction
        } else if summary.kind == .pro {
            fg = AppTheme.title
            bg = AppTheme.border
            border = AppTheme.border
        } else {
            fg = AppTheme.secondary
            bg = AppTheme.searchFill
            border = AppTheme.border
        }

        return Text(badge)
            .font(.system(size: 11, weight: .semibold))
            .foregroundStyle(fg)
            .lineLimit(1)
            .padding(.horizontal, 8)
            .padding(.vertical, 2)
            .background(bg)
            .clipShape(Capsule())
            .overlay(Capsule().stroke(border, lineWidth: 1))
            .fixedSize(horizontal: true, vertical: false)
    }

    private func loadCloudAccountStatusIfNeeded() async {
        guard isCloudSession, let session = env.session.session else { return }
        do {
            let fetched = try await CloudAccountService.fetchStatus(
                baseUrl: session.baseUrl,
                token: session.token
            )
            cloudAccountStatus = fetched
            cloudAccountEmail = fetched.account.email
        } catch {
            // Non-fatal: root card falls back cleanly to session.cloud metadata.
        }
    }

    private func refreshCurrentSettingsView() async {
        if tab == .system {
            await loadInstanceDiagnostics()
            return
        }
        guard isCloudSession else { return }
        await env.session.refreshSession()
        await loadCloudAccountStatusIfNeeded()
    }

    private var rootMenu: some View {
        VStack(spacing: 16) {
            rootAccountCard

            // Card 1: general + account
            settingsMenuCard {
                menuRow(
                    icon: "slider.horizontal.3",
                    iconTint: AppTheme.meta,
                    iconBg: AppTheme.searchFill,
                    title: env.preferences.t("常规设置", en: "General", pl: "Ogólne"),
                    showBorder: false
                ) {
                    withAnimation(Motion.chip) { tab = .general }
                }
                menuRow(
                    icon: "shield.checkered",
                    iconTint: AppTheme.meta,
                    iconBg: AppTheme.searchFill,
                    title: accountSectionTitle,
                    showBorder: true
                ) {
                    withAnimation(Motion.chip) { tab = .account }
                }
            }

            // Card 2: system + feedback
            settingsMenuCard {
                menuRow(
                    icon: "info.circle",
                    iconTint: AppTheme.meta,
                    iconBg: AppTheme.searchFill,
                    title: env.preferences.t("系统信息", en: "System info", pl: "Informacje o systemie"),
                    subtitle: env.preferences.t(
                        "查看版本与运行环境信息。",
                        en: "View version and runtime info.",
                        pl: "Wyświetl informacje o wersji i środowisku uruchomieniowym."
                    ),
                    showBorder: false
                ) {
                    withAnimation(Motion.chip) { tab = .system }
                }
                menuRow(
                    icon: "bubble.left.and.bubble.right",
                    iconTint: AppTheme.secondary,
                    iconBg: AppTheme.searchFill,
                    title: env.preferences.t("提个 Issue", en: "Submit an Issue", pl: "Zgłoś issue"),
                    trailing: .external,
                    showBorder: true
                ) {
                    if let url = feedbackURL { UIApplication.shared.open(url) }
                }
            }
        }
    }

    private enum TrailingKind { case chevron, external }

    private func settingsMenuCard<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(spacing: 0) {
            content()
        }
        .background(AppTheme.card)
        .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 16, style: .continuous)
                .stroke(AppTheme.border, lineWidth: 1)
        )
        .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)
    }

    private func menuRow(
        icon: String,
        iconTint: Color,
        iconBg: Color,
        title: String,
        subtitle: String? = nil,
        trailing: TrailingKind = .chevron,
        showBorder: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                ZStack {
                    RoundedRectangle(cornerRadius: 10, style: .continuous)
                        .fill(iconBg)
                        .frame(width: 32, height: 32)
                    Image(systemName: icon)
                        .font(.system(size: 15, weight: .semibold))
                        .foregroundStyle(iconTint)
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(.system(size: 14, weight: .semibold))
                        .foregroundStyle(AppTheme.title)
                    if let subtitle {
                        Text(subtitle)
                            .font(.system(size: 12))
                            .foregroundStyle(AppTheme.secondary)
                            .lineLimit(2)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                Image(systemName: trailing == .external ? "arrow.up.right" : "chevron.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(AppTheme.muted)
            }
            .padding(.horizontal, 16)
            .frame(minHeight: 58)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .overlay(alignment: .top) {
            if showBorder {
                Rectangle().fill(AppTheme.cardBorder).frame(height: 1)
                    .padding(.leading, 60)
            }
        }
    }

    // MARK: - Detail tabs

    @ViewBuilder
    private func detailContent(_ tab: RootTab) -> some View {
        switch tab {
        case .general:
            generalContent
        case .account:
            accountContent
        case .system:
            systemContent
        case .tags:
            TagsManagementView()
        case .tokens:
            ApiTokensView()
        case .devices:
            DevicesView()
        case .users:
            UsersManagementView()
        }
    }

    private var generalContent: some View {
        VStack(spacing: 20) {
            generalSettingsSection(
                title: env.preferences.t("外观与语言", en: "Appearance & Language", ja: "外観と言語", pl: "Wygląd i język")
            ) {
                generalMenuRow(
                    title: env.preferences.t("外观", en: "Appearance", ja: "外観", pl: "Wygląd"),
                    value: themeLabel,
                    showTopBorder: false
                ) {
                    menuChoiceButton(
                        title: env.preferences.t("跟随系统", en: "System", ja: "システムに合わせる", pl: "Systemowy"),
                        selected: env.preferences.theme != "light" && env.preferences.theme != "dark"
                    ) {
                        withAnimation(Motion.chip) { env.preferences.theme = "system" }
                    }
                    menuChoiceButton(
                        title: env.preferences.t("浅色", en: "Light", ja: "ライト", pl: "Jasny"),
                        selected: env.preferences.theme == "light"
                    ) {
                        withAnimation(Motion.chip) { env.preferences.theme = "light" }
                    }
                    menuChoiceButton(
                        title: env.preferences.t("深色", en: "Dark", ja: "ダーク", pl: "Ciemny"),
                        selected: env.preferences.theme == "dark"
                    ) {
                        withAnimation(Motion.chip) { env.preferences.theme = "dark" }
                    }
                }

                generalMenuRow(
                    title: env.preferences.t("界面语言", en: "Language", pl: "Język"),
                    value: localeLabel,
                    showTopBorder: true
                ) {
                    menuChoiceButton(
                        title: env.preferences.t("跟随系统", en: "System", ja: "システムに合わせる", pl: "Systemowy"),
                        selected: env.preferences.localeCode == "system"
                    ) {
                        env.preferences.localeCode = "system"
                    }
                    ForEach(AppUILanguage.allCases, id: \.self) { language in
                        menuChoiceButton(
                            title: language.displayName,
                            selected: env.preferences.localeCode == language.rawValue
                        ) {
                            env.preferences.localeCode = language.rawValue
                        }
                    }
                }
            }

            generalSettingsSection(
                title: env.preferences.t("浏览与编辑", en: "Reading & Editing", ja: "閲覧と編集", pl: "Czytanie i edycja")
            ) {
                generalToggleRow(
                    title: env.preferences.t("父笔记本中显示子笔记本笔记", en: "Show notes from sub-notebooks", ja: "サブノートブックのノートを表示", pl: "Pokazuj notatki z podnotatników"),
                    subtitle: env.preferences.t(
                        "查看父笔记本时，一并列出子笔记本中的笔记。",
                        en: "Include notes from sub-notebooks when viewing a parent notebook.",
                        ja: "親ノートブックを開くとき、サブノートブックのノートもあわせて表示します。",
                        pl: "Wyświetlaj też notatki z podnotatników podczas przeglądania notatnika nadrzędnego."
                    ),
                    accessibilityLabel: env.preferences.t(
                        "是否在父笔记本中显示子笔记本中的笔记",
                        en: "Show notes from sub-notebooks in parent notebooks",
                        ja: "親ノートブックにサブノートブックのノートを表示する",
                        pl: "Pokazuj notatki z podnotatników w notatnikach nadrzędnych"
                    ),
                    isOn: Bindable(env.preferences).showDescendantNotes,
                    showTopBorder: false
                )

                generalToggleRow(
                    title: env.preferences.t(
                        "点击正文直接进入编辑",
                        en: "Tap body to edit",
                        ja: "本文タップで編集を開始",
                        pl: "Dotknij treści, aby edytować"
                    ),
                    subtitle: env.preferences.t(
                        "阅读时轻点正文即可落光标编辑；关闭时需双击或点编辑按钮。",
                        en: "Tap text in read view to place the cursor and edit; when off, double-tap or use the edit button.",
                        ja: "閲覧中に本文をタップしてすぐ編集できます。オフの場合はダブルタップか編集ボタンを使います。",
                        pl: "Dotknij treści w widoku czytania, aby zacząć edycję; po wyłączeniu użyj podwójnego dotknięcia lub przycisku edycji."
                    ),
                    accessibilityLabel: env.preferences.t(
                        "是否在阅读页点击正文直接进入编辑",
                        en: "Tap note body in read view to start editing",
                        ja: "閲覧中に本文をタップしてすぐ編集を開始する",
                        pl: "Dotknij treści notatki w widoku czytania, aby rozpocząć edycję"
                    ),
                    isOn: Bindable(env.preferences).tapBodyToEdit,
                    showTopBorder: true
                )
            }

            generalSettingsSection(
                title: env.preferences.t("图片", en: "Images", ja: "画像", pl: "Obrazy")
            ) {
                generalToggleRow(
                    title: env.preferences.t("压缩笔记内图片", en: "Compress note images", pl: "Kompresuj obrazy w notatkach"),
                    subtitle: env.preferences.t(
                        "上传前在本地压缩大图，保留长截图清晰度并跳过小图与动图。",
                        en: "Compress large images locally before upload while preserving long-screenshot clarity and skipping small or animated images.",
                        ja: "アップロード前に大きな画像を端末内で圧縮し、縦長スクショの鮮明さを保ちつつ小さい画像や動画像は除外します。",
                        pl: "Kompresuj duże obrazy lokalnie przed przesłaniem, zachowując ostrość długich zrzutów ekranu i pomijając małe lub animowane obrazy."
                    ),
                    accessibilityLabel: env.preferences.t(
                        "是否压缩笔记内图片",
                        en: "Compress images in notes",
                        ja: "ノート内の画像を圧縮する",
                        pl: "Kompresuj obrazy w notatkach"
                    ),
                    isOn: Bindable(env.preferences).useCompression,
                    showTopBorder: false
                )
            }
            // List density lives in list-options sheet (Android NotesActionsModal), not here.
        }
    }

    private var isCloudSession: Bool {
        env.session.session?.isCloudSession == true
    }

    private var cloudEmailDisplay: String? {
        if let email = cloudAccountEmail?.trimmingCharacters(in: .whitespacesAndNewlines), !email.isEmpty {
            return email
        }
        if let username = env.session.session?.user?.username.trimmingCharacters(in: .whitespacesAndNewlines),
           username.contains("@") {
            return username
        }
        return nil
    }

    private var accountTitleName: String {
        if let displayName = env.session.session?.user?.displayName?.trimmingCharacters(in: .whitespacesAndNewlines),
           !displayName.isEmpty {
            return displayName
        }
        if isCloudSession, let email = cloudEmailDisplay {
            return email
        }
        return env.session.session?.user?.username ?? "—"
    }

    private var accountSubtitle: String? {
        if isCloudSession {
            let value = cloudEmailDisplay ?? env.session.session?.user?.username.trimmingCharacters(in: .whitespacesAndNewlines)
            return (value?.isEmpty == false) ? value : nil
        }
        let role = env.session.session?.user?.role == "owner"
            ? env.preferences.t("实例管理员", en: "Owner", pl: "Właściciel")
            : env.preferences.t("成员", en: "Member", pl: "Członek")
        return "@\(env.session.session?.user?.username ?? "—") · \(role)"
    }

    private var accountInitials: String? {
        let raw = (env.session.session?.user?.displayName?.trimmingCharacters(in: .whitespacesAndNewlines))
            .flatMap { $0.isEmpty ? nil : $0 }
            ?? (isCloudSession ? cloudEmailDisplay : nil)
            ?? env.session.session?.user?.username.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let raw, !raw.isEmpty else { return nil }
        let parts = raw.split(whereSeparator: { $0.isWhitespace })
        if parts.count >= 2, let first = parts.first?.first, let last = parts.last?.first {
            return String([first, last]).uppercased()
        }
        return String(raw.prefix(2)).uppercased()
    }

    private var accountContent: some View {
        VStack(spacing: 20) {
            // Account summary card
            HStack(spacing: 14) {
                ZStack {
                    Circle()
                        .fill(AppTheme.avatarSurface)
                        .frame(width: 48, height: 48)
                        .overlay(
                            Circle()
                                .stroke(AppTheme.border, lineWidth: 1)
                        )
                    if let initials = accountInitials {
                        Text(initials)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(AppTheme.title)
                    } else {
                        Image(systemName: "person")
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundStyle(AppTheme.title)
                    }
                }
                VStack(alignment: .leading, spacing: 2) {
                    Text(accountTitleName)
                        .font(.system(size: 16, weight: .bold))
                        .foregroundStyle(AppTheme.title)
                        .lineLimit(1)
                    if let subtitle = accountSubtitle {
                        Text(subtitle)
                            .font(.system(size: 13))
                            .foregroundStyle(AppTheme.secondary)
                            .lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 16, style: .continuous)
                    .stroke(AppTheme.border, lineWidth: 1)
            )
            .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)

            // Cloud account settings vs self-hosted password + TOTP
            if isCloudSession {
                CloudAccountSettingsPanel(
                    initialStatus: cloudAccountStatus,
                    onAccountEmailResolved: { cloudAccountEmail = $0 },
                    onStatusResolved: {
                        cloudAccountStatus = $0
                        cloudAccountEmail = $0.account.email
                    }
                ) {
                    Task {
                        await env.session.signOut()
                        onClose()
                    }
                }
            } else {
                // Sign-in security (Change password row -> sheet)
                AccountPasswordPanel()

                // Two-factor authentication (TOTP) — issue #671
                TotpSettingsPanel()
            }

            // Extended links (tokens/devices/users/tags)
            VStack(alignment: .leading, spacing: 0) {
                Text(env.preferences.t("更多管理", en: "Management", ja: "その他の管理", pl: "Zarządzanie"))
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(AppTheme.secondary)
                    .padding(.horizontal, 6)
                    .padding(.bottom, 8)
                settingsMenuCard {
                    menuRow(icon: "iphone", iconTint: AppTheme.meta, iconBg: AppTheme.searchFill,
                            title: env.preferences.t("登录设备", en: "Devices", pl: "Urządzenia"), showBorder: false) {
                        withAnimation(Motion.chip) { tab = .devices }
                    }
                    menuRow(icon: "key", iconTint: AppTheme.meta, iconBg: AppTheme.searchFill,
                            title: "API Token", showBorder: true) {
                        withAnimation(Motion.chip) { tab = .tokens }
                    }
                    menuRow(icon: "tag", iconTint: AppTheme.meta, iconBg: AppTheme.searchFill,
                            title: env.preferences.t("标签管理", en: "Tags", pl: "Tagi"), showBorder: true) {
                        withAnimation(Motion.chip) { tab = .tags }
                    }
                    if env.session.session?.user?.role == "owner" && env.session.session?.isCloudSession != true {
                        menuRow(icon: "person.2", iconTint: AppTheme.meta, iconBg: AppTheme.searchFill,
                                title: env.preferences.t("用户管理", en: "Users", pl: "Użytkownicy"), showBorder: true) {
                            withAnimation(Motion.chip) { tab = .users }
                        }
                    }
                }
            }

            // Logout card
            Button {
                Task {
                    await env.session.signOut()
                    onClose()
                }
            } label: {
                Text(env.preferences.t("退出登录", en: "Sign out", pl: "Wyloguj się"))
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(AppTheme.danger)
                    .frame(maxWidth: .infinity)
                    .frame(minHeight: 50)
                    .background(AppTheme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 16, style: .continuous)
                            .stroke(AppTheme.border, lineWidth: 1)
                    )
                    .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
        }
    }

    // MARK: - Building blocks

    private var themeLabel: String {
        switch env.preferences.theme {
        case "light":
            return env.preferences.t("浅色", en: "Light", ja: "ライト", pl: "Jasny")
        case "dark":
            return env.preferences.t("深色", en: "Dark", ja: "ダーク", pl: "Ciemny")
        default:
            return env.preferences.t("跟随系统", en: "System", ja: "システムに合わせる", pl: "Systemowy")
        }
    }

    private var localeLabel: String {
        if env.preferences.localeCode != "system",
           let matched = AppUILocale.match(env.preferences.localeCode)
        {
            return matched.displayName
        }
        return env.preferences.t("跟随系统", en: "System", ja: "システムに合わせる", pl: "Systemowy")
    }

    private func generalSettingsSection<Content: View>(
        title: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title)
                .font(.system(size: 12, weight: .semibold))
                .foregroundStyle(AppTheme.secondary)
                .padding(.horizontal, 6)
                .padding(.bottom, 8)
            settingsMenuCard {
                content()
            }
        }
    }

    private func menuChoiceButton(
        title: String,
        selected: Bool,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            if selected {
                Label(title, systemImage: "checkmark")
            } else {
                Text(title)
            }
        }
    }

    private func generalMenuRow<MenuContent: View>(
        title: String,
        value: String,
        showTopBorder: Bool,
        @ViewBuilder menuContent: () -> MenuContent
    ) -> some View {
        Menu {
            menuContent()
        } label: {
            HStack(spacing: 12) {
                Text(title)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(AppTheme.title)
                    .frame(maxWidth: .infinity, alignment: .leading)
                HStack(spacing: 4) {
                    Text(value)
                        .font(.system(size: 14))
                        .foregroundStyle(AppTheme.secondary)
                        .lineLimit(1)
                    Image(systemName: "chevron.right")
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(AppTheme.muted)
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 13)
            .frame(minHeight: 54)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .overlay(alignment: .top) {
            if showTopBorder {
                Rectangle().fill(AppTheme.cardBorder).frame(height: 1)
                    .padding(.leading, 16)
            }
        }
    }

    private func generalToggleRow(
        title: String,
        subtitle: String? = nil,
        accessibilityLabel: String,
        isOn: Binding<Bool>,
        showTopBorder: Bool
    ) -> some View {
        HStack(alignment: .center, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(AppTheme.title)
                if let subtitle {
                    Text(subtitle)
                        .font(.system(size: 12))
                        .foregroundStyle(AppTheme.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            Toggle("", isOn: isOn)
                .labelsHidden()
                .tint(AppTheme.switchTint)
                .accessibilityLabel(accessibilityLabel)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 13)
        .frame(minHeight: 58)
        .overlay(alignment: .top) {
            if showTopBorder {
                Rectangle().fill(AppTheme.cardBorder).frame(height: 1)
                    .padding(.leading, 16)
            }
        }
    }

    func settingsGroup<Content: View>(
        title: String,
        icon: String,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Image(systemName: icon)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(AppTheme.accentStrong)
                Text(title)
                    .font(.system(size: 14, weight: .heavy))
                    .foregroundStyle(AppTheme.title)
            }
            .padding(16)
            content()
        }
        .background(AppTheme.card)
        .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: 12, style: .continuous)
                .stroke(AppTheme.border, lineWidth: 1)
        )
    }
}
