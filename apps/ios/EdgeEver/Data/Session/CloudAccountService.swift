import Foundation

struct CloudLinkedIdentity: Codable, Equatable, Sendable, Identifiable {
    let provider: String
    let email: String?
    let displayName: String?
    let linkedAt: String?

    var id: String { provider }
}

struct CloudAccountStatus: Codable, Equatable, Sendable {
    struct Account: Codable, Equatable, Sendable {
        let id: String
        let email: String
        let locale: String?
        let marketingConsent: Bool?
        let identities: [CloudLinkedIdentity]?
    }

    struct Tenant: Codable, Equatable, Sendable {
        let id: String?
        let handle: String?
        let status: String?
        let effectiveStatus: String?
        let planCode: String?
        let storageQuotaBytes: Int?
        let storageUsedBytes: Int?
        let readOnly: Bool?
        let trialEndsAt: String?
        let trialDaysRemaining: Int?
        let isTrialing: Bool?
        let gracePeriodEndsAt: String?
        let readonlyEndsAt: String?
    }

    struct Subscription: Codable, Equatable, Sendable {
        let id: String?
        let provider: String?
        let status: String?
        let billingCycle: String?
        let currentPeriodEnd: String?
        let daysRemaining: Int?
    }

    let ok: Bool
    let account: Account
    let tenant: Tenant?
    let subscription: Subscription?
}

struct CloudAccountError: Error, LocalizedError, Equatable, Sendable {
    let status: Int
    let code: String
    let message: String

    var errorDescription: String? { message }
}

enum CloudPlanKind: String, Equatable, Sendable {
    case suspended
    case readonly
    case grace
    case trial
    case free
    case ultra
    case pro
    case cloud
}

struct CloudPlanSummary: Equatable, Sendable {
    let kind: CloudPlanKind
    let dateLabel: String?
    let daysRemaining: Int?
    let storageUsedBytes: Int?
    let storageQuotaBytes: Int?
    let readOnly: Bool
    let isAlert: Bool
}

enum CloudAccountService {
    private static let managedCloudHost = "app.edgeever.app"

    static func isManagedCloudOrigin(_ baseUrl: String?) -> Bool {
        guard let trimmed = baseUrl?.trimmingCharacters(in: .whitespacesAndNewlines),
              !trimmed.isEmpty,
              let url = URL(string: trimmed),
              let host = url.host?.lowercased()
        else { return false }
        return host == managedCloudHost || host.hasSuffix(".edgeever.app")
    }

    private static func originURL(from baseUrl: String) throws -> String {
        guard let parsed = URL(string: baseUrl.trimmingCharacters(in: .whitespacesAndNewlines)),
              let scheme = parsed.scheme,
              let host = parsed.host
        else {
            throw CloudAccountError(status: 0, code: "invalid_origin", message: "Invalid instance URL.")
        }
        if let port = parsed.port {
            return "\(scheme)://\(host):\(port)"
        }
        return "\(scheme)://\(host)"
    }

    private static func performJSON<T: Decodable>(
        baseUrl: String,
        token: String,
        path: String,
        method: String = "GET",
        body: Data? = nil,
        session: URLSession = .shared
    ) async throws -> T {
        let origin = try originURL(from: baseUrl)
        guard let url = URL(string: origin + path) else {
            throw CloudAccountError(status: 0, code: "invalid_url", message: "Invalid request URL.")
        }
        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = body
        }

        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw CloudAccountError(status: -1, code: "invalid_response", message: "Invalid response.")
        }

        if !(200 ..< 300).contains(http.statusCode) {
            let parsed = try? JSONSerialization.jsonObject(with: data) as? [String: Any]
            let errObj = parsed?["error"] as? [String: Any]
            let code = (parsed?["error"] as? String)
                ?? (errObj?["code"] as? String)
                ?? "http_\(http.statusCode)"
            let message = (parsed?["message"] as? String)
                ?? (errObj?["message"] as? String)
                ?? code
            throw CloudAccountError(status: http.statusCode, code: code, message: message)
        }

        return try JSONDecoder().decode(T.self, from: data)
    }

    private static func formatISODatePrefix(_ iso: String?) -> String? {
        guard let trimmed = iso?.trimmingCharacters(in: .whitespacesAndNewlines),
              trimmed.count >= 10
        else { return nil }
        return String(trimmed.prefix(10))
    }

    private static func computeDaysRemaining(from iso: String?, now: Date) -> Int? {
        guard let trimmed = iso?.trimmingCharacters(in: .whitespacesAndNewlines),
              !trimmed.isEmpty
        else { return nil }
        let fractional = ISO8601DateFormatter()
        fractional.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        let standard = ISO8601DateFormatter()
        guard let date = fractional.date(from: trimmed) ?? standard.date(from: trimmed) else {
            return nil
        }
        return max(0, Int(ceil(date.timeIntervalSince(now) / 86_400.0)))
    }

    static func resolvePlanSummary(
        status: CloudAccountStatus?,
        session: MobileSession?,
        now: Date = Date()
    ) -> CloudPlanSummary {
        let tenant = status?.tenant
        let sub = status?.subscription
        let effective = (tenant?.effectiveStatus ?? tenant?.status)?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
        let readOnly = tenant?.readOnly == true || session?.readOnly == true || effective == "readonly_export"
        let storageQuotaBytes = tenant?.storageQuotaBytes ?? session?.storageQuotaBytes
        let storageUsedBytes = tenant?.storageUsedBytes ?? session?.storageUsedBytes

        if effective == "suspended" {
            return CloudPlanSummary(
                kind: .suspended,
                dateLabel: nil,
                daysRemaining: nil,
                storageUsedBytes: storageUsedBytes,
                storageQuotaBytes: storageQuotaBytes,
                readOnly: true,
                isAlert: true
            )
        }

        if readOnly {
            return CloudPlanSummary(
                kind: .readonly,
                dateLabel: formatISODatePrefix(tenant?.readonlyEndsAt),
                daysRemaining: nil,
                storageUsedBytes: storageUsedBytes,
                storageQuotaBytes: storageQuotaBytes,
                readOnly: true,
                isAlert: true
            )
        }

        if effective == "grace_period" {
            return CloudPlanSummary(
                kind: .grace,
                dateLabel: formatISODatePrefix(tenant?.gracePeriodEndsAt),
                daysRemaining: computeDaysRemaining(from: tenant?.gracePeriodEndsAt, now: now),
                storageUsedBytes: storageUsedBytes,
                storageQuotaBytes: storageQuotaBytes,
                readOnly: false,
                isAlert: true
            )
        }

        let isTrialing = tenant?.isTrialing ?? session?.cloud?.isTrial ?? false
        if isTrialing {
            let trialEndsAt = tenant?.trialEndsAt ?? session?.cloud?.trialEndsAt
            let daysRemaining = tenant?.trialDaysRemaining ?? computeDaysRemaining(from: trialEndsAt, now: now)
            return CloudPlanSummary(
                kind: .trial,
                dateLabel: formatISODatePrefix(trialEndsAt),
                daysRemaining: daysRemaining,
                storageUsedBytes: storageUsedBytes,
                storageQuotaBytes: storageQuotaBytes,
                readOnly: false,
                isAlert: (daysRemaining ?? 99) <= 7
            )
        }

        let planCode = (tenant?.planCode ?? session?.cloud?.planCode)?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        let kind: CloudPlanKind
        switch planCode {
        case "ultra":
            kind = .ultra
        case "pro":
            kind = .pro
        case "free":
            kind = .free
        default:
            kind = .cloud
        }
        let periodEnd = sub?.currentPeriodEnd
        let daysRemaining = sub?.daysRemaining ?? computeDaysRemaining(from: periodEnd, now: now)

        return CloudPlanSummary(
            kind: kind,
            dateLabel: formatISODatePrefix(periodEnd),
            daysRemaining: daysRemaining,
            storageUsedBytes: storageUsedBytes,
            storageQuotaBytes: storageQuotaBytes,
            readOnly: false,
            isAlert: false
        )
    }

    static func fetchStatus(
        baseUrl: String,
        token: String,
        session: URLSession = .shared
    ) async throws -> CloudAccountStatus {
        try await performJSON(
            baseUrl: baseUrl,
            token: token,
            path: "/_cloud/billing/status",
            method: "GET",
            session: session
        )
    }

    static func unlinkIdentity(
        baseUrl: String,
        token: String,
        provider: CloudOAuthProvider,
        session: URLSession = .shared
    ) async throws {
        struct OkPayload: Decodable { let ok: Bool? }
        let _: OkPayload = try await performJSON(
            baseUrl: baseUrl,
            token: token,
            path: "/_cloud/billing/identities/\(provider.rawValue)",
            method: "DELETE",
            session: session
        )
    }

    static func revokeAllSessions(
        baseUrl: String,
        token: String,
        session: URLSession = .shared
    ) async throws {
        struct OkPayload: Decodable { let ok: Bool? }
        let _: OkPayload = try await performJSON(
            baseUrl: baseUrl,
            token: token,
            path: "/_cloud/billing/sessions/revoke-all",
            method: "POST",
            session: session
        )
    }

    static func deleteAccount(
        baseUrl: String,
        token: String,
        confirmEmail: String,
        session: URLSession = .shared
    ) async throws {
        struct DeleteBody: Encodable { let confirmEmail: String }
        struct OkPayload: Decodable { let ok: Bool? }
        let body = try JSONEncoder().encode(DeleteBody(confirmEmail: confirmEmail))
        let _: OkPayload = try await performJSON(
            baseUrl: baseUrl,
            token: token,
            path: "/_cloud/billing/account",
            method: "DELETE",
            body: body,
            session: session
        )
    }
}
