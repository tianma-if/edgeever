import SwiftUI

/// Cloud account settings for managed EdgeEver Cloud workspaces on iOS.
/// App Store 3.1.1 & 5.1.1(v) compliant: no pricing/external payment links; includes in-app account deletion.
struct CloudAccountSettingsPanel: View {
    @Environment(AppEnvironment.self) private var env
    let onAccountEmailResolved: ((String?) -> Void)?
    let onSignOut: () -> Void

    @State private var status: CloudAccountStatus?
    @State private var isLoading = false
    @State private var loadError: String?

    @State private var identityFeedback: (isError: Bool, text: String)?
    @State private var unlinkingProvider: CloudOAuthProvider?
    @State private var pendingUnlinkProvider: CloudOAuthProvider?

    @State private var securityError: String?
    @State private var revokingAll = false
    @State private var showRevokeConfirm = false

    @State private var showDeleteSheet = false
    @State private var confirmEmail = ""
    @State private var deleting = false
    @State private var deleteError: String?

    private var resolvedEmail: String {
        if let email = status?.account.email.trimmingCharacters(in: .whitespacesAndNewlines), !email.isEmpty {
            return email
        }
        if let username = env.session.session?.user?.username, username.contains("@") {
            return username.trimmingCharacters(in: .whitespacesAndNewlines)
        }
        return ""
    }

    private var linkedIdentities: [CloudLinkedIdentity] {
        status?.account.identities ?? []
    }

    private var canUnlink: Bool {
        linkedIdentities.count > 1
    }

    private var emailMatches: Bool {
        !resolvedEmail.isEmpty
            && confirmEmail.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() == resolvedEmail.lowercased()
    }

    var body: some View {
        VStack(spacing: 20) {
            workspaceStatusSection
            identitiesSection
            securitySection
        }
        .task {
            await loadStatus()
        }
        .alert(
            pendingUnlinkProvider.map {
                env.preferences.t(
                    "解绑 \($0.displayName)？",
                    en: "Unlink \($0.displayName)?",
                    ja: "\($0.displayName) の連携を解除しますか？",
                    pl: "Odłączyć \($0.displayName)?"
                )
            } ?? "",
            isPresented: Binding(
                get: { pendingUnlinkProvider != nil },
                set: { if !$0 { pendingUnlinkProvider = nil } }
            )
        ) {
            Button(env.preferences.t("取消", en: "Cancel", ja: "キャンセル", pl: "Anuluj"), role: .cancel) {
                pendingUnlinkProvider = nil
            }
            if let provider = pendingUnlinkProvider {
                Button(env.preferences.t("解绑", en: "Unlink", ja: "連携解除", pl: "Odłącz"), role: .destructive) {
                    pendingUnlinkProvider = nil
                    Task { await performUnlink(provider) }
                }
            }
        } message: {
            if let provider = pendingUnlinkProvider {
                Text(env.preferences.t(
                    "解绑后将无法使用该 \(provider.displayName) 账号直接登录，其他已关联方式不受影响。",
                    en: "You will no longer sign in with \(provider.displayName). Your other linked methods remain active.",
                    ja: "解除後は \(provider.displayName) で直接サインインできなくなります。他の連携済みログイン方法は引き続き利用できます。",
                    pl: "Nie będzie już można logować się przez \(provider.displayName), ale pozostałe połączone metody nadal będą działać."
                ))
            }
        }
        .alert(
            env.preferences.t(
                "确认让所有设备退出登录？",
                en: "Sign out all devices?",
                ja: "すべての端末からサインアウトしますか？",
                pl: "Wylogować wszystkie urządzenia?"
            ),
            isPresented: $showRevokeConfirm
        ) {
            Button(env.preferences.t("取消", en: "Cancel", ja: "キャンセル", pl: "Anuluj"), role: .cancel) {}
            Button(
                env.preferences.t("确认全部下线", en: "Sign out all devices", ja: "すべてサインアウト", pl: "Wyloguj wszystkie"),
                role: .destructive
            ) {
                Task { await performRevokeAll() }
            }
        } message: {
            Text(env.preferences.t(
                "所有设备上的云端会话将立即失效，当前设备也会返回登录页。",
                en: "All active cloud sessions on every device will be revoked immediately, including this one.",
                ja: "すべての端末のクラウドセッションが直ちに無効になり、この端末もログイン画面に戻ります。",
                pl: "Wszystkie aktywne sesje w chmurze na każdym urządzeniu zostaną natychmiast unieważnione."
            ))
        }
        .sheet(isPresented: $showDeleteSheet) {
            deleteAccountSheet
        }
    }

    // MARK: - Workspace Plan Status & Storage Quota (App Store 3.1.1 Informational Only)

    private static func formatISODatePrefix(_ iso: String?) -> String? {
        guard let trimmed = iso?.trimmingCharacters(in: .whitespacesAndNewlines),
              trimmed.count >= 10
        else { return nil }
        return String(trimmed.prefix(10))
    }

    private static func computeDaysRemaining(from iso: String?) -> Int? {
        guard let trimmed = iso?.trimmingCharacters(in: .whitespacesAndNewlines),
              !trimmed.isEmpty
        else { return nil }
        let formatter = ISO8601DateFormatter()
        formatter.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let date = formatter.date(from: trimmed) ?? ISO8601DateFormatter().date(from: trimmed)
        guard let date else { return nil }
        let seconds = date.timeIntervalSinceNow
        return max(0, Int(ceil(seconds / 86_400.0)))
    }

    private var workspacePlanSummary: (badge: String, detail: String?, isAlert: Bool) {
        let tenant = status?.tenant
        let sub = status?.subscription
        let session = env.session.session
        let effective = (tenant?.effectiveStatus ?? tenant?.status)?.lowercased()
        let isReadOnly = tenant?.readOnly == true || session?.readOnly == true || effective == "readonly_export"

        if effective == "suspended" {
            return (
                badge: env.preferences.t("已暂停", en: "Paused", ja: "一時停止中", pl: "Wstrzymano"),
                detail: env.preferences.t(
                    "工作区在线同步已暂停，请查收注册邮箱通知。",
                    en: "Online sync is paused. Check notifications sent to your registered email.",
                    ja: "オンライン同期は一時停止中です。登録メールアドレス宛の通知をご確認ください。",
                    pl: "Synchronizacja online jest wstrzymana. Sprawdź powiadomienia e-mail."
                ),
                isAlert: true
            )
        }

        if isReadOnly {
            let dateStr = Self.formatISODatePrefix(tenant?.readonlyEndsAt)
            let detail: String
            if let dateStr {
                detail = env.preferences.t(
                    "只读导出模式（至 \(dateStr)），暂不可编辑或上传。",
                    en: "Read-only export mode (until \(dateStr)). Editing and uploads are paused.",
                    ja: "読み取り専用モード（\(dateStr) まで）。編集とアップロードは停止中です。",
                    pl: "Tryb tylko do odczytu (do \(dateStr)). Edycja i przesyłanie są wstrzymane."
                )
            } else {
                detail = env.preferences.t(
                    "当前工作区处于只读导出模式，暂不可编辑或上传。",
                    en: "This workspace is in read-only export mode. Editing and uploads are paused.",
                    ja: "このワークスペースは読み取り専用モードです。編集とアップロードは停止中です。",
                    pl: "Ta przestrzeń robocza jest w trybie tylko do odczytu."
                )
            }
            return (
                badge: env.preferences.t("只读模式", en: "Read-only", ja: "読み取り専用", pl: "Tylko do odczytu"),
                detail: detail,
                isAlert: true
            )
        }

        if effective == "grace_period" {
            let dateStr = Self.formatISODatePrefix(tenant?.gracePeriodEndsAt)
            let detail = dateStr.map {
                env.preferences.t(
                    "宽限期至 \($0)",
                    en: "Grace period until \($0)",
                    ja: "猶予期間：\($0) まで",
                    pl: "Okres karencji do \($0)"
                )
            }
            return (
                badge: env.preferences.t("宽限期", en: "Grace period", ja: "猶予期間", pl: "Okres karencji"),
                detail: detail,
                isAlert: true
            )
        }

        let isTrialing = tenant?.isTrialing ?? session?.cloud?.isTrial ?? false
        if isTrialing {
            let trialEndsAt = tenant?.trialEndsAt ?? session?.cloud?.trialEndsAt
            let dateStr = Self.formatISODatePrefix(trialEndsAt)
            let days = tenant?.trialDaysRemaining ?? Self.computeDaysRemaining(from: trialEndsAt)
            let detail: String?
            if let days, let dateStr {
                detail = env.preferences.t(
                    "剩余 \(days) 天 · 至 \(dateStr)",
                    en: "\(days) days left · Ends \(dateStr)",
                    ja: "残り \(days) 日・\(dateStr) まで",
                    pl: "Pozostało \(days) dni · Do \(dateStr)"
                )
            } else if let dateStr {
                detail = env.preferences.t(
                    "试用期至 \(dateStr)",
                    en: "Trial ends \(dateStr)",
                    ja: "トライアル期限：\(dateStr)",
                    pl: "Okres próbny do \(dateStr)"
                )
            } else if let days {
                detail = env.preferences.t(
                    "剩余 \(days) 天",
                    en: "\(days) days left",
                    ja: "残り \(days) 日",
                    pl: "Pozostało \(days) dni"
                )
            } else {
                detail = nil
            }
            return (
                badge: env.preferences.t("免费试用", en: "Free trial", ja: "無料トライアル", pl: "Okres próbny"),
                detail: detail,
                isAlert: (days ?? 99) <= 7
            )
        }

        let planCode = (tenant?.planCode ?? session?.cloud?.planCode)?.lowercased()
        let badge: String
        if planCode == "ultra" {
            badge = "Ultra"
        } else if planCode == "pro" {
            badge = "Pro"
        } else {
            badge = "EdgeEver Cloud"
        }

        let periodDate = Self.formatISODatePrefix(sub?.currentPeriodEnd)
        let daysLeft = sub?.daysRemaining
        let detail: String?
        if let periodDate {
            if let daysLeft, daysLeft <= 30 {
                detail = env.preferences.t(
                    "有效期至 \(periodDate)（剩余 \(daysLeft) 天）",
                    en: "Valid until \(periodDate) (\(daysLeft) days left)",
                    ja: "有効期限：\(periodDate)（残り \(daysLeft) 日）",
                    pl: "Ważny do \(periodDate) (pozostało \(daysLeft) dni)"
                )
            } else {
                detail = env.preferences.t(
                    "有效期至 \(periodDate)",
                    en: "Valid until \(periodDate)",
                    ja: "有効期限：\(periodDate)",
                    pl: "Ważny do \(periodDate)"
                )
            }
        } else {
            detail = nil
        }

        return (badge: badge, detail: detail, isAlert: false)
    }

    private var planManagementFootnote: String {
        if !resolvedEmail.isEmpty {
            return env.preferences.t(
                "此应用暂不支持管理云端方案。工作区状态变更通知会发送至注册邮箱（\(resolvedEmail)），请留意查收邮件。",
                en: "Cloud plan management is not available in this app. Workspace status notices are sent to your registered email (\(resolvedEmail)).",
                ja: "このアプリではクラウドプランの管理に対応していません。ワークスペースの状態通知は登録メールアドレス（\(resolvedEmail)）宛に送信されます。",
                pl: "Zarządzanie planem w chmurze nie jest dostępne w tej aplikacji. Powiadomienia o statusie są wysyłane na adres \(resolvedEmail)."
            )
        }
        return env.preferences.t(
            "此应用暂不支持管理云端方案。工作区状态变更通知会发送至你的注册邮箱，请留意查收邮件。",
            en: "Cloud plan management is not available in this app. Workspace status notices are sent to your registered email.",
            ja: "このアプリではクラウドプランの管理に対応していません。ワークスペースの状態通知は登録メールアドレス宛に送信されます。",
            pl: "Zarządzanie planem w chmurze nie jest dostępne w tej aplikacji. Powiadomienia o statusie są wysyłane na zarejestrowany adres e-mail."
        )
    }

    @ViewBuilder
    private var workspaceStatusSection: some View {
        let quota = status?.tenant?.storageQuotaBytes ?? env.session.session?.storageQuotaBytes
        let used = max(0, status?.tenant?.storageUsedBytes ?? env.session.session?.storageUsedBytes ?? 0)
        let summary = workspacePlanSummary

        VStack(alignment: .leading, spacing: 0) {
            sectionEyebrow(env.preferences.t("云端工作区", en: "Cloud workspace", ja: "クラウドワークスペース", pl: "Przestrzeń w chmurze"))
            VStack(spacing: 0) {
                HStack(alignment: .center, spacing: 12) {
                    VStack(alignment: .leading, spacing: 3) {
                        Text(env.preferences.t("当前方案", en: "Current plan", ja: "現在のプラン", pl: "Aktualny plan"))
                            .font(.system(size: 14, weight: .semibold))
                            .foregroundStyle(AppTheme.title)
                        if let detail = summary.detail {
                            Text(detail)
                                .font(.system(size: 12))
                                .foregroundStyle(summary.isAlert ? AppTheme.danger : AppTheme.secondary)
                        }
                    }
                    Spacer(minLength: 8)
                    Text(summary.badge)
                        .font(.system(size: 12, weight: .semibold))
                        .foregroundStyle(summary.isAlert ? AppTheme.danger : AppTheme.meta)
                        .padding(.horizontal, 10)
                        .padding(.vertical, 5)
                        .background(summary.isAlert ? AppTheme.danger.opacity(0.10) : AppTheme.searchFill)
                        .clipShape(Capsule())
                }
                .padding(.horizontal, 16)
                .padding(.vertical, 14)

                if let quota, quota > 0 {
                    let pct = min(100, Int((Double(used) / Double(quota) * 100.0).rounded()))
                    Divider()
                        .padding(.leading, 16)
                    VStack(alignment: .leading, spacing: 8) {
                        HStack {
                            Text(env.preferences.t("云端存储空间", en: "Cloud storage", ja: "クラウドストレージ", pl: "Przestrzeń w chmurze"))
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(AppTheme.secondary)
                            Spacer()
                            Text("\(Self.formatBytes(used)) / \(Self.formatBytes(quota)) (\(pct)%)")
                                .font(.system(size: 12, weight: .semibold))
                                .foregroundStyle(pct >= 100 ? AppTheme.danger : AppTheme.title)
                        }
                        GeometryReader { geo in
                            ZStack(alignment: .leading) {
                                Capsule()
                                    .fill(AppTheme.searchFill)
                                    .frame(height: 6)
                                Capsule()
                                    .fill(pct >= 100 ? AppTheme.danger : Color(light: 0x2A3037, dark: 0xCBD5E1))
                                    .frame(width: max(0, geo.size.width * CGFloat(pct) / 100.0), height: 6)
                            }
                        }
                        .frame(height: 6)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 14)
                }
            }
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(AppTheme.border, lineWidth: 1))
            .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)

            Text(planManagementFootnote)
                .font(.system(size: 12))
                .foregroundStyle(AppTheme.muted)
                .padding(.horizontal, 6)
                .padding(.top, 8)
        }
    }

    // MARK: - Linked Sign-In Methods

    private var identitiesSection: some View {
        VStack(alignment: .leading, spacing: 0) {
            sectionEyebrow(env.preferences.t("登录方式", en: "Sign-in methods", ja: "ログイン方法", pl: "Metody logowania"))
            VStack(spacing: 0) {
                if isLoading && status == nil {
                    HStack(spacing: 10) {
                        ProgressView()
                        Text(env.preferences.t("正在加载云端账号信息…", en: "Loading cloud account…", ja: "読み込み中…", pl: "Ładowanie…"))
                            .font(.system(size: 13))
                            .foregroundStyle(AppTheme.secondary)
                        Spacer()
                    }
                    .padding(16)
                } else if let loadError, status == nil {
                    VStack(alignment: .leading, spacing: 10) {
                        Text(loadError)
                            .font(.system(size: 13))
                            .foregroundStyle(AppTheme.danger)
                        Button {
                            Task { await loadStatus() }
                        } label: {
                            Label(
                                env.preferences.t("重试", en: "Retry", ja: "再試行", pl: "Ponów"),
                                systemImage: "arrow.clockwise"
                            )
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(AppTheme.meta)
                            .padding(.horizontal, 12)
                            .padding(.vertical, 6)
                            .background(AppTheme.searchFill)
                            .clipShape(Capsule())
                        }
                        .buttonStyle(.plain)
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(16)
                } else {
                    ForEach(Array(CloudOAuthProvider.allCases.enumerated()), id: \.element.id) { index, provider in
                        if index > 0 {
                            Divider()
                                .padding(.leading, 60)
                        }
                        identityRow(for: provider)
                    }
                }
            }
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(AppTheme.border, lineWidth: 1))
            .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)

            if let identityFeedback {
                Text(identityFeedback.text)
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(identityFeedback.isError ? AppTheme.danger : AppTheme.secondary)
                    .padding(.horizontal, 6)
                    .padding(.top, 8)
            }
        }
    }

    private func identityRow(for provider: CloudOAuthProvider) -> some View {
        let linked = linkedIdentities.first(where: { $0.provider == provider.rawValue })
        let isUnlinking = unlinkingProvider == provider
        return HStack(spacing: 12) {
            ZStack {
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .fill(AppTheme.searchFill)
                    .frame(width: 32, height: 32)
                Image(systemName: Self.providerSymbol(provider))
                    .font(.system(size: 15, weight: .semibold))
                    .foregroundStyle(AppTheme.meta)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(provider.displayName)
                    .font(.system(size: 14, weight: .semibold))
                    .foregroundStyle(AppTheme.title)
                Text(linked?.email ?? (linked != nil
                    ? env.preferences.t("已关联", en: "Linked", ja: "連携済み", pl: "Połączono")
                    : env.preferences.t("未关联", en: "Not linked", ja: "未連携", pl: "Niepołączono")))
                    .font(.system(size: 12))
                    .foregroundStyle(AppTheme.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            if linked != nil {
                if canUnlink {
                    Button {
                        pendingUnlinkProvider = provider
                    } label: {
                        Text(isUnlinking
                            ? env.preferences.t("解绑中…", en: "Unlinking…", ja: "解除中…", pl: "Odłączanie…")
                            : env.preferences.t("解绑", en: "Unlink", ja: "連携解除", pl: "Odłącz"))
                            .font(.system(size: 12, weight: .semibold))
                            .foregroundStyle(AppTheme.meta)
                            .padding(.horizontal, 12)
                            .frame(height: 30)
                            .background(AppTheme.searchFill)
                            .clipShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .disabled(unlinkingProvider != nil)
                } else {
                    Text(env.preferences.t("已关联", en: "Linked", ja: "連携済み", pl: "Połączono"))
                        .font(.system(size: 12, weight: .medium))
                        .foregroundStyle(AppTheme.secondary)
                }
            } else {
                Text(env.preferences.t("未关联", en: "Not linked", ja: "未連携", pl: "Niepołączono"))
                    .font(.system(size: 12, weight: .medium))
                    .foregroundStyle(AppTheme.muted)
            }
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    // MARK: - Sessions & Account (Revoke All + App Store 5.1.1(v) Delete Account)

    private var securitySection: some View {
        VStack(alignment: .leading, spacing: 0) {
            sectionEyebrow(env.preferences.t("会话与账号", en: "Sessions & Account", ja: "セッションとアカウント", pl: "Sesje i konto"))
            VStack(spacing: 0) {
                Button {
                    securityError = nil
                    showRevokeConfirm = true
                } label: {
                    HStack(spacing: 12) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .fill(AppTheme.searchFill)
                                .frame(width: 32, height: 32)
                            Image(systemName: "iphone.and.arrow.forward")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(AppTheme.meta)
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(env.preferences.t("踢出所有设备登录", en: "Sign out all devices", ja: "すべての端末からサインアウト", pl: "Wyloguj wszystkie urządzenia"))
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(AppTheme.title)
                            Text(env.preferences.t("立即撤销所有已登录设备的会话", en: "Revoke all active cloud sessions", ja: "すべてのアクティブセッションを無効化", pl: "Unieważnij wszystkie aktywne sesje"))
                                .font(.system(size: 12))
                                .foregroundStyle(AppTheme.secondary)
                                .lineLimit(1)
                        }
                        Spacer(minLength: 8)
                        if revokingAll {
                            ProgressView()
                        } else {
                            Image(systemName: "chevron.right")
                                .font(.system(size: 13, weight: .semibold))
                                .foregroundStyle(AppTheme.muted)
                        }
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .disabled(revokingAll)

                Divider()
                    .padding(.leading, 60)

                Button {
                    confirmEmail = ""
                    deleteError = nil
                    showDeleteSheet = true
                } label: {
                    HStack(spacing: 12) {
                        ZStack {
                            RoundedRectangle(cornerRadius: 10, style: .continuous)
                                .fill(AppTheme.dangerSurface)
                                .frame(width: 32, height: 32)
                            Image(systemName: "trash")
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(AppTheme.danger)
                        }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(env.preferences.t("注销云端账号", en: "Delete cloud account", ja: "クラウドアカウントを削除", pl: "Usuń konto w chmurze"))
                                .font(.system(size: 14, weight: .semibold))
                                .foregroundStyle(AppTheme.danger)
                            Text(env.preferences.t("永久删除当前账号与云端全部数据", en: "Permanently erase account and cloud data", ja: "アカウントと全データを完全に削除", pl: "Trwale usuń konto i wszystkie dane"))
                                .font(.system(size: 12))
                                .foregroundStyle(AppTheme.secondary)
                                .lineLimit(1)
                        }
                        Spacer(minLength: 8)
                        Image(systemName: "chevron.right")
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(AppTheme.muted)
                    }
                    .padding(.horizontal, 16)
                    .padding(.vertical, 12)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
            .background(AppTheme.card)
            .clipShape(RoundedRectangle(cornerRadius: 16, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 16, style: .continuous).stroke(AppTheme.border, lineWidth: 1))
            .shadow(color: Color.black.opacity(0.04), radius: 3, x: 0, y: 1)

            if let securityError {
                Text(securityError)
                    .font(.system(size: 12))
                    .foregroundStyle(AppTheme.danger)
                    .padding(.horizontal, 6)
                    .padding(.top, 8)
            }
        }
    }

    private var deleteAccountSheet: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                Text(env.preferences.t(
                    "此操作将彻底清除你的云端账号与全部数据且无法恢复。请输入 \(resolvedEmail) 以确认注销。",
                    en: "This permanently erases your cloud account and all workspace data. Type \(resolvedEmail) to confirm.",
                    ja: "クラウドアカウントと全データが完全に削除され、復元できません。確認のため \(resolvedEmail) を入力してください。",
                    pl: "To trwale usunie konto i wszystkie dane. Wpisz \(resolvedEmail), aby potwierdzić."
                ))
                .font(.system(size: 14))
                .foregroundStyle(AppTheme.secondary)
                .fixedSize(horizontal: false, vertical: true)

                TextField(resolvedEmail, text: $confirmEmail)
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .font(.system(size: 15))
                    .padding(.horizontal, 14)
                    .frame(height: 46)
                    .background(AppTheme.inputFill)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(RoundedRectangle(cornerRadius: 12, style: .continuous).stroke(AppTheme.inputBorder, lineWidth: 1))
                    .disabled(deleting)

                if let deleteError {
                    Text(deleteError)
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.danger)
                }

                Button {
                    Task { await performDeleteAccount() }
                } label: {
                    HStack(spacing: 8) {
                        if deleting { ProgressView().tint(.white) }
                        Text(deleting
                            ? env.preferences.t("正在注销…", en: "Deleting…", ja: "削除中…", pl: "Usuwanie…")
                            : env.preferences.t("确认永久注销", en: "Delete permanently", ja: "完全に削除する", pl: "Usuń trwale"))
                            .font(.system(size: 15, weight: .bold))
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 46)
                    .foregroundStyle(.white)
                    .background(emailMatches && !deleting ? AppTheme.dangerAction : AppTheme.disabledFill)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                }
                .buttonStyle(.plain)
                .disabled(!emailMatches || deleting)

                Spacer()
            }
            .padding(20)
            .background(AppTheme.background.ignoresSafeArea())
            .navigationTitle(env.preferences.t("永久注销云端账号", en: "Delete cloud account", ja: "クラウドアカウントを削除", pl: "Usuń konto w chmurze"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(env.preferences.t("取消", en: "Cancel", ja: "キャンセル", pl: "Anuluj")) {
                        if !deleting { showDeleteSheet = false }
                    }
                    .disabled(deleting)
                }
            }
        }
        .presentationDetents([.medium])
    }

    // MARK: - Actions

    private func loadStatus() async {
        guard let session = env.session.session else { return }
        isLoading = true
        loadError = nil
        defer { isLoading = false }
        do {
            let fetched = try await CloudAccountService.fetchStatus(baseUrl: session.baseUrl, token: session.token)
            status = fetched
            onAccountEmailResolved?(fetched.account.email)
        } catch {
            loadError = env.preferences.t(
                "无法加载云端账号信息，请稍后重试。",
                en: "Could not load cloud account info. Please try again.",
                ja: "クラウドアカウント情報を読み込めませんでした。",
                pl: "Nie udało się wczytać informacji o koncie."
            )
        }
    }

    private func performUnlink(_ provider: CloudOAuthProvider) async {
        guard let session = env.session.session else { return }
        unlinkingProvider = provider
        identityFeedback = nil
        defer { unlinkingProvider = nil }
        do {
            try await CloudAccountService.unlinkIdentity(baseUrl: session.baseUrl, token: session.token, provider: provider)
            if let current = status {
                let remaining = (current.account.identities ?? []).filter { $0.provider != provider.rawValue }
                status = CloudAccountStatus(
                    ok: true,
                    account: CloudAccountStatus.Account(
                        id: current.account.id,
                        email: current.account.email,
                        locale: current.account.locale,
                        marketingConsent: current.account.marketingConsent,
                        identities: remaining
                    ),
                    tenant: current.tenant,
                    subscription: current.subscription
                )
            }
            identityFeedback = (
                false,
                env.preferences.t(
                    "已解绑 \(provider.displayName)",
                    en: "Unlinked \(provider.displayName)",
                    ja: "\(provider.displayName) の連携を解除しました",
                    pl: "Odłączono \(provider.displayName)"
                )
            )
        } catch {
            identityFeedback = (true, error.localizedDescription)
        }
    }

    private func performRevokeAll() async {
        guard let session = env.session.session else { return }
        revokingAll = true
        securityError = nil
        defer { revokingAll = false }
        do {
            try await CloudAccountService.revokeAllSessions(baseUrl: session.baseUrl, token: session.token)
            onSignOut()
        } catch {
            securityError = error.localizedDescription
        }
    }

    private func performDeleteAccount() async {
        guard let session = env.session.session else { return }
        deleting = true
        deleteError = nil
        defer { deleting = false }
        do {
            try await CloudAccountService.deleteAccount(
                baseUrl: session.baseUrl,
                token: session.token,
                confirmEmail: confirmEmail.trimmingCharacters(in: .whitespacesAndNewlines)
            )
            showDeleteSheet = false
            confirmEmail = ""
            onSignOut()
        } catch let error as CloudAccountError where error.code == "confirm_email_mismatch" {
            deleteError = env.preferences.t(
                "输入的邮箱与当前账号邮箱不一致。",
                en: "The email entered does not match your account email.",
                ja: "入力したメールアドレスがアカウントと一致しません。",
                pl: "Wpisany adres e-mail nie zgadza się z adresem konta."
            )
        } catch {
            deleteError = error.localizedDescription
        }
    }

    private func sectionEyebrow(_ title: String) -> some View {
        Text(title)
            .font(.system(size: 12, weight: .semibold))
            .foregroundStyle(AppTheme.secondary)
            .padding(.horizontal, 6)
            .padding(.bottom, 8)
    }

    private static func providerSymbol(_ provider: CloudOAuthProvider) -> String {
        switch provider {
        case .google: return "globe"
        case .apple: return "apple.logo"
        case .github: return "chevron.left.forwardslash.chevron.right"
        }
    }

    private static func formatBytes(_ bytes: Int) -> String {
        if bytes <= 0 { return "0 B" }
        let units = ["B", "KB", "MB", "GB", "TB"]
        var value = Double(bytes)
        var idx = 0
        while value >= 1024 && idx < units.count - 1 {
            value /= 1024
            idx += 1
        }
        let format = idx >= 3 ? "%.2f %@" : idx >= 2 ? "%.1f %@" : "%.0f %@"
        return String(format: format, value, units[idx])
    }
}
