import Foundation

/// Zero-PII daily anonymous installation counter sent to https://cloud.edgeever.org/v1/ping.
/// Stores only a randomly generated opaque install_id and last-sent UTC day in UserDefaults;
/// never attaches accounts, notes, IPs, or login DeviceId.
actor TelemetryReporter {
    static let shared = TelemetryReporter()

    private static let endpoint = URL(string: "https://cloud.edgeever.org/v1/ping")!
    private static let appId = "edgeever"
    private static let installIdKey = "edgeever.telemetry.installId"
    private static let lastSentDayKey = "edgeever.telemetry.lastSentDay"
    private static let lastFingerprintKey = "edgeever.telemetry.lastFingerprint"

    private struct InstallPingPayload: Encodable {
        let kind: String
        let app_id: String
        let install_id: String
        let client: String
        let os: String
        let os_version: String
        let arch: String
        let app_version: String
        let locale: String
    }

    private var inFlight = false

    func reportIfNeeded() async {
        #if DEBUG
        return
        #else
        guard !inFlight else { return }
        inFlight = true
        defer { inFlight = false }

        let defaults = UserDefaults.standard
        let installId: String
        if let existing = defaults.string(forKey: Self.installIdKey), !existing.isEmpty {
            installId = existing
        } else {
            let generated = "ios_\(UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased())"
            defaults.set(generated, forKey: Self.installIdKey)
            installId = generated
        }

        let osVer = ProcessInfo.processInfo.operatingSystemVersion
        let osVersion = "\(osVer.majorVersion).\(osVer.minorVersion)"
        let appVersion = (Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? "unknown"
        let locale = Self.normalizeLocale(Locale.preferredLanguages.first ?? Locale.current.identifier)

        let payload = InstallPingPayload(
            kind: "install",
            app_id: Self.appId,
            install_id: installId,
            client: "ios",
            os: "ios",
            os_version: osVersion,
            arch: "arm64",
            app_version: appVersion.isEmpty ? "unknown" : appVersion,
            locale: locale
        )

        let today = Self.utcDayString()
        let fingerprint = "\(payload.client)|\(payload.os)|\(payload.os_version)|\(payload.arch)|\(payload.app_version)|\(payload.locale)"
        let lastDay = defaults.string(forKey: Self.lastSentDayKey) ?? ""
        let lastFp = defaults.string(forKey: Self.lastFingerprintKey) ?? ""
        if lastDay == today && lastFp == fingerprint {
            return
        }

        guard let body = try? JSONEncoder().encode(payload) else { return }
        var request = URLRequest(url: Self.endpoint)
        request.httpMethod = "POST"
        request.timeoutInterval = 8
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body

        do {
            let (_, response) = try await URLSession.shared.data(for: request)
            if let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) {
                defaults.set(today, forKey: Self.lastSentDayKey)
                defaults.set(fingerprint, forKey: Self.lastFingerprintKey)
            }
        } catch {
            // Best-effort anonymous ping; silently ignore offline or network errors.
        }
        #endif
    }

    private static func utcDayString() -> String {
        let formatter = DateFormatter()
        formatter.calendar = Calendar(identifier: .gregorian)
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.timeZone = TimeZone(secondsFromGMT: 0)
        formatter.dateFormat = "yyyy-MM-dd"
        return formatter.string(from: Date())
    }

    private static func normalizeLocale(_ raw: String) -> String {
        let cleaned = raw
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: "_", with: "-")
        let parts = cleaned.split(separator: "-").map(String.init)
        guard let first = parts.first?.lowercased(), first.count >= 2, first.count <= 3 else {
            return "unknown"
        }
        var region: String?
        for part in parts.dropFirst() {
            if part.count == 2 && part.allSatisfy({ $0.isLetter }) {
                region = part.uppercased()
                break
            }
        }
        if region == nil, parts.count >= 2 {
            let script = parts[1].lowercased()
            if first == "zh" && script == "hans" { region = "CN" }
            if first == "zh" && script == "hant" { region = "TW" }
        }
        return region.map { "\(first)-\($0)" } ?? first
    }
}
