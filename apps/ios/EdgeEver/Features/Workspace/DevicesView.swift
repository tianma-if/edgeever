import SwiftUI

struct DevicesView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var sessions: [LoginDeviceSession] = []
    @State private var isLoading = true
    @State private var error: String?
    @State private var revokingId: String?
    @State private var revokingOthers = false
    @State private var pendingRevoke: LoginDeviceSession?
    @State private var confirmRevokeOthers = false

    private var hasOtherDevices: Bool {
        sessions.contains { !$0.isCurrent }
    }

    var body: some View {
        VStack(spacing: 12) {
            if let error {
                VStack(alignment: .leading, spacing: 8) {
                    Text(error)
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.danger)
                    Button(env.preferences.t("重试", en: "Retry", ja: "再試行", pl: "Spróbuj ponownie")) {
                        Task { await load() }
                    }
                    .font(.system(size: 13, weight: .bold))
                    .foregroundStyle(AppTheme.title)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(14)
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            }

            if isLoading && sessions.isEmpty {
                HStack(spacing: 10) {
                    ProgressView()
                    Text(env.preferences.t("正在加载设备…", en: "Loading devices…", ja: "端末を読み込み中…", pl: "Wczytywanie urządzeń…"))
                        .font(.system(size: 13))
                        .foregroundStyle(AppTheme.secondary)
                }
                .frame(maxWidth: .infinity)
                .padding(20)
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            } else if sessions.isEmpty {
                Text(env.preferences.t("暂无登录设备记录", en: "No active device sessions", ja: "ログイン中の端末はありません", pl: "Brak aktywnych sesji urządzeń"))
                    .font(.system(size: 13))
                    .foregroundStyle(AppTheme.secondary)
                    .frame(maxWidth: .infinity)
                    .padding(20)
                    .background(AppTheme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            } else {
                VStack(spacing: 0) {
                    ForEach(Array(sessions.enumerated()), id: \.element.id) { index, s in
                        HStack(spacing: 12) {
                            VStack(alignment: .leading, spacing: 3) {
                                Text(s.label ?? s.userAgent ?? s.id)
                                    .font(.system(size: 14, weight: .bold))
                                    .foregroundStyle(AppTheme.title)
                                    .lineLimit(2)
                                Text("\(s.isCurrent ? env.preferences.t("当前 · ", en: "Current · ", ja: "現在 · ", pl: "Bieżące · ") : "")\(formattedLastSeen(s.lastSeenAt))")
                                    .font(.system(size: 12))
                                    .foregroundStyle(AppTheme.secondary)
                            }
                            Spacer(minLength: 8)
                            if !s.isCurrent {
                                Button(role: .destructive) {
                                    pendingRevoke = s
                                } label: {
                                    Group {
                                        if revokingId == s.id {
                                            ProgressView().controlSize(.small)
                                        } else {
                                            Text(env.preferences.t("注销", en: "Revoke", ja: "解除", pl: "Unieważnij"))
                                                .font(.system(size: 13, weight: .bold))
                                                .foregroundStyle(AppTheme.danger)
                                        }
                                    }
                                    .frame(minWidth: 44, minHeight: 44)
                                    .contentShape(Rectangle())
                                }
                                .buttonStyle(.plain)
                                .disabled(revokingId != nil || revokingOthers)
                            }
                        }
                        .padding(.leading, 16)
                        .padding(.trailing, 8)
                        .padding(.vertical, 10)
                        .overlay(alignment: .top) {
                            if index > 0 { Rectangle().fill(AppTheme.cardBorder).frame(height: 1) }
                        }
                    }
                }
                .background(AppTheme.card)
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
            }

            if hasOtherDevices {
                Button {
                    confirmRevokeOthers = true
                } label: {
                    HStack(spacing: 8) {
                        if revokingOthers {
                            ProgressView().controlSize(.small)
                        }
                        Text(env.preferences.t("注销其他设备", en: "Sign out other devices", ja: "他の端末からサインアウト", pl: "Wyloguj inne urządzenia"))
                            .font(.system(size: 14, weight: .bold))
                    }
                    .frame(maxWidth: .infinity)
                    .frame(height: 44)
                    .foregroundStyle(AppTheme.title)
                    .background(AppTheme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 12))
                    .overlay(RoundedRectangle(cornerRadius: 12).stroke(AppTheme.border, lineWidth: 1))
                }
                .buttonStyle(.plain)
                .disabled(revokingOthers || revokingId != nil)
            }
        }
        .task { await load() }
        .alert(
            env.preferences.t("注销该设备？", en: "Revoke this device?", ja: "この端末を解除しますか？", pl: "Unieważnić to urządzenie?"),
            isPresented: Binding(
                get: { pendingRevoke != nil },
                set: { if !$0 { pendingRevoke = nil } }
            )
        ) {
            Button(env.preferences.t("取消", en: "Cancel", ja: "キャンセル", pl: "Anuluj"), role: .cancel) {
                pendingRevoke = nil
            }
            Button(env.preferences.t("注销", en: "Revoke", ja: "解除", pl: "Unieważnij"), role: .destructive) {
                if let target = pendingRevoke {
                    pendingRevoke = nil
                    Task { await revoke(target) }
                }
            }
        } message: {
            if let target = pendingRevoke {
                Text(target.label ?? target.userAgent ?? target.id)
            }
        }
        .alert(
            env.preferences.t("注销所有其他设备？", en: "Sign out all other devices?", ja: "他のすべての端末からサインアウトしますか？", pl: "Wylogować wszystkie inne urządzenia?"),
            isPresented: $confirmRevokeOthers
        ) {
            Button(env.preferences.t("取消", en: "Cancel", ja: "キャンセル", pl: "Anuluj"), role: .cancel) {}
            Button(env.preferences.t("确认注销", en: "Sign out", ja: "サインアウト", pl: "Wyloguj"), role: .destructive) {
                Task { await revokeOthers() }
            }
        }
    }

    private func formattedLastSeen(_ raw: String) -> String {
        let formatted = MemoDetailDate.format(raw, locale: env.preferences.resolvedLocale)
        return formatted.isEmpty ? raw : formatted
    }

    private func load() async {
        isLoading = true
        error = nil
        defer { isLoading = false }
        do {
            sessions = try await env.session.client.listLoginDeviceSessions()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func revoke(_ session: LoginDeviceSession) async {
        revokingId = session.id
        error = nil
        defer { revokingId = nil }
        do {
            try await env.session.client.revokeLoginDeviceSession(id: session.id)
            sessions = try await env.session.client.listLoginDeviceSessions()
        } catch {
            self.error = error.localizedDescription
        }
    }

    private func revokeOthers() async {
        revokingOthers = true
        error = nil
        defer { revokingOthers = false }
        do {
            try await env.session.client.revokeOtherLoginDeviceSessions()
            sessions = try await env.session.client.listLoginDeviceSessions()
        } catch {
            self.error = error.localizedDescription
        }
    }
}
