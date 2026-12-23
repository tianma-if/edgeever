import Foundation

/// Zero-PII daily anonymous installation counter sent to https://cloud.edgeever.org/v1/ping.
/// Stores only a randomly generated opaque install_id, coarse deployment/runtime enums,
/// and last-sent UTC day in UserDefaults; never attaches accounts, domains, notes, IPs, or login DeviceId.
actor TelemetryReporter {
    static let shared = TelemetryReporter()

    private static let endpoint = URL(string: "https://cloud.edgeever.org/v1/ping")!
    private static let appId = "edgeever"
    private static let installIdKey = "edgeever.telemetry.installId"
    private static let lastSentDayKey = "edgeever.telemetry.lastSentDay"
    private static let lastFingerprintKey = "edgeever.telemetry.lastFingerprint"
    private static let lastDeploymentKey = "edgeever.telemetry.lastDeployment"
    private static let lastServerRuntimeKey = "edgeever.telemetry.lastServerRuntime"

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
        let deployment: String
        let server_runtime: String
    }

    private struct HealthProbeResponse: Decodable {
        let runtime: String?
        let deploymentRuntime: String?
        let containerImageSource: String?
    }

    private var inFlight = false

    func reportIfNeeded(instanceBaseUrl: String? = nil) async {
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

        let cachedDeployment = defaults.string(forKey: Self.lastDeploymentKey) ?? "unknown"
        let cachedRuntime = defaults.string(forKey: Self.lastServerRuntimeKey) ?? "unknown"
        let classified = Self.classifyTarget(instanceBaseUrl, fallbackDeployment: cachedDeployment, fallbackRuntime: cachedRuntime)
        var serverRuntime = classified.inferredRuntime
        if let origin = classified.origin,
           (classified.deployment == "self_hosted" || classified.deployment == "self_hosted_lan"),
           serverRuntime == "unknown" {
            let probed = await Self.probeServerRuntime(origin: origin)
            if probed != "unknown" {
                serverRuntime = probed
            } else if cachedDeployment == classified.deployment && !cachedRuntime.isEmpty {
                serverRuntime = cachedRuntime
            }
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
            locale: locale,
            deployment: classified.deployment,
            server_runtime: serverRuntime
        )

        let today = Self.utcDayString()
        let fingerprint = "\(payload.client)|\(payload.os)|\(payload.os_version)|\(payload.arch)|\(payload.app_version)|\(payload.locale)|\(payload.deployment)|\(payload.server_runtime)"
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
                defaults.set(payload.deployment, forKey: Self.lastDeploymentKey)
                defaults.set(payload.server_runtime, forKey: Self.lastServerRuntimeKey)
            }
        } catch {
            // Cache LAN/server runtime discovery so next time the device is online it reports accurately.
            if serverRuntime != "unknown" {
                defaults.set(payload.deployment, forKey: Self.lastDeploymentKey)
                defaults.set(serverRuntime, forKey: Self.lastServerRuntimeKey)
            }
        }
        #endif
    }

    private static func classifyTarget(
        _ rawUrl: String?,
        fallbackDeployment: String,
        fallbackRuntime: String
    ) -> (deployment: String, inferredRuntime: String, origin: String?) {
        let trimmed = (rawUrl ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            return (fallbackDeployment.isEmpty ? "unknown" : fallbackDeployment,
                    fallbackRuntime.isEmpty ? "unknown" : fallbackRuntime,
                    nil)
        }
        let withScheme = trimmed.lowercased().hasPrefix("http://") || trimmed.lowercased().hasPrefix("https://")
            ? trimmed
            : "https://\(trimmed)"
        guard let url = URL(string: withScheme), let rawHost = url.host?.lowercased(), !rawHost.isEmpty else {
            return ("unknown", "unknown", nil)
        }
        let host = rawHost.hasSuffix(".") ? String(rawHost.dropLast()) : rawHost
        let portPart = url.port.map { ":\($0)" } ?? ""
        let origin = "\(url.scheme ?? "https")://\(rawHost)\(portPart)"

        if host == "app.edgeever.app" || host.hasSuffix(".edgeever.app") {
            return ("cloud", "cloud", origin)
        }
        if isPrivateOrLanHost(host) {
            return ("self_hosted_lan", "unknown", origin)
        }
        let inferred = host.hasSuffix(".workers.dev") ? "cloudflare" : "unknown"
        return ("self_hosted", inferred, origin)
    }

    private static func isPrivateOrLanHost(_ rawHost: String) -> Bool {
        let host = rawHost.trimmingCharacters(in: CharacterSet(charactersIn: "[]"))
        if host == "localhost" || host == "::1" || host == "0.0.0.0" || !host.contains(".") {
            return true
        }
        let lanSuffixes = [".local", ".lan", ".home", ".home.arpa", ".internal", ".localdomain", ".ts.net"]
        if lanSuffixes.contains(where: { host.hasSuffix($0) }) {
            return true
        }
        if host.contains(":") {
            return host.hasPrefix("fc") || host.hasPrefix("fd") || host.hasPrefix("fe8") || host.hasPrefix("fe9") || host.hasPrefix("fea") || host.hasPrefix("feb")
        }
        let octets = host.split(separator: ".").compactMap { Int($0) }
        if octets.count == 4 {
            let a = octets[0], b = octets[1]
            if a == 10 || a == 127 || a == 0 { return true }
            if a == 192 && b == 168 { return true }
            if a == 172 && (16...31).contains(b) { return true }
            if a == 169 && b == 254 { return true }
            if a == 100 && (64...127).contains(b) { return true }
        }
        return false
    }

    private static func probeServerRuntime(origin: String) async -> String {
        guard let url = URL(string: "\(origin)/api/health") else { return "unknown" }
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.timeoutInterval = 3
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
                return "unknown"
            }
            let decoded = try JSONDecoder().decode(HealthProbeResponse.self, from: data)
            if let explicit = decoded.deploymentRuntime?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
               ["docker", "cloudflare", "bun", "node", "binary", "kubernetes"].contains(explicit) {
                return explicit
            }
            let rt = decoded.runtime?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
            if rt == "cloudflare-workers" || rt == "cloudflare" { return "cloudflare" }
            if rt == "self-hosted-bun" {
                let img = decoded.containerImageSource?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
                return (!img.isEmpty && img != "unknown") ? "docker" : "bun"
            }
            return "unknown"
        } catch {
            return "unknown"
        }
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
