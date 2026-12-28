import SwiftUI

/// Android `WorkspaceSettingsView` parity: full-height “我的” content above the shared bottom navigation.
struct SettingsView: View {
    @Environment(AppEnvironment.self) var env
    @Environment(\.colorScheme) private var colorScheme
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
    @State private var showLocalePicker = false
    @State private var cloudAccountEmail: String?
    @State var copiedSystemInfo = false
    @State var instanceHealth: InstanceHealth?
    @State var instanceVersion: String?
    @State var instanceLatencyMilliseconds: Int?
    @State var instanceDiagnosticsFailed = false

    private var title: String {
        switch tab {
        case .general: return env.preferences.t("常规设置", en: "General", pl: "Ogólne")
        case .account: return env.preferences.t("登录设置", en: "Account", pl: "Konto")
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
        .onChange(of: env.session.session?.token) { _, _ in
            cloudAccountEmail = nil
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

    private var rootMenu: some View {
        VStack(spacing: 16) {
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
                    title: env.preferences.t("登录设置", en: "Account", pl: "Konto"),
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
        VStack(spacing: 16) {
            settingsGroup(
                title: env.preferences.t("偏好设置", en: "Preferences", pl: "Preferencje"),
                icon: "photo"
            ) {
                preferenceBlock(
                    title: env.preferences.t("界面语言", en: "Language", pl: "Język"),
                    description: env.preferences.t("切换产品界面的显示语言。", en: "Switch the product UI language.", pl: "Zmień język interfejsu aplikacji.")
                ) {
                    Menu {
                        Button(env.preferences.t("跟随系统", en: "System", ja: "システムに合わせる", pl: "Systemowy")) {
                            env.preferences.localeCode = "system"
                        }
                        ForEach(AppUILanguage.allCases, id: \.self) { language in
                            Button(language.displayName) {
                                env.preferences.localeCode = language.rawValue
                            }
                        }
                    } label: {
                        HStack {
                            Text(localeLabel)
                                .font(.system(size: 14))
                                .foregroundStyle(AppTheme.title)
                            Spacer()
                            Image(systemName: "chevron.down")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(AppTheme.secondary)
                        }
                        .padding(.horizontal, 12)
                        .frame(minHeight: 40)
                        .background(AppTheme.card)
                        .clipShape(RoundedRectangle(cornerRadius: 8))
                        .overlay(
                            RoundedRectangle(cornerRadius: 8).stroke(AppTheme.border, lineWidth: 1)
                        )
                    }
                }

                preferenceBlock(
                    title: env.preferences.t("压缩笔记内图片", en: "Compress note images", pl: "Kompresuj obrazy w notatkach"),
                    description: env.preferences.t(
                        "上传前在本地压缩大图以节省空间，自动保护长截图宽度并跳过小图与动图；关闭可始终保留原图。",
                        en: "Compress large images locally before upload while preserving long-screenshot width and skipping small or animated images. Turn off to always keep originals.",
                        ja: "アップロード前に大きな画像を端末内で圧縮して容量を節約します（縦長スクショの幅を保ち、小さい画像やアニメーションは除外）。オフにすると常に元画像を保持します。",
                        pl: "Kompresuj duże obrazy lokalnie przed przesłaniem, zachowując szerokość długich zrzutów ekranu i pomijając małe lub animowane obrazy. Wyłącz, aby zawsze zachowywać oryginały."
                    ),
                    showTopBorder: true
                ) {
                    Toggle("", isOn: Bindable(env.preferences).useCompression)
                        .labelsHidden()
                        .tint(AppTheme.accent)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }

                preferenceBlock(
                    title: env.preferences.t("父笔记本中显示子笔记本笔记", en: "Show notes from sub-notebooks", ja: "サブノートブックのノートを表示", pl: "Pokazuj notatki z podnotatników"),
                    showTopBorder: true
                ) {
                    Toggle("", isOn: Bindable(env.preferences).showDescendantNotes)
                        .labelsHidden()
                        .tint(AppTheme.accent)
                        .accessibilityLabel(env.preferences.t(
                            "是否在父笔记本中显示子笔记本中的笔记",
                            en: "Show notes from sub-notebooks in parent notebooks",
                            ja: "親ノートブックにサブノートブックのノートを表示する",
                            pl: "Pokazuj notatki z podnotatników w notatnikach nadrzędnych"
                        ))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }

                preferenceBlock(
                    title: env.preferences.t(
                        "点击正文直接进入编辑",
                        en: "Tap body to edit",
                        ja: "本文タップで編集を開始",
                        pl: "Dotknij treści, aby edytować"
                    ),
                    description: env.preferences.t(
                        "开启后，在阅读页点击正文空白或文字位置即可直接在点击处落光标编辑；关闭时仍需双击正文或点击右下角编辑按钮。",
                        en: "When enabled, tapping text or body space in read view enters edit mode at that position. When off, double-tap the body or tap the edit button.",
                        ja: "オンにすると、閲覧中に本文の文字や余白をタップした位置へカーソルを置いてすぐ編集できます。オフの場合はダブルタップまたは編集ボタンで編集に入ります。",
                        pl: "Po włączeniu dotknięcie tekstu lub treści w widoku czytania otwiera edycję w dotkniętym miejscu. Gdy wyłączone, użyj podwójnego dotknięcia lub przycisku edycji."
                    ),
                    showTopBorder: true
                ) {
                    Toggle("", isOn: Bindable(env.preferences).tapBodyToEdit)
                        .labelsHidden()
                        .tint(AppTheme.accent)
                        .accessibilityLabel(env.preferences.t(
                            "是否在阅读页点击正文直接进入编辑",
                            en: "Tap note body in read view to start editing",
                            ja: "閲覧中に本文をタップしてすぐ編集を開始する",
                            pl: "Dotknij treści notatki w widoku czytania, aby rozpocząć edycję"
                        ))
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                // List density lives in list-options sheet (Android NotesActionsModal), not here.
            }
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
                        .fill(AppTheme.searchFill)
                        .frame(width: 48, height: 48)
                        .overlay(
                            Circle()
                                .stroke(AppTheme.border, lineWidth: 0.5)
                        )
                    if let initials = accountInitials {
                        Text(initials)
                            .font(.system(size: 16, weight: .bold))
                            .foregroundStyle(AppTheme.meta)
                    } else {
                        Image(systemName: "person")
                            .font(.system(size: 19, weight: .semibold))
                            .foregroundStyle(AppTheme.meta)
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
                CloudAccountSettingsPanel(onAccountEmailResolved: { cloudAccountEmail = $0 }) {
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

    private var localeLabel: String {
        if env.preferences.localeCode != "system",
           let matched = AppUILocale.match(env.preferences.localeCode)
        {
            return matched.displayName
        }
        return env.preferences.t("跟随系统", en: "System", ja: "システムに合わせる", pl: "Systemowy")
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

    private func preferenceBlock<Content: View>(
        title: String,
        description: String? = nil,
        showTopBorder: Bool = false,
        @ViewBuilder content: () -> Content
    ) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            VStack(alignment: .leading, spacing: 4) {
                Text(title)
                    .font(.system(size: 14, weight: .bold))
                    .foregroundStyle(AppTheme.title)
                if let description {
                    Text(description)
                        .font(.system(size: 12))
                        .foregroundStyle(AppTheme.secondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            content()
        }
        .padding(16)
        .frame(maxWidth: .infinity, alignment: .leading)
        .overlay(alignment: .top) {
            if showTopBorder {
                Rectangle().fill(AppTheme.cardBorder).frame(height: 1)
            }
        }
    }
}
