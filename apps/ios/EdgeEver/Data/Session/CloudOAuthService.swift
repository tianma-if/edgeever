import AuthenticationServices
import CryptoKit
import Foundation
import Security
import UIKit

enum CloudOAuthProvider: String, CaseIterable, Identifiable, Sendable {
    case google
    case apple
    case github

    var id: String { rawValue }

    var displayName: String {
        switch self {
        case .google: return "Google"
        case .apple: return "Apple"
        case .github: return "GitHub"
        }
    }
}

struct CloudPkceMaterial: Equatable, Sendable {
    let codeVerifier: String
    let codeChallenge: String
    let state: String
}

struct CloudOAuthExchangeResult: Equatable, Sendable {
    let instanceUrl: String
    let sessionToken: String
}

enum CloudOAuthError: Error, Equatable, LocalizedError, Sendable {
    case cancelled
    case stateMismatch
    case missingCallback
    case providerError(String)
    case exchangeFailed(String)
    case randomGenerationFailed
    case presentationUnavailable

    var errorDescription: String? {
        switch self {
        case .cancelled:
            return nil
        case .stateMismatch:
            return "Sign-in verification failed. Please try again."
        case .missingCallback, .presentationUnavailable, .randomGenerationFailed:
            return "Sign-in did not complete. Please try again."
        case let .providerError(code), let .exchangeFailed(code):
            return "Sign-in failed (\(code)). Please try again."
        }
    }
}

enum CloudOAuthService {
    static let defaultCloudOrigin = "https://app.edgeever.app"
    static let redirectURI = "edgeever://auth/callback"
    static let callbackScheme = "edgeever"

    static func base64UrlEncode(_ data: Data) -> String {
        data.base64EncodedString()
            .replacingOccurrences(of: "+", with: "-")
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: "=", with: "")
    }

    static func sha256Base64Url(_ input: String) -> String {
        let digest = SHA256.hash(data: Data(input.utf8))
        return base64UrlEncode(Data(digest))
    }

    static func randomBytes(count: Int) throws -> Data {
        var bytes = Data(count: count)
        let status = bytes.withUnsafeMutableBytes { ptr -> OSStatus in
            guard let base = ptr.baseAddress else { return errSecParam }
            return SecRandomCopyBytes(kSecRandomDefault, count, base)
        }
        guard status == errSecSuccess else {
            throw CloudOAuthError.randomGenerationFailed
        }
        return bytes
    }

    static func createPkceMaterial() throws -> CloudPkceMaterial {
        let verifier = base64UrlEncode(try randomBytes(count: 32))
        let challenge = sha256Base64Url(verifier)
        let state = base64UrlEncode(try randomBytes(count: 24))
        return CloudPkceMaterial(codeVerifier: verifier, codeChallenge: challenge, state: state)
    }

    static func buildAuthURL(
        provider: CloudOAuthProvider,
        codeChallenge: String,
        state: String,
        locale: String? = nil,
        cloudOrigin: String = defaultCloudOrigin
    ) -> URL {
        let origin = cloudOrigin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        var components = URLComponents(string: "\(origin)/_cloud/auth/native/start")!
        var items: [URLQueryItem] = [
            .init(name: "client", value: "mobile"),
            .init(name: "provider", value: provider.rawValue),
            .init(name: "redirect_uri", value: redirectURI),
            .init(name: "code_challenge", value: codeChallenge),
            .init(name: "code_challenge_method", value: "S256"),
            .init(name: "state", value: state),
        ]
        if let locale = locale?.trimmingCharacters(in: .whitespacesAndNewlines), !locale.isEmpty {
            items.append(.init(name: "locale", value: locale))
        }
        components.queryItems = items
        return components.url!
    }

    static func parseCallbackURL(_ url: URL, expectedState: String) -> Result<String, CloudOAuthError> {
        guard url.scheme?.lowercased() == callbackScheme,
              url.host?.lowercased() == "auth",
              url.path == "/callback",
              let components = URLComponents(url: url, resolvingAgainstBaseURL: false)
        else {
            return .failure(.missingCallback)
        }
        let query = Dictionary(
            (components.queryItems ?? []).compactMap { item -> (String, String)? in
                guard let value = item.value else { return nil }
                return (item.name, value)
            },
            uniquingKeysWith: { _, latest in latest }
        )
        let returnedState = query["state"] ?? ""
        guard !returnedState.isEmpty, returnedState == expectedState else {
            return .failure(.stateMismatch)
        }
        if let err = query["error"]?.trimmingCharacters(in: .whitespacesAndNewlines), !err.isEmpty {
            return .failure(err == "access_denied" ? .cancelled : .providerError(err))
        }
        guard let code = query["code"]?.trimmingCharacters(in: .whitespacesAndNewlines), !code.isEmpty else {
            return .failure(.missingCallback)
        }
        return .success(code)
    }

    static func exchangeCode(
        code: String,
        codeVerifier: String,
        deviceId: String? = nil,
        userAgent: String = "EdgeEver Mobile (iPhone; iOS)",
        cloudOrigin: String = defaultCloudOrigin,
        session: URLSession = .shared
    ) async throws -> CloudOAuthExchangeResult {
        let origin = cloudOrigin.trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        guard let url = URL(string: "\(origin)/_cloud/auth/native/exchange") else {
            throw CloudOAuthError.exchangeFailed("invalid_origin")
        }
        struct ExchangeBody: Encodable {
            let code: String
            let codeVerifier: String
            let redirectUri: String
            let deviceId: String?
        }
        struct ExchangeResponse: Decodable {
            let ok: Bool?
            let instanceUrl: String?
            let sessionToken: String?
            let error: String?
        }

        var request = URLRequest(url: url)
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.setValue(userAgent, forHTTPHeaderField: "User-Agent")
        request.httpBody = try JSONEncoder().encode(
            ExchangeBody(
                code: code,
                codeVerifier: codeVerifier,
                redirectUri: redirectURI,
                deviceId: deviceId
            )
        )

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw CloudOAuthError.exchangeFailed("invalid_response")
        }
        let payload = try? JSONDecoder().decode(ExchangeResponse.self, from: data)
        guard (200 ..< 300).contains(http.statusCode),
              payload?.ok == true,
              let instanceUrl = payload?.instanceUrl?.trimmingCharacters(in: .whitespacesAndNewlines),
              !instanceUrl.isEmpty,
              let sessionToken = payload?.sessionToken?.trimmingCharacters(in: .whitespacesAndNewlines),
              !sessionToken.isEmpty
        else {
            throw CloudOAuthError.exchangeFailed(payload?.error ?? "http_\(http.statusCode)")
        }
        return CloudOAuthExchangeResult(
            instanceUrl: instanceUrl.trimmingCharacters(in: CharacterSet(charactersIn: "/")),
            sessionToken: sessionToken
        )
    }

    @MainActor
    static func runAuthSession(
        provider: CloudOAuthProvider,
        locale: String? = nil,
        cloudOrigin: String = defaultCloudOrigin
    ) async throws -> CloudOAuthExchangeResult {
        let pkce = try createPkceMaterial()
        let authURL = buildAuthURL(
            provider: provider,
            codeChallenge: pkce.codeChallenge,
            state: pkce.state,
            locale: locale,
            cloudOrigin: cloudOrigin
        )

        let callbackURL: URL = try await withCheckedThrowingContinuation { continuation in
            let providerContext = WebAuthPresentationContextProvider()
            let authSession = ASWebAuthenticationSession(
                url: authURL,
                callbackURLScheme: callbackScheme
            ) { url, error in
                // Retain presentation context until completion fires.
                _ = providerContext
                if let error {
                    let nsError = error as NSError
                    if nsError.domain == ASWebAuthenticationSessionErrorDomain,
                       nsError.code == ASWebAuthenticationSessionError.canceledLogin.rawValue
                    {
                        continuation.resume(throwing: CloudOAuthError.cancelled)
                    } else {
                        continuation.resume(throwing: CloudOAuthError.providerError(nsError.localizedDescription))
                    }
                    return
                }
                guard let url else {
                    continuation.resume(throwing: CloudOAuthError.missingCallback)
                    return
                }
                continuation.resume(returning: url)
            }
            authSession.presentationContextProvider = providerContext
            authSession.prefersEphemeralWebBrowserSession = false
            if !authSession.start() {
                continuation.resume(throwing: CloudOAuthError.presentationUnavailable)
            }
        }

        let code = try parseCallbackURL(callbackURL, expectedState: pkce.state).get()
        let deviceId = try? DeviceId.getOrCreate()
        let userAgent = UIDevice.current.userInterfaceIdiom == .pad
            ? "EdgeEver (iPad; iOS)"
            : "EdgeEver Mobile (iPhone; iOS)"
        return try await exchangeCode(
            code: code,
            codeVerifier: pkce.codeVerifier,
            deviceId: deviceId,
            userAgent: userAgent,
            cloudOrigin: cloudOrigin
        )
    }
}

@MainActor
private final class WebAuthPresentationContextProvider: NSObject, ASWebAuthenticationPresentationContextProviding {
    func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor {
        let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
        if let active = scenes.first(where: { $0.activationState == .foregroundActive }),
           let keyWindow = active.windows.first(where: { $0.isKeyWindow }) ?? active.windows.first
        {
            return keyWindow
        }
        if let fallback = scenes.first?.windows.first {
            return fallback
        }
        return ASPresentationAnchor()
    }
}
