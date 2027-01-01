import SwiftUI

private struct SystemInfoItem {
    let label: String
    let value: String
    var localOnly = false
}

extension SettingsView {
    var systemContent: some View {
        VStack(spacing: 16) {
            settingsGroup(title: env.preferences.t("系统信息", en: "System info", pl: "Informacje o systemie"), icon: "info.circle") {
                Button {
                    UIPasteboard.general.string = systemInfoText
                    copiedSystemInfo = true
                    DispatchQueue.main.asyncAfter(deadline: .now() + 1.8) { copiedSystemInfo = false }
                } label: {
                    HStack(spacing: 8) {
                        Image(systemName: copiedSystemInfo ? "checkmark.shield" : "doc.on.doc")
                        Text(copiedSystemInfo
                            ? env.preferences.t("已复制", en: "Copied", pl: "Skopiowano")
                            : env.preferences.t("复制信息", en: "Copy info", pl: "Kopiuj informacje"))
                            .font(.system(size: 14, weight: .bold))
                        Spacer()
                    }
                    .foregroundStyle(copiedSystemInfo ? AppTheme.accentStrong : AppTheme.title)
                    .padding(.horizontal, 16)
                    .frame(minHeight: 44)
                }
                .buttonStyle(.plain)
            }

            systemInfoGroup(
                title: env.preferences.t("云端实例", en: "Cloud instance", pl: "Instancja w chmurze"),
                description: env.preferences.t("当前连接实例的版本与部署环境。", en: "Version and deployment environment for the connected instance.", pl: "Wersja i środowisko wdrożenia połączonej instancji."),
                icon: "cloud",
                items: cloudSystemInfoItems,
                notice: clientAheadOfInstanceNotice
            )

            systemInfoGroup(
                title: env.preferences.t("当前客户端", en: "Current client", pl: "Bieżący klient"),
                description: env.preferences.t("这台设备上的 EdgeEver 应用与运行环境。", en: "The EdgeEver app and runtime environment on this device.", pl: "Aplikacja EdgeEver i środowisko uruchomieniowe na tym urządzeniu."),
                icon: "iphone",
                items: clientSystemInfoItems
            )

            systemInfoGroup(
                title: env.preferences.t("连接与同步", en: "Connection and sync", pl: "Połączenie i synchronizacja"),
                description: env.preferences.t("实例连接与本地同步队列状态。", en: "Connection and local sync queue status.", pl: "Stan połączenia i lokalnej kolejki synchronizacji."),
                icon: "arrow.triangle.2.circlepath",
                items: connectionSystemInfoItems
            )

            Button {
                Task { await env.runSyncCycle() }
            } label: {
                HStack {
                    Image(systemName: "arrow.clockwise")
                    Text(env.preferences.t("立即同步", en: "Sync now", pl: "Synchronizuj teraz"))
                        .font(.system(size: 14, weight: .bold))
                    if env.isSyncing { ProgressView() }
                }
                .frame(maxWidth: .infinity)
                .frame(minHeight: 44)
                .foregroundStyle(AppTheme.title)
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            }
            .buttonStyle(.plain)

            if let err = env.lastSyncError {
                Text(err)
                    .font(.system(size: 12, weight: .semibold))
                    .foregroundStyle(AppTheme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }

            SystemInfoLegalFooter()
        }
    }

    private var clientAheadOfInstanceNotice: String? {
        let clientVersion = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String
        guard let clientVersion, let instanceVersion, Self.isClient(clientVersion, aheadOfInstance: instanceVersion) else {
            return nil
        }
        if instanceHealth?.edition == "cloud" || env.session.session?.isCloudSession == true {
            return env.preferences.t(
                "当前客户端版本高于云端实例。EdgeEver 将自动完成服务端更新，请稍后再试。",
                en: "This client is newer than the connected EdgeEver instance. Server updates roll out automatically—please check back shortly.",
                pl: "Ten klient jest nowszy niż połączona instancja EdgeEver. Aktualizacje serwera są wdrażane automatycznie — sprawdź ponownie za chwilę."
            )
        }
        switch instanceHealth?.runtime {
        case "cloudflare-workers":
            return env.preferences.t(
                "当前客户端版本高于云端实例。可等待每天自动更新，或手动运行 Update deployed EdgeEver 工作流。",
                en: "This client is newer than the connected cloud instance. You can wait for the daily automatic instance update, or run the Update deployed EdgeEver workflow.",
                pl: "Ten klient jest nowszy niż połączona instancja w chmurze. Możesz poczekać na codzienną automatyczną aktualizację instancji lub uruchomić workflow Update deployed EdgeEver."
            )
        case "self-hosted-bun":
            return env.preferences.t(
                "当前客户端版本高于云端实例。可等待每天自动更新，或在安装目录执行 ./update.sh（默认 ~/edgeever）。",
                en: "This client is newer than the connected cloud instance. You can wait for the daily automatic instance update, or run ./update.sh in the install directory (default ~/edgeever).",
                pl: "Ten klient jest nowszy niż połączona instancja w chmurze. Możesz poczekać na codzienną automatyczną aktualizację instancji lub uruchomić ./update.sh w katalogu instalacji (domyślnie ~/edgeever)."
            )
        default:
            return env.preferences.t(
                "当前客户端版本高于云端实例。可等待每天自动更新，也可手动更新实例。",
                en: "This client is newer than the connected cloud instance. You can wait for the daily automatic instance update, or update the instance manually.",
                pl: "Ten klient jest nowszy niż połączona instancja w chmurze. Możesz poczekać na codzienną automatyczną aktualizację instancji lub zaktualizować ją ręcznie."
            )
        }
    }

    private static func isClient(_ clientVersion: String, aheadOfInstance instanceVersion: String) -> Bool {
        func core(_ value: String) -> [Int]? {
            let pattern = #"^v?(\d+)\.(\d+)\.(\d+)"#
            guard let regex = try? NSRegularExpression(pattern: pattern, options: .caseInsensitive) else { return nil }
            let range = NSRange(value.startIndex..., in: value)
            guard let match = regex.firstMatch(in: value, range: range) else { return nil }
            let numbers = (1...3).compactMap { index -> Int? in
                guard let part = Range(match.range(at: index), in: value) else { return nil }
                return Int(value[part])
            }
            return numbers.count == 3 ? numbers : nil
        }
        guard let client = core(clientVersion), let instance = core(instanceVersion) else { return false }
        for index in 0..<3 where client[index] != instance[index] {
            return client[index] > instance[index]
        }
        return false
    }

    private var currentClientDisplaySize: String {
        let scene = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.first
        let screen = scene?.screen ?? UIScreen.main
        let screenWidth = Int(screen.bounds.width.rounded())
        let screenHeight = Int(screen.bounds.height.rounded())
        guard screenWidth > 0, screenHeight > 0, screen.scale > 0 else {
            return env.preferences.t("未知", en: "Unknown", pl: "Nieznane")
        }
        let screenText = "\(screenWidth)×\(screenHeight)"
        let dpr = Self.formatDevicePixelRatio(screen.scale)
        return env.preferences.t(
            "\(screenText) @\(dpr)x",
            en: "\(screenText) @\(dpr)x",
            ja: "\(screenText) @\(dpr)x",
            pl: "\(screenText) @\(dpr)x"
        )
    }

    private static func formatDevicePixelRatio(_ value: CGFloat) -> String {
        let rounded = (value * 100).rounded() / 100
        if rounded == CGFloat(Int(rounded)) {
            return String(Int(rounded))
        }
        return String(format: "%g", Double(rounded))
    }

    private var currentDeviceModel: String {
        var info = utsname()
        uname(&info)
        let machine = withUnsafePointer(to: &info.machine) { pointer in
            pointer.withMemoryRebound(to: CChar.self, capacity: Int(_SYS_NAMELEN)) {
                String(cString: $0)
            }
        }
        let trimmed = machine.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? env.preferences.t("未知", en: "Unknown", pl: "Nieznane") : trimmed
    }

    private var clientSystemInfoItems: [SystemInfoItem] {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—"
        let build = Bundle.main.infoDictionary?["CFBundleVersion"] as? String ?? "—"
        let language = env.preferences.localeCode == "system"
            ? "\(env.preferences.resolvedLocale.identifier) (\(env.preferences.t("跟随系统", en: "Follow system", pl: "Zgodnie z systemem")))"
            : env.preferences.resolvedLocale.identifier
        return [
            SystemInfoItem(label: env.preferences.t("版本", en: "Version", pl: "Wersja"), value: "v\(version)"),
            SystemInfoItem(label: env.preferences.t("构建", en: "Build", pl: "Kompilacja"), value: build),
            SystemInfoItem(label: env.preferences.t("客户端", en: "Client", pl: "Klient"), value: env.preferences.t("移动应用", en: "Mobile app", pl: "Aplikacja mobilna")),
            SystemInfoItem(label: env.preferences.t("系统", en: "System", pl: "Systemowy"), value: "iOS"),
            SystemInfoItem(label: env.preferences.t("系统版本", en: "System version", pl: "Wersja systemu"), value: UIDevice.current.systemVersion),
            SystemInfoItem(
                label: env.preferences.t("设备型号", en: "Device model", ja: "機種", pl: "Model urządzenia"),
                value: currentDeviceModel
            ),
            SystemInfoItem(
                label: env.preferences.t("WebView 内核", en: "WebView engine", ja: "WebView エンジン", pl: "Silnik WebView"),
                value: "WKWebView (\(env.preferences.t("跟随系统", en: "Follow system", pl: "Zgodnie z systemem")))"
            ),
            SystemInfoItem(
                label: env.preferences.t("屏幕分辨率", en: "Screen resolution", ja: "画面解像度", pl: "Rozdzielczość ekranu"),
                value: currentClientDisplaySize
            ),
            SystemInfoItem(label: env.preferences.t("语言", en: "Language", pl: "Język"), value: language),
            SystemInfoItem(label: env.preferences.t("时区", en: "Time zone", pl: "Strefa czasowa"), value: TimeZone.current.identifier),
            SystemInfoItem(label: env.preferences.t("安装形态", en: "Mode", pl: "Tryb"), value: env.preferences.t("原生 SwiftUI 应用", en: "Native SwiftUI app", pl: "Natywna aplikacja SwiftUI")),
        ]
    }

    private var cloudSystemInfoItems: [SystemInfoItem] {
        var items: [SystemInfoItem] = []
        if let instanceURL = env.session.session?.baseUrl, !instanceURL.isEmpty {
            items.append(SystemInfoItem(
                label: env.preferences.t("实例地址", en: "Instance URL", ja: "インスタンス URL", pl: "Adres URL instancji"),
                value: instanceURL,
                localOnly: true
            ))
        }
        items.append(contentsOf: [
            SystemInfoItem(
                label: env.preferences.t("实例版本", en: "Instance version", pl: "Wersja instancji"),
                value: instanceVersion.map { "v\($0.replacingOccurrences(of: "^v", with: "", options: .regularExpression))" } ?? unknownSystemInfoValue
            ),
            SystemInfoItem(label: env.preferences.t("实例构建", en: "Instance build", pl: "Kompilacja instancji"), value: instanceHealth?.build ?? unknownSystemInfoValue),
            SystemInfoItem(
                label: env.preferences.t("实例部署时间", en: "Instance deployment time", ja: "インスタンスのデプロイ時刻", pl: "Czas wdrożenia instancji"),
                value: deploymentVersionTimeLabel(instanceHealth?.deploymentVersionCreatedAt)
            ),
            SystemInfoItem(label: env.preferences.t("数据库版本", en: "Database version", pl: "Wersja bazy danych"), value: instanceHealth?.migration ?? unknownSystemInfoValue),
            SystemInfoItem(label: env.preferences.t("数据库后端", en: "Database backend", pl: "Backend bazy danych"), value: databaseBackendLabel(instanceHealth?.storage?.database)),
            SystemInfoItem(label: env.preferences.t("新上传对象存储", en: "New upload object storage", pl: "Magazyn obiektów dla nowych przesyłanych plików"), value: objectStorageLabel(instanceHealth)),
        ])
        if instanceHealth?.objectStorageProvider == "s3" {
            items.append(SystemInfoItem(
                label: env.preferences.t("已有附件", en: "Existing attachments", pl: "Istniejące załączniki"),
                value: env.preferences.t("继续从原存储读取", en: "Read from original storage", pl: "Odczyt z pierwotnego magazynu")
            ))
        }
        items.append(SystemInfoItem(
            label: env.preferences.t("部署平台", en: "Deployment platform", pl: "Platforma wdrożenia"),
            value: deploymentPlatformLabel(instanceHealth?.runtime)
        ))
        if instanceHealth?.runtime == "self-hosted-bun" {
            items.append(SystemInfoItem(
                label: env.preferences.t("容器镜像来源", en: "Container image source", pl: "Źródło obrazu kontenera"),
                value: containerImageSourceLabel(instanceHealth?.containerImageSource)
            ))
        }
        return items
    }

    private var connectionSystemInfoItems: [SystemInfoItem] {
        let queueItems = env.session.dataScope.flatMap { try? env.outbox.listItems(scope: $0) } ?? []
        let pending = queueItems.filter { $0.status == .pending || $0.status == .syncing }.count
        let failed = queueItems.filter { $0.status == .error || $0.status == .conflict }.count
        let connection = instanceHealth != nil
            ? env.preferences.t("连接正常", en: "Connected", pl: "Połączono")
            : instanceDiagnosticsFailed
                ? env.preferences.t("连接失败", en: "Connection failed", pl: "Błąd połączenia")
                : env.preferences.t("正在检查", en: "Checking", pl: "Sprawdzanie")
        return [
            SystemInfoItem(label: env.preferences.t("实例连接", en: "Instance connection", pl: "Połączenie z instancją"), value: connection),
            SystemInfoItem(
                label: env.preferences.t("健康检查耗时", en: "Health check time", ja: "ヘルスチェック時間", pl: "Czas sprawdzenia stanu"),
                value: instanceLatencyMilliseconds.map { "\($0) ms" } ?? unknownSystemInfoValue
            ),
            SystemInfoItem(label: env.preferences.t("待同步", en: "Pending sync", pl: "Oczekuje na synchronizację"), value: String(pending)),
            SystemInfoItem(label: env.preferences.t("失败或冲突", en: "Failed or conflicted", pl: "Błędy lub konflikty"), value: String(failed)),
        ]
    }

    private var unknownSystemInfoValue: String {
        env.preferences.t("未知", en: "Unknown", pl: "Nieznane")
    }

    private func deploymentVersionTimeLabel(_ timestamp: String?) -> String {
        guard let timestamp else { return unknownSystemInfoValue }
        let parser = ISO8601DateFormatter()
        parser.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let parsed = parser.date(from: timestamp) ?? ISO8601DateFormatter().date(from: timestamp)
        guard let parsed else { return unknownSystemInfoValue }
        let formatter = DateFormatter()
        formatter.dateStyle = .medium
        formatter.timeStyle = .short
        return formatter.string(from: parsed)
    }

    private func databaseBackendLabel(_ backend: String?) -> String {
        switch backend {
        case "d1": return "D1"
        case "sqlite": return "SQLite"
        case let value?: return value
        case nil: return unknownSystemInfoValue
        }
    }

    private func objectStorageLabel(_ health: InstanceHealth?) -> String {
        if health?.objectStorageProvider == "s3" {
            return env.preferences.t("第三方 S3 兼容 OSS", en: "Third-party S3-compatible OSS", pl: "Zewnętrzny magazyn OSS zgodny z S3")
        }
        guard health?.objectStorageProvider == "builtin" else { return unknownSystemInfoValue }
        switch health?.storage?.resources {
        case "r2": return env.preferences.t("内置 R2", en: "Built-in R2", pl: "Wbudowany R2")
        case "filesystem": return env.preferences.t("本地文件系统", en: "Local filesystem", pl: "Lokalny system plików")
        case "s3": return env.preferences.t("实例内置 S3 兼容存储", en: "Instance-provided S3-compatible storage", pl: "Magazyn zgodny z S3 dostarczany przez instancję")
        default: return unknownSystemInfoValue
        }
    }

    private func deploymentPlatformLabel(_ runtime: String?) -> String {
        switch runtime {
        case "cloudflare-workers": return "Cloudflare"
        case "self-hosted-bun": return "Docker"
        default: return unknownSystemInfoValue
        }
    }

    private func containerImageSourceLabel(_ source: String?) -> String {
        switch source {
        case "official-ghcr": return "GitHub Container Registry (GHCR)"
        case "custom": return env.preferences.t("自定义镜像", en: "Custom image", pl: "Własny obraz")
        default: return unknownSystemInfoValue
        }
    }

    private var systemInfoText: String {
        systemInfoText(includeLocalOnly: true)
    }

    private func systemInfoText(includeLocalOnly: Bool) -> String {
        let keep: (SystemInfoItem) -> Bool = includeLocalOnly ? { _ in true } : { !$0.localOnly }
        return [
            systemInfoTextSection(env.preferences.t("云端实例", en: "Cloud instance", pl: "Instancja w chmurze"), items: cloudSystemInfoItems.filter(keep)),
            systemInfoTextSection(env.preferences.t("当前客户端", en: "Current client", pl: "Bieżący klient"), items: clientSystemInfoItems.filter(keep)),
            systemInfoTextSection(env.preferences.t("连接与同步", en: "Connection and sync", pl: "Połączenie i synchronizacja"), items: connectionSystemInfoItems.filter(keep)),
        ].joined(separator: "\n\n")
    }

    private func systemInfoTextSection(_ title: String, items: [SystemInfoItem]) -> String {
        ([title] + items.map { "\($0.label): \($0.value)" }).joined(separator: "\n")
    }

    func loadInstanceDiagnostics() async {
        guard env.session.isSignedIn else {
            instanceDiagnosticsFailed = true
            return
        }
        instanceDiagnosticsFailed = false
        let startedAt = Date()
        do {
            async let health = env.session.client.getInstanceHealth()
            async let release = env.session.client.getInstanceRelease()
            let (resolvedHealth, resolvedRelease) = try await (health, release)
            instanceHealth = resolvedHealth
            instanceVersion = resolvedRelease.version
            instanceLatencyMilliseconds = max(0, Int(Date().timeIntervalSince(startedAt) * 1_000))
        } catch {
            instanceHealth = nil
            instanceVersion = nil
            instanceLatencyMilliseconds = nil
            instanceDiagnosticsFailed = true
        }
    }

    var feedbackURL: URL? {
        let heading = env.preferences.t("反馈内容", en: "Feedback")
        let prompt = env.preferences.t(
            "请描述遇到的问题、复现步骤，或你希望增加的功能。",
            en: "Describe the problem, steps to reproduce it, or the feature you would like to see."
        )
        let privacy = env.preferences.t(
            "GitHub Issue 公开可见，请勿提交密码、Token、实例地址或私人笔记内容。",
            en: "GitHub Issues are public. Do not include passwords, tokens, instance URLs, or private note content."
        )
        let infoHeading = env.preferences.t("系统信息", en: "System information")
        let notice = env.preferences.t(
            "以下信息由 EdgeEver 自动生成，可帮助定位问题。",
            en: "The following information was generated by EdgeEver to help diagnose the issue."
        )
        let info = systemInfoText(includeLocalOnly: false)
        let body = """
        ## \(heading)

        \(prompt)

        > \(privacy)

        ## \(infoHeading)

        \(notice)

        ```text
        \(info)
        ```
        """
        var components = URLComponents(string: "https://github.com/tianma-if/edgeever/issues/new")
        components?.queryItems = [
            URLQueryItem(name: "title", value: env.preferences.t("[反馈] ", en: "[Feedback] ")),
            URLQueryItem(name: "body", value: body),
            URLQueryItem(name: "system-info", value: info),
            URLQueryItem(name: "client", value: "iOS"),
        ]
        return components?.url
    }

    private func systemInfoGroup(
        title: String,
        description: String,
        icon: String,
        items: [SystemInfoItem],
        notice: String? = nil
    ) -> some View {
        settingsGroup(title: title, icon: icon) {
            Text(description)
                .font(.system(size: 12))
                .foregroundStyle(AppTheme.secondary)
                .fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 16)
                .padding(.bottom, 12)

            if let notice {
                HStack(alignment: .top, spacing: 8) {
                    Image(systemName: "info.circle")
                        .font(.system(size: 11, weight: .semibold))
                    Text(notice)
                        .font(.system(size: 11))
                        .fixedSize(horizontal: false, vertical: true)
                }
                .foregroundStyle(AppTheme.secondary)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 16)
                .padding(.bottom, 12)
            }

            ForEach(Array(items.enumerated()), id: \.offset) { _, item in
                infoRow(item.label, item.value, showBorder: true)
            }
        }
    }

    private func infoRow(_ title: String, _ value: String, showBorder: Bool) -> some View {
        HStack(alignment: .top) {
            Text(title)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(AppTheme.secondary)
            Spacer()
            Text(value)
                .font(.system(size: 13, weight: .semibold))
                .foregroundStyle(AppTheme.title)
                .multilineTextAlignment(.trailing)
                .textSelection(.enabled)
        }
        .padding(16)
        .overlay(alignment: .top) {
            if showBorder {
                Rectangle().fill(AppTheme.cardBorder).frame(height: 1)
            }
        }
    }
}

private struct SystemInfoLegalFooter: View {
    @Environment(AppEnvironment.self) private var env
    @State private var showLegalNotice = false

    private var trademarkURLString: String {
        env.preferences.resolvedLocale.identifier.lowercased().hasPrefix("zh")
            ? "https://github.com/tianma-if/edgeever/blob/main/TRADEMARK.zh-CN.md"
            : "https://github.com/tianma-if/edgeever/blob/main/TRADEMARK.md"
    }

    var body: some View {
        HStack(spacing: 6) {
            Text("Copyright © 2026 EdgeEver Contributors")
                .foregroundStyle(AppTheme.muted)
            Text("·")
                .foregroundStyle(AppTheme.muted)
            Button("AGPL-3.0") {
                showLegalNotice = true
            }
            .buttonStyle(.plain)
            .foregroundStyle(AppTheme.secondary)
            Text("·")
                .foregroundStyle(AppTheme.muted)
            if let sourceURL = URL(string: "https://github.com/tianma-if/edgeever") {
                Link(env.preferences.t(
                    "获取源代码",
                    en: "Source Code",
                    ja: "ソースコード",
                    pl: "Kod źródłowy"
                ), destination: sourceURL)
                .foregroundStyle(AppTheme.secondary)
            }
        }
        .font(.system(size: 11))
        .frame(maxWidth: .infinity)
        .padding(.top, 4)
        .sheet(isPresented: $showLegalNotice) {
            NavigationStack {
                ScrollView {
                    VStack(alignment: .leading, spacing: 12) {
                        Text("Copyright © 2026 EdgeEver Contributors")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(AppTheme.title)

                        Text(env.preferences.t(
                            "本软件依据 GNU Affero General Public License v3.0（AGPL-3.0）发布，按原样提供，不附带任何担保；你可以依据该许可协议的条件使用、修改并再分发本软件。",
                            en: "Licensed under the GNU Affero General Public License v3.0 (AGPL-3.0) with ABSOLUTELY NO WARRANTY. You may use, modify, and redistribute this software under the terms of the AGPL-3.0.",
                            ja: "本ソフトウェアは GNU Affero General Public License v3.0（AGPL-3.0）のもとで無保証にて提供されます。AGPL-3.0 の条件に従い、使用・改変・再配布できます。",
                            pl: "To oprogramowanie jest udostępniane na licencji GNU Affero General Public License v3.0 (AGPL-3.0) BEZ ŻADNEJ GWARANCJI. Możesz z niego korzystać, modyfikować je i rozpowszechniać na warunkach AGPL-3.0."
                        ))
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.secondary)

                        Text(env.preferences.t(
                            "通过网络对外提供修改版服务时，运营者须依据 AGPL-3.0 第 13 条向所有用户免费提供对应的完整源代码。",
                            en: "Under AGPL-3.0 Section 13, anyone operating a modified version over a network must offer its complete corresponding source code to users at no charge.",
                            ja: "AGPL-3.0 第 13 条により、改変版をネットワーク経由で提供する運営者は、すべての利用者へ対応する完全なソースコードを無償で提供する必要があります。",
                            pl: "Zgodnie z sekcją 13 licencji AGPL-3.0 każdy operator udostępniający zmodyfikowaną wersję przez sieć musi bezpłatnie udostępnić użytkownikom pełny odpowiadający kod źródłowy."
                        ))
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.muted)

                        Divider()

                        VStack(alignment: .leading, spacing: 10) {
                            if let licenseURL = URL(string: "https://github.com/tianma-if/edgeever/blob/main/LICENSE") {
                                Link(env.preferences.t(
                                    "查看 AGPL-3.0 协议",
                                    en: "View AGPL-3.0 License",
                                    ja: "AGPL-3.0 ライセンスを見る",
                                    pl: "Zobacz licencję AGPL-3.0"
                                ), destination: licenseURL)
                            }
                            if let sourceURL = URL(string: "https://github.com/tianma-if/edgeever") {
                                Link(env.preferences.t(
                                    "获取源代码",
                                    en: "Source Code",
                                    ja: "ソースコード",
                                    pl: "Kod źródłowy"
                                ), destination: sourceURL)
                            }
                            if let trademarkURL = URL(string: trademarkURLString) {
                                Link(env.preferences.t(
                                    "商标与品牌规范",
                                    en: "Trademark Policy",
                                    ja: "商標・ブランドガイドライン",
                                    pl: "Polityka znaków towarowych"
                                ), destination: trademarkURL)
                            }
                        }
                        .font(.system(size: 13, weight: .semibold))
                        .foregroundStyle(AppTheme.title)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(20)
                }
                .navigationTitle(env.preferences.t(
                    "开源许可与法律声明",
                    en: "Open-source license & legal notice",
                    ja: "オープンソースライセンスと法的通知",
                    pl: "Licencja open source i nota prawna"
                ))
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .topBarTrailing) {
                        Button(env.preferences.t("完成", en: "Done", ja: "完了", pl: "Gotowe")) {
                            showLegalNotice = false
                        }
                    }
                }
            }
            .presentationDetents([.medium])
            .preferredColorScheme(env.preferences.colorScheme)
        }
    }
}
