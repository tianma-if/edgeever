import SwiftUI
import Pow

struct LoginView: View {
    @Environment(AppEnvironment.self) private var env
    @State private var showSelfHostedForm = false
    @State private var baseUrl = ""
    @State private var username = ""
    @State private var password = ""
    @State private var error: String?
    @State private var submitting = false
    @State private var oauthBusyProvider: CloudOAuthProvider?
    @State private var showHTTPWarning = false
    @State private var pendingHTTPLogin = false
    @State private var loginShake = 0
    // Second step (TOTP) after a 401 `mfa_required`.
    @State private var pendingMfa: PendingMfaLogin?
    @State private var mfaCode = ""
    @State private var mfaRecoveryCode = ""
    @State private var mfaUseRecovery = false
    @State private var mfaError: String?
    @State private var mfaSubmitting = false

    private var canSubmit: Bool {
        !baseUrl.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !username.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !password.isEmpty
            && !submitting
    }

    var body: some View {
        ZStack(alignment: .topTrailing) {
            AppTheme.background
                .ignoresSafeArea()

            Link(destination: URL(string: "https://github.com/tianma-if/edgeever")!) {
                Image(systemName: "arrow.up.right.square")
                    .font(.system(size: 18, weight: .semibold))
                    .foregroundStyle(AppTheme.slate)
                    .frame(width: 42, height: 42)
                    .background(AppTheme.card)
                    .clipShape(Circle())
                    .overlay(Circle().stroke(AppTheme.border, lineWidth: 1))
            }
            .accessibilityLabel(env.preferences.t("GitHub 仓库", en: "GitHub repository", ja: "GitHub リポジトリ", pl: "Repozytorium GitHub"))
            .padding(.trailing, 18)
            .padding(.top, 18)
            .zIndex(2)

            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    Spacer(minLength: 72)

                    // Header row: logo + title
                    HStack(spacing: 14) {
                        EdgeEverBrandMark(size: 48)
                        VStack(alignment: .leading, spacing: 4) {
                            Text("EdgeEver")
                                .font(.system(size: 22, weight: .heavy))
                                .foregroundStyle(AppTheme.title)
                            Text(showSelfHostedForm
                                ? env.preferences.t("连接你的自托管笔记空间", en: "Connect your self-hosted notes", ja: "セルフホストのノート空間に接続", pl: "Połącz się ze swoimi samodzielnie hostowanymi notatkami")
                                : env.preferences.t("AI 原生开源笔记与个人知识库", en: "AI-native open-source notes & knowledge base", ja: "AI ネイティブのオープンソースノート", pl: "Otwarte notatki i baza wiedzy z AI"))
                                .font(.system(size: 13, weight: .medium))
                                .foregroundStyle(AppTheme.secondary)
                        }
                    }
                    .padding(.bottom, 28)

                    if let pendingMfa {
                        mfaStep(pendingMfa)
                    } else if !showSelfHostedForm {
                        cloudOAuthStep
                    } else {
                        passwordStep
                    }
                }
                .padding(.horizontal, 22)
                .padding(.bottom, 40)
            }
        }
        .alert(env.preferences.t("使用 HTTP 连接？", en: "Use HTTP?", ja: "HTTP で接続しますか？", pl: "Użyć HTTP?"), isPresented: $showHTTPWarning) {
            Button(env.preferences.t("继续", en: "Continue", ja: "続行", pl: "Kontynuuj"), role: .destructive) {
                pendingHTTPLogin = true
                Task { await submit(forceHTTP: true) }
            }
            Button(env.preferences.t("取消", en: "Cancel", ja: "キャンセル", pl: "Anuluj"), role: .cancel) {}
        } message: {
            Text(env.preferences.t(
                "HTTP 不会加密传输凭证，仅建议用于可信局域网自托管实例。",
                en: "HTTP does not encrypt credentials. Only use on trusted LAN instances.",
                ja: "HTTP は資格情報を暗号化しません。信頼できる LAN 上の自前インスタンスにだけ使ってください。",
                pl: "HTTP nie szyfruje danych logowania. Używaj go tylko z instancjami w zaufanej sieci lokalnej."
            ))
        }
        .onAppear {
            if baseUrl.isEmpty, !env.preferences.lastSelfHostedServerUrl.isEmpty {
                baseUrl = env.preferences.lastSelfHostedServerUrl
            }
        }
        .preferredColorScheme(env.preferences.colorScheme)
    }

    @ViewBuilder
    private var cloudOAuthStep: some View {
        VStack(spacing: 12) {
            if let error {
                Text(error)
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(AppTheme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.bottom, 4)
                    .transition(Motion.softFade)
                    .edgeEverErrorShake(on: error)
            }

            ForEach(CloudOAuthProvider.allCases) { provider in
                let busy = oauthBusyProvider == provider
                Button {
                    Task { await runCloudOAuth(provider) }
                } label: {
                    HStack(spacing: 10) {
                        if busy {
                            ProgressView()
                                .frame(width: 20, height: 20)
                        } else {
                            OAuthProviderIcon(provider: provider, size: 18)
                                .frame(width: 20, height: 20)
                        }
                        Text(oauthButtonTitle(for: provider))
                            .font(.system(size: 15, weight: .semibold))
                    }
                    .foregroundStyle(AppTheme.title)
                    .frame(maxWidth: .infinity)
                    .frame(height: 48)
                    .background(AppTheme.card)
                    .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                    .overlay(
                        RoundedRectangle(cornerRadius: 12, style: .continuous)
                            .stroke(AppTheme.border, lineWidth: 1)
                    )
                }
                .buttonStyle(.plain)
                .disabled(oauthBusyProvider != nil || submitting)
                .opacity(oauthBusyProvider != nil && !busy ? 0.5 : 1)
            }

            Text(env.preferences.t(
                "以上方式使用同一邮箱时，账号与数据自动互通",
                en: "Accounts using the same email share one workspace automatically.",
                ja: "同じメールアドレスを使うログイン方法は自動で連携されます。",
                pl: "Konta z tym samym adresem e-mail automatycznie współdzielą jedną przestrzeń."
            ))
            .font(.system(size: 12))
            .foregroundStyle(AppTheme.muted)
            .multilineTextAlignment(.center)
            .padding(.top, 4)

            HStack(spacing: 12) {
                Rectangle().fill(AppTheme.border).frame(height: 1)
                Text(env.preferences.t("或", en: "or", ja: "または", pl: "lub"))
                    .font(.system(size: 12))
                    .foregroundStyle(AppTheme.muted)
                Rectangle().fill(AppTheme.border).frame(height: 1)
            }
            .padding(.vertical, 8)

            Button {
                error = nil
                withAnimation(Motion.chip) {
                    showSelfHostedForm = true
                }
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "server.rack")
                        .font(.system(size: 14, weight: .semibold))
                    Text(env.preferences.t("连接自托管实例", en: "Connect self-hosted instance", ja: "セルフホストに接続", pl: "Połącz z własną instancją"))
                        .font(.system(size: 14, weight: .semibold))
                }
                .foregroundStyle(AppTheme.meta)
                .frame(maxWidth: .infinity)
                .frame(height: 44)
                .background(AppTheme.searchFill)
                .clipShape(RoundedRectangle(cornerRadius: 12, style: .continuous))
                .overlay(
                    RoundedRectangle(cornerRadius: 12, style: .continuous)
                        .stroke(AppTheme.border, lineWidth: 1)
                )
            }
            .buttonStyle(.plain)
            .disabled(oauthBusyProvider != nil || submitting)
        }
    }

    @ViewBuilder
    private var passwordStep: some View {
                    HStack {
                        Button {
                            error = nil
                            withAnimation(Motion.chip) {
                                showSelfHostedForm = false
                            }
                        } label: {
                            HStack(spacing: 4) {
                                Image(systemName: "chevron.left")
                                    .font(.system(size: 12, weight: .semibold))
                                Text(env.preferences.t("返回快捷登录", en: "Back to quick sign-in", ja: "クイックログインに戻る", pl: "Wróć do szybkiego logowania"))
                                    .font(.system(size: 13, weight: .medium))
                            }
                            .foregroundStyle(AppTheme.secondary)
                        }
                        .buttonStyle(.plain)
                        Spacer()
                        Text(env.preferences.t("自托管实例", en: "Self-hosted", ja: "セルフホスト", pl: "Własny serwer"))
                            .font(.system(size: 12, weight: .medium))
                            .foregroundStyle(AppTheme.muted)
                    }
                    .padding(.bottom, 16)

                    field(
                        env.preferences.t("实例地址", en: "Instance URL", ja: "インスタンス URL", pl: "Adres URL instancji"),
                        placeholder: EdgeEverSelfHostedDefaults.instanceURLPlaceholder,
                        text: $baseUrl,
                        keyboard: .URL,
                        secure: false
                    )
                    .padding(.bottom, 14)

                    field(
                        env.preferences.t("用户名", en: "Username", ja: "ユーザー名", pl: "Nazwa użytkownika"),
                        placeholder: "",
                        text: $username,
                        keyboard: .default,
                        secure: false
                    )
                    .padding(.bottom, 14)

                    field(
                        env.preferences.t("密码", en: "Password", ja: "パスワード", pl: "Hasło"),
                        placeholder: env.preferences.t("首次登录密码", en: "Initial password", ja: "初回ログイン用パスワード", pl: "Hasło początkowe"),
                        text: $password,
                        keyboard: .default,
                        secure: true
                    )
                    .padding(.bottom, 16)

                    if let error {
                        Text(error)
                            .font(.system(size: 13, weight: .semibold))
                            .foregroundStyle(AppTheme.danger)
                            .padding(.bottom, 10)
                            .transition(Motion.softFade)
                            .edgeEverErrorShake(on: error)
                    }

                    Button {
                        Task { await submit() }
                    } label: {
                        HStack(spacing: 8) {
                            if submitting {
                                ProgressView().tint(AppTheme.primaryActionText)
                            }
                            Text(submitting
                                ? env.preferences.t("登录中…", en: "Signing in…", ja: "ログイン中…", pl: "Logowanie…")
                                : env.preferences.t("登录", en: "Sign in", ja: "ログイン", pl: "Zaloguj się"))
                                .font(.system(size: 16, weight: .bold))
                        }
                        .frame(maxWidth: .infinity)
                        .frame(height: 48)
                        .foregroundStyle(canSubmit ? AppTheme.primaryActionText : AppTheme.disabledText)
                        .background(canSubmit ? AppTheme.charcoalAction : AppTheme.disabledFill)
                        .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
                    }
                    .buttonStyle(.plain)
                    .disabled(!canSubmit)
                    .changeEffect(.shake, value: loginShake)
    }

    // MARK: - Two-step verification

    private var canSubmitMfa: Bool {
        guard !mfaSubmitting else { return false }
        return mfaUseRecovery
            ? !TotpFormat.normalizeRecoveryCode(mfaRecoveryCode).isEmpty
            : mfaCode.count == 6
    }

    @ViewBuilder
    private func mfaStep(_ pending: PendingMfaLogin) -> some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(mfaUseRecovery
                ? env.preferences.t("使用恢复码", en: "Use a recovery code", ja: "リカバリーコードを使用", pl: "Użyj kodu odzyskiwania")
                : env.preferences.t("两步验证", en: "Two-step verification", ja: "2 段階認証", pl: "Weryfikacja dwuetapowa"))
                .font(.system(size: 18, weight: .heavy))
                .foregroundStyle(AppTheme.title)

            if mfaUseRecovery {
                Text(env.preferences.t(
                    "输入开启二次验证时保存的任意一个恢复码。登录后需要先重新绑定验证器，才能继续使用笔记。",
                    en: "Enter any recovery code you saved when turning on two-factor authentication. After signing in, bind a new authenticator before using your notes.",
                    ja: "二要素認証をオンにしたときに保存したリカバリーコードを 1 つ入力してください。サインイン後、ノートを使う前に新しい認証アプリを登録する必要があります。",
                    pl: "Wpisz dowolny kod odzyskiwania zapisany przy włączaniu uwierzytelniania dwuskładnikowego. Po zalogowaniu musisz powiązać nową aplikację, zanim skorzystasz z notatek."
                ))
                .font(.system(size: 13))
                .foregroundStyle(AppTheme.secondary)
                .fixedSize(horizontal: false, vertical: true)

                TotpRecoveryCodeField(code: $mfaRecoveryCode)
                    .submitLabel(.go)
                    .onSubmit { Task { await submitMfa(pending) } }

                Text(env.preferences.t(
                    "不区分大小写，短横线可省略。每个恢复码只能使用一次。",
                    en: "Not case-sensitive; dashes are optional. Each recovery code works only once.",
                    ja: "大文字と小文字は区別されず、ハイフンは省略できます。各リカバリーコードは 1 回だけ使えます。",
                    pl: "Wielkość liter nie ma znaczenia, myślniki są opcjonalne. Każdy kod odzyskiwania działa tylko raz."
                ))
                .font(.system(size: 12))
                .foregroundStyle(AppTheme.muted)
                .fixedSize(horizontal: false, vertical: true)
            } else {
                Text(env.preferences.t(
                    "密码已验证。请打开身份验证器 App，输入 \(pending.username) 的 6 位验证码。",
                    en: "Password verified. Open your authenticator app and enter the 6-digit code for \(pending.username).",
                    ja: "パスワードを確認しました。認証アプリを開き、\(pending.username) の 6 桁のコードを入力してください。",
                    pl: "Hasło zweryfikowane. Otwórz aplikację uwierzytelniającą i wpisz 6-cyfrowy kod dla \(pending.username)."
                ))
                .font(.system(size: 13))
                .foregroundStyle(AppTheme.secondary)
                .fixedSize(horizontal: false, vertical: true)

                TotpCodeField(code: $mfaCode, focusColor: AppTheme.slate)
                    .onChange(of: mfaCode) { _, next in
                        if next.count == 6, !mfaSubmitting {
                            Task { await submitMfa(pending) }
                        }
                    }
            }

            TotpErrorText(message: mfaError)

            Button {
                Task { await submitMfa(pending) }
            } label: {
                HStack(spacing: 8) {
                    if mfaSubmitting {
                        ProgressView().tint(AppTheme.primaryActionText)
                    }
                    Text(mfaUseRecovery
                        ? env.preferences.t("使用恢复码登录", en: "Sign in with recovery code", ja: "リカバリーコードでサインイン", pl: "Zaloguj kodem odzyskiwania")
                        : env.preferences.t("验证并登录", en: "Verify and sign in", ja: "確認してサインイン", pl: "Zweryfikuj i zaloguj"))
                        .font(.system(size: 16, weight: .bold))
                }
                .frame(maxWidth: .infinity)
                .frame(height: 48)
                .foregroundStyle(canSubmitMfa ? AppTheme.primaryActionText : AppTheme.disabledText)
                .background(canSubmitMfa ? AppTheme.charcoalAction : AppTheme.disabledFill)
                .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            }
            .buttonStyle(.plain)
            .disabled(!canSubmitMfa)
            .changeEffect(.shake, value: loginShake)

            VStack(alignment: .leading, spacing: 2) {
                if mfaUseRecovery {
                    TotpLinkButton(title: env.preferences.t(
                        "改用验证器验证码",
                        en: "Use an authenticator code instead",
                        ja: "認証アプリのコードを使用",
                        pl: "Użyj kodu z aplikacji"
                    ), color: AppTheme.slate) {
                        mfaError = nil
                        mfaRecoveryCode = ""
                        mfaUseRecovery = false
                    }
                } else {
                    TotpLinkButton(title: env.preferences.t(
                        "验证器不可用？改用恢复码",
                        en: "Authenticator unavailable? Use a recovery code",
                        ja: "認証アプリを使えない場合はリカバリーコードを使用",
                        pl: "Aplikacja niedostępna? Użyj kodu odzyskiwania"
                    ), color: AppTheme.slate) {
                        mfaError = nil
                        mfaCode = ""
                        mfaUseRecovery = true
                    }
                }
                TotpLinkButton(title: env.preferences.t(
                    "返回重新输入密码",
                    en: "Back to password",
                    ja: "パスワード入力に戻る",
                    pl: "Wróć do hasła"
                ), color: AppTheme.slate) {
                    leaveMfaStep(message: nil)
                }
            }
        }
        .transition(Motion.softFade)
    }

    private func leaveMfaStep(message: String?) {
        withAnimation(Motion.chip) {
            pendingMfa = nil
            mfaCode = ""
            mfaRecoveryCode = ""
            mfaUseRecovery = false
            mfaError = nil
            if message != nil { password = "" }
            error = message
        }
    }

    private func submitMfa(_ pending: PendingMfaLogin) async {
        guard canSubmitMfa else { return }
        mfaError = nil
        mfaSubmitting = true
        defer { mfaSubmitting = false }
        let useRecovery = mfaUseRecovery
        do {
            try await env.session.completeMfaSignIn(
                pending,
                code: useRecovery ? nil : mfaCode,
                recoveryCode: useRecovery ? TotpFormat.normalizeRecoveryCode(mfaRecoveryCode) : nil
            )
            await env.runSyncCycle()
        } catch {
            let message = isMissingMobileSession(error)
                ? signInErrorMessage(error)
                : TotpUI.errorMessage(error, prefs: env.preferences)
            let api = error as? APIError
            if api?.code == "mfa_challenge_expired" {
                leaveMfaStep(message: message)
                return
            }
            if api?.code == "totp_unavailable" {
                mfaUseRecovery = true
            }
            mfaCode = ""
            withAnimation(Motion.chip) { mfaError = message }
            loginShake += 1
        }
    }

    private func field(
        _ title: String,
        placeholder: String,
        text: Binding<String>,
        keyboard: UIKeyboardType,
        secure: Bool
    ) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title)
                .font(.system(size: 13, weight: .bold))
                .foregroundStyle(AppTheme.meta)
            Group {
                if secure {
                    SecureField(placeholder, text: text)
                } else {
                    TextField(placeholder, text: text)
                        .keyboardType(keyboard)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }
            }
            .font(.system(size: 15))
            .foregroundStyle(AppTheme.title)
            .padding(.horizontal, 14)
            .frame(height: 48)
            .background(AppTheme.inputFill)
            .clipShape(RoundedRectangle(cornerRadius: 10, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: 10, style: .continuous)
                    .stroke(AppTheme.inputBorder, lineWidth: 1)
            )
        }
    }

    private func submit(forceHTTP: Bool = false) async {
        error = nil
        let trimmed = baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
        if !forceHTTP && !pendingHTTPLogin {
            if let url = try? EdgeEverURLNormalizer.normalizeInstanceURL(trimmed),
               url.scheme?.lowercased() == "http"
            {
                showHTTPWarning = true
                return
            }
        }
        pendingHTTPLogin = false
        submitting = true
        defer { submitting = false }
        do {
            let outcome = try await env.session.signIn(baseUrl: trimmed, username: username, password: password)
            env.preferences.lastSelfHostedServerUrl = trimmed
            switch outcome {
            case .signedIn:
                await env.runSyncCycle()
            case let .mfaRequired(pending):
                withAnimation(Motion.chip) {
                    mfaCode = ""
                    mfaRecoveryCode = ""
                    mfaUseRecovery = false
                    mfaError = nil
                    pendingMfa = pending
                }
            }
        } catch {
            withAnimation(Motion.chip) {
                self.error = signInErrorMessage(error)
            }
            loginShake += 1
        }
    }

    private func isMissingMobileSession(_ error: Error) -> Bool {
        (error as? APIError)?.code == APIError.missingMobileSessionCode
    }

    private func signInErrorMessage(_ error: Error) -> String {
        guard isMissingMobileSession(error) else { return error.localizedDescription }
        return env.preferences.t(
            "登录成功但服务端没有返回移动端会话。请确认服务端已更新到支持 App 登录的版本。",
            en: "Signed in, but the server did not return a mobile session. Make sure the server is updated to a version that supports app sign-in.",
            pl: "Zalogowano, ale serwer nie zwrócił sesji mobilnej. Upewnij się, że serwer ma wersję obsługującą logowanie w aplikacji."
        )
    }

    private func runCloudOAuth(_ provider: CloudOAuthProvider) async {
        guard oauthBusyProvider == nil, !submitting else { return }
        error = nil
        oauthBusyProvider = provider
        defer { oauthBusyProvider = nil }
        do {
            let result = try await CloudOAuthService.runAuthSession(
                provider: provider,
                locale: env.preferences.apiLocale
            )
            try await env.session.signInWithCloudToken(
                baseUrl: result.instanceUrl,
                sessionToken: result.sessionToken
            )
            await env.runSyncCycle()
        } catch CloudOAuthError.cancelled {
            return
        } catch {
            withAnimation(Motion.chip) {
                self.error = signInErrorMessage(error)
            }
            loginShake += 1
        }
    }

    private func oauthButtonTitle(for provider: CloudOAuthProvider) -> String {
        switch provider {
        case .google:
            return env.preferences.t("使用 Google 账号继续", en: "Continue with Google", ja: "Google で続行", pl: "Kontynuuj przez Google")
        case .apple:
            return env.preferences.t("使用 Apple ID 继续", en: "Continue with Apple", ja: "Apple で続行", pl: "Kontynuuj przez Apple")
        case .github:
            return env.preferences.t("使用 GitHub 账号继续", en: "Continue with GitHub", ja: "GitHub で続行", pl: "Kontynuuj przez GitHub")
        }
    }
}

// MARK: - Brand Mark & OAuth Provider Vector Icons

/// Matches `assets/brand/edgeever-icon.svg`: green gradient tile + open cat face in `#07130b`.
struct EdgeEverBrandMark: View {
    var size: CGFloat = 48

    var body: some View {
        let cornerRadius = size * (188.0 / 824.0)
        ZStack {
            RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                .fill(
                    LinearGradient(
                        colors: [Color(hex: 0x36D98E), Color(hex: 0x12C578)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    )
                )
            SVGVectorShape(
                pathData: Self.catPathData,
                viewBox: CGRect(x: 72, y: 72, width: 824.0 / 0.74234234, height: 824.0 / 0.74234234)
            )
            .fill(Color(hex: 0x07130B), style: FillStyle(eoFill: true))
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }

    private static let catPathData = """
    M253.5 707.5Q249 678 249.5 655Q250 632 253.5 611.5Q257 591 264.5 568.5Q272 546 281 530Q290 514 287 485Q284 456 283.5 417Q283 378 285 351.5Q287 325 292 299Q297 273 304.5 254.5Q312 236 318.5 227.5Q325 219 336 213Q347 207 358.5 207.5Q370 208 383 213.5Q396 219 407 226.5Q418 234 428 242.5Q438 251 455 268.5Q472 286 485.5 303.5Q499 321 510.5 339Q522 357 528 368.5Q534 380 534 385.5Q534 391 532.5 394.5Q531 398 527.5 401Q524 404 518 405Q512 406 507 404Q502 402 499.5 399.5Q497 397 491.5 386Q486 375 474 357Q462 339 450.5 324.5Q439 310 426 296.5Q413 283 400.5 272.5Q388 262 377 255.5Q366 249 361 248Q356 247 352.5 249.5Q349 252 344.5 261Q340 270 337 280Q334 290 329 325.5Q324 361 323.5 400Q323 439 327 479.5Q331 520 321 538Q311 556 306 568.5Q301 581 297 596Q293 611 291 624.5Q289 638 289 661Q289 684 292 702Q295 720 301 739.5Q307 759 315.5 776.5Q324 794 335 810Q346 826 358 838.5Q370 851 386.5 863.5Q403 876 419.5 884.5Q436 893 456 899.5Q476 906 501 909.5Q526 913 529.5 916Q533 919 534.5 922Q536 925 536 931.5Q536 938 532.5 943Q529 948 524 950Q519 952 505.5 951Q492 950 473 946Q454 942 426 931Q398 920 385.5 912.5Q373 905 359.5 894.5Q346 884 333.5 871.5Q321 859 313 849Q305 839 291 815Q277 791 267.5 764Q258 737 253.5 707.5ZM719 941.5Q716 936 717 929Q718 922 721 918.5Q724 915 727 913.5Q730 912 749 910Q768 908 785 903.5Q802 899 823 889.5Q844 880 860.5 868.5Q877 857 887.5 847Q898 837 911 820Q924 803 932 788.5Q940 774 947.5 753.5Q955 733 959.5 708Q964 683 964 660.5Q964 638 960.5 617.5Q957 597 952.5 582.5Q948 568 943.5 558Q939 548 931 535Q923 522 927 479Q931 436 930.5 400Q930 364 925.5 329Q921 294 917 280Q913 266 909 258.5Q905 251 902 249Q899 247 893 248.5Q887 250 867.5 264Q848 278 835.5 290.5Q823 303 810.5 318Q798 333 783.5 354Q769 375 762 387.5Q755 400 751 402.5Q747 405 742 405.5Q737 406 732 404Q727 402 723.5 397Q720 392 720.5 385Q721 378 736.5 353Q752 328 768 307.5Q784 287 803.5 267Q823 247 834 238Q845 229 858.5 221Q872 213 881 210Q890 207 899.5 207Q909 207 918.5 212Q928 217 935.5 226.5Q943 236 949.5 252Q956 268 960 286Q964 304 967.5 344.5Q971 385 970.5 418Q970 451 967 482.5Q964 514 972 528Q980 542 986 558Q992 574 996 591Q1000 608 1002 624.5Q1004 641 1003.5 667Q1003 693 998 719.5Q993 746 985 768Q977 790 964.5 812Q952 834 940 849Q928 864 915.5 876Q903 888 892.5 896Q882 904 858 917Q834 930 820 935Q806 940 789.5 944Q773 948 753 950Q733 952 727.5 949.5Q722 947 719 941.5ZM378.5 728Q373 718 373 714.5Q373 711 375.5 708Q378 705 387 699Q396 693 405 689Q414 685 426 682.5Q438 680 447.5 680Q457 680 467.5 682Q478 684 490 690Q502 696 512.5 706.5Q523 717 530.5 733Q538 749 539.5 762Q541 775 537 778Q533 781 515.5 784Q498 787 481 786.5Q464 786 451 783Q438 780 428.5 775.5Q419 771 412 766Q405 761 394.5 749.5Q384 738 378.5 728ZM713.5 778Q710 775 710.5 767Q711 759 714 749Q717 739 723.5 727.5Q730 716 740.5 706Q751 696 762 690.5Q773 685 785.5 682.5Q798 680 813 681Q828 682 843.5 688Q859 694 869.5 702.5Q880 711 880 714.5Q880 718 871.5 732Q863 746 853 755.5Q843 765 830.5 772Q818 779 804 782.5Q790 786 772.5 786.5Q755 787 736 784Q717 781 713.5 778ZM406 710Q395 716 398 722.5Q401 729 410 738.5Q419 748 427 753Q435 758 441 760Q447 762 444.5 749.5Q442 737 442.5 726.5Q443 716 445 707.5Q447 699 432 701.5Q417 704 406 710ZM819.5 701Q806 699 808 708.5Q810 718 810 730.5Q810 743 808 750.5Q806 758 806 760Q806 762 807 762Q808 762 815 759Q822 756 830.5 750Q839 744 846 736Q853 728 855.5 722Q858 716 845.5 709.5Q833 703 819.5 701ZM471 759.5Q469 763 469 765Q469 767 472 767.5Q475 768 488.5 768Q502 768 512 766Q522 764 519.5 754Q517 744 511 734Q505 724 498.5 718Q492 712 484.5 708Q477 704 475.5 704Q474 704 475 723Q476 742 474.5 749Q473 756 471 759.5ZM733 750.5Q730 759 730 761.5Q730 764 737 765.5Q744 767 763.5 767Q783 767 779.5 752Q776 737 776 730.5Q776 724 778 714Q780 704 770.5 708Q761 712 753 719.5Q745 727 740.5 734.5Q736 742 733 750.5ZM592.5 848.5Q588 841 588 836.5Q588 832 590 829Q592 826 599.5 822.5Q607 819 613.5 818Q620 817 626.5 817Q633 817 642.5 819Q652 821 655 822.5Q658 824 661.5 828.5Q665 833 664.5 838Q664 843 659.5 850Q655 857 645 867Q635 877 631.5 878.5Q628 880 625 879.5Q622 879 617.5 876Q613 873 605 864.5Q597 856 592.5 848.5Z
    """
}

/// Vector OAuth provider icons matching `apps/mobile/src/components/OAuthProviderIcons.tsx`.
struct OAuthProviderIcon: View {
    let provider: CloudOAuthProvider
    var size: CGFloat = 18

    var body: some View {
        switch provider {
        case .google:
            ZStack {
                SVGVectorShape(
                    pathData: "M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.53 5.53 0 0 1-2.4 3.63v3h3.88c2.27-2.09 3.54-5.17 3.54-8.87Z",
                    viewBox: CGRect(x: 0, y: 0, width: 24, height: 24)
                )
                .fill(Color(hex: 0x4285F4))
                SVGVectorShape(
                    pathData: "M12 24c3.24 0 5.95-1.07 7.94-2.91l-3.88-3c-1.07.72-2.45 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.29v3.1A12 12 0 0 0 12 24Z",
                    viewBox: CGRect(x: 0, y: 0, width: 24, height: 24)
                )
                .fill(Color(hex: 0x34A853))
                SVGVectorShape(
                    pathData: "M5.28 14.28A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.38l3.99-3.1Z",
                    viewBox: CGRect(x: 0, y: 0, width: 24, height: 24)
                )
                .fill(Color(hex: 0xFBBC05))
                SVGVectorShape(
                    pathData: "M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.62l3.99 3.1C6.23 6.87 8.88 4.76 12 4.76Z",
                    viewBox: CGRect(x: 0, y: 0, width: 24, height: 24)
                )
                .fill(Color(hex: 0xEA4335))
            }
            .frame(width: size, height: size)
        case .apple:
            Image(systemName: "apple.logo")
                .font(.system(size: size * 0.94, weight: .semibold))
                .foregroundStyle(AppTheme.title)
                .frame(width: size, height: size)
        case .github:
            SVGVectorShape(
                pathData: "M12 2C6.477 2 2 6.59 2 12.253c0 4.53 2.865 8.372 6.839 9.728.5.094.683-.222.683-.494 0-.244-.009-.89-.014-1.747-2.782.619-3.369-1.375-3.369-1.375-.455-1.183-1.11-1.498-1.11-1.498-.908-.636.069-.623.069-.623 1.004.072 1.532 1.057 1.532 1.057.892 1.568 2.341 1.115 2.91.852.091-.663.349-1.115.635-1.371-2.221-.259-4.555-1.139-4.555-5.068 0-1.12.39-2.035 1.03-2.752-.103-.26-.446-1.302.098-2.714 0 0 .84-.276 2.75 1.051A9.38 9.38 0 0 1 12 6.844c.85.004 1.705.118 2.504.346 1.909-1.327 2.748-1.051 2.748-1.051.546 1.412.203 2.454.1 2.714.64.717 1.028 1.632 1.028 2.752 0 3.939-2.338 4.806-4.566 5.06.359.317.679.944.679 1.903 0 1.374-.012 2.482-.012 2.819 0 .275.18.594.688.493C19.138 20.621 22 16.78 22 12.253 22 6.59 17.523 2 12 2Z",
                viewBox: CGRect(x: 1.8, y: 1.8, width: 20.4, height: 20.4)
            )
            .fill(AppTheme.title)
            .frame(width: size, height: size)
        }
    }
}

/// Lightweight SVG path renderer supporting M/L/H/V/C/Q/A/Z (absolute & relative) mapped to `viewBox`.
private struct SVGVectorShape: Shape {
    let pathData: String
    let viewBox: CGRect

    func path(in rect: CGRect) -> Path {
        let sx = rect.width / viewBox.width
        let sy = rect.height / viewBox.height
        let ox = rect.minX - viewBox.minX * sx
        let oy = rect.minY - viewBox.minY * sy
        @inline(__always) func pt(_ x: Double, _ y: Double) -> CGPoint {
            CGPoint(x: ox + CGFloat(x) * sx, y: oy + CGFloat(y) * sy)
        }

        let chars = Array(pathData.unicodeScalars)
        var idx = 0
        let count = chars.count

        func skipSeparators() {
            while idx < count {
                let c = chars[idx]
                if c == " " || c == "\t" || c == "\n" || c == "\r" || c == "," {
                    idx += 1
                } else {
                    break
                }
            }
        }

        func peekIsCommand() -> Bool {
            skipSeparators()
            guard idx < count else { return false }
            let v = chars[idx].value
            return (v >= 65 && v <= 90) || (v >= 97 && v <= 122)
        }

        func readNumber() -> Double? {
            skipSeparators()
            guard idx < count else { return nil }
            let start = idx
            if chars[idx] == "+" || chars[idx] == "-" { idx += 1 }
            var hasDigits = false
            while idx < count, chars[idx].value >= 48, chars[idx].value <= 57 {
                hasDigits = true
                idx += 1
            }
            if idx < count, chars[idx] == "." {
                idx += 1
                while idx < count, chars[idx].value >= 48, chars[idx].value <= 57 {
                    hasDigits = true
                    idx += 1
                }
            }
            guard hasDigits else {
                idx = start
                return nil
            }
            if idx < count, chars[idx] == "e" || chars[idx] == "E" {
                let expStart = idx
                idx += 1
                if idx < count, chars[idx] == "+" || chars[idx] == "-" { idx += 1 }
                var hasExp = false
                while idx < count, chars[idx].value >= 48, chars[idx].value <= 57 {
                    hasExp = true
                    idx += 1
                }
                if !hasExp { idx = expStart }
            }
            let str = String(String.UnicodeScalarView(chars[start..<idx]))
            return Double(str)
        }

        func readFlag() -> Bool? {
            skipSeparators()
            guard idx < count else { return nil }
            let c = chars[idx]
            if c == "0" { idx += 1; return false }
            if c == "1" { idx += 1; return true }
            return nil
        }

        var path = Path()
        var currentX = 0.0
        var currentY = 0.0
        var startX = 0.0
        var startY = 0.0
        var command: UnicodeScalar = " "

        while idx < count {
            skipSeparators()
            guard idx < count else { break }
            if peekIsCommand() {
                command = chars[idx]
                idx += 1
            }

            switch command {
            case "M", "m":
                guard let x = readNumber(), let y = readNumber() else { break }
                if command == "m" {
                    currentX += x; currentY += y
                } else {
                    currentX = x; currentY = y
                }
                startX = currentX; startY = currentY
                path.move(to: pt(currentX, currentY))
                command = (command == "m") ? "l" : "L"

            case "L", "l":
                guard let x = readNumber(), let y = readNumber() else { break }
                if command == "l" { currentX += x; currentY += y } else { currentX = x; currentY = y }
                path.addLine(to: pt(currentX, currentY))

            case "H", "h":
                guard let x = readNumber() else { break }
                currentX = (command == "h") ? currentX + x : x
                path.addLine(to: pt(currentX, currentY))

            case "V", "v":
                guard let y = readNumber() else { break }
                currentY = (command == "v") ? currentY + y : y
                path.addLine(to: pt(currentX, currentY))

            case "Q", "q":
                guard let cx = readNumber(), let cy = readNumber(),
                      let x = readNumber(), let y = readNumber() else { break }
                let (acx, acy, ax, ay) = command == "q"
                    ? (currentX + cx, currentY + cy, currentX + x, currentY + y)
                    : (cx, cy, x, y)
                path.addQuadCurve(to: pt(ax, ay), control: pt(acx, acy))
                currentX = ax; currentY = ay

            case "C", "c":
                guard let c1x = readNumber(), let c1y = readNumber(),
                      let c2x = readNumber(), let c2y = readNumber(),
                      let x = readNumber(), let y = readNumber() else { break }
                let (a1x, a1y, a2x, a2y, ax, ay) = command == "c"
                    ? (currentX + c1x, currentY + c1y, currentX + c2x, currentY + c2y, currentX + x, currentY + y)
                    : (c1x, c1y, c2x, c2y, x, y)
                path.addCurve(to: pt(ax, ay), control1: pt(a1x, a1y), control2: pt(a2x, a2y))
                currentX = ax; currentY = ay

            case "A", "a":
                guard let rawRx = readNumber(), let rawRy = readNumber(),
                      let rotDeg = readNumber(),
                      let largeArc = readFlag(), let sweep = readFlag(),
                      let x = readNumber(), let y = readNumber() else { break }
                let endX = (command == "a") ? currentX + x : x
                let endY = (command == "a") ? currentY + y : y
                Self.addEllipticalArc(
                    to: &path,
                    from: (currentX, currentY),
                    to: (endX, endY),
                    rx: abs(rawRx),
                    ry: abs(rawRy),
                    rotationDegrees: rotDeg,
                    largeArc: largeArc,
                    sweep: sweep,
                    transform: pt
                )
                currentX = endX; currentY = endY

            case "Z", "z":
                path.closeSubpath()
                currentX = startX; currentY = startY

            default:
                idx += 1
            }
        }
        return path
    }

    private static func addEllipticalArc(
        to path: inout Path,
        from p1: (Double, Double),
        to p2: (Double, Double),
        rx rawRx: Double,
        ry rawRy: Double,
        rotationDegrees: Double,
        largeArc: Bool,
        sweep: Bool,
        transform pt: (Double, Double) -> CGPoint
    ) {
        guard rawRx > 0, rawRy > 0, (p1.0 != p2.0 || p1.1 != p2.1) else {
            path.addLine(to: pt(p2.0, p2.1))
            return
        }
        let phi = rotationDegrees * .pi / 180.0
        let cosPhi = cos(phi)
        let sinPhi = sin(phi)
        let dx2 = (p1.0 - p2.0) / 2.0
        let dy2 = (p1.1 - p2.1) / 2.0
        let x1p = cosPhi * dx2 + sinPhi * dy2
        let y1p = -sinPhi * dx2 + cosPhi * dy2

        var rx = rawRx
        var ry = rawRy
        let lambda = (x1p * x1p) / (rx * rx) + (y1p * y1p) / (ry * ry)
        if lambda > 1.0 {
            let scale = sqrt(lambda)
            rx *= scale
            ry *= scale
        }

        let rx2 = rx * rx
        let ry2 = ry * ry
        let x1p2 = x1p * x1p
        let y1p2 = y1p * y1p
        let num = max(0.0, rx2 * ry2 - rx2 * y1p2 - ry2 * x1p2)
        let den = rx2 * y1p2 + ry2 * x1p2
        let factor = (largeArc == sweep ? -1.0 : 1.0) * (den > 0 ? sqrt(num / den) : 0.0)
        let cxp = factor * (rx * y1p / ry)
        let cyp = factor * (-ry * x1p / rx)

        let cx = cosPhi * cxp - sinPhi * cyp + (p1.0 + p2.0) / 2.0
        let cy = sinPhi * cxp + cosPhi * cyp + (p1.1 + p2.1) / 2.0

        func vecAngle(_ ux: Double, _ uy: Double, _ vx: Double, _ vy: Double) -> Double {
            let dot = ux * vx + uy * vy
            let len = sqrt(ux * ux + uy * uy) * sqrt(vx * vx + vy * vy)
            guard len > 0 else { return 0 }
            let clamped = max(-1.0, min(1.0, dot / len))
            let sign = (ux * vy - uy * vx) < 0 ? -1.0 : 1.0
            return sign * acos(clamped)
        }

        let ux = (x1p - cxp) / rx
        let uy = (y1p - cyp) / ry
        let vx = (-x1p - cxp) / rx
        let vy = (-y1p - cyp) / ry
        let theta1 = vecAngle(1, 0, ux, uy)
        var dTheta = vecAngle(ux, uy, vx, vy)
        if !sweep && dTheta > 0 { dTheta -= 2.0 * .pi }
        if sweep && dTheta < 0 { dTheta += 2.0 * .pi }

        let segments = max(1, Int(ceil(abs(dTheta) / (.pi / 2.0))))
        let step = dTheta / Double(segments)
        let alpha = (4.0 / 3.0) * tan(step / 4.0)

        func mapUnit(_ x: Double, _ y: Double) -> CGPoint {
            let ex = rx * x
            let ey = ry * y
            return pt(cosPhi * ex - sinPhi * ey + cx, sinPhi * ex + cosPhi * ey + cy)
        }

        var t = theta1
        for _ in 0..<segments {
            let tNext = t + step
            let cos1 = cos(t), sin1 = sin(t)
            let cos2 = cos(tNext), sin2 = sin(tNext)
            let c1 = mapUnit(cos1 - alpha * sin1, sin1 + alpha * cos1)
            let c2 = mapUnit(cos2 + alpha * sin2, sin2 - alpha * cos2)
            let end = mapUnit(cos2, sin2)
            path.addCurve(to: end, control1: c1, control2: c2)
            t = tNext
        }
    }
}
