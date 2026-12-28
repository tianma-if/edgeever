import Foundation

/// Zero-PII daily anonymous installation counter + self-hosted instance relay sent to
/// https://cloud.edgeever.org/v1/ping. Self-hosted servers themselves make zero outbound
/// telemetry requests; iOS caches the server's anonymous descriptor from /api/health and
/// relays it when online (covering air-gapped / LAN servers too).
actor TelemetryReporter {
    static let shared = TelemetryReporter()

    private static let endpoint = URL(string: "https://cloud.edgeever.org/v1/ping")!
    private static let appId = "edgeever"
    private static let installIdKey = "edgeever.telemetry.installId"
    private static let lastSentDayKey = "edgeever.telemetry.lastSentDay"
    private static let lastFingerprintKey = "edgeever.telemetry.lastFingerprint"
    private static let lastDeploymentKey = "edgeever.telemetry.lastDeployment"
    private static let lastServerRuntimeKey = "edgeever.telemetry.lastServerRuntime"
    private static let lastInstanceOriginKey = "edgeever.telemetry.lastInstanceOrigin"
    private static let lastInstanceIdKey = "edgeever.telemetry.lastInstanceId"
    private static let lastServerVersionKey = "edgeever.telemetry.lastServerVersion"
    private static let lastInstanceSentDayKey = "edgeever.telemetry.lastInstanceSentDay"
    private static let lastInstanceFingerprintKey = "edgeever.telemetry.lastInstanceFingerprint"

    private static let selfHostedRuntimes: Set<String> = [
        "cloudflare", "docker", "node", "bun", "binary", "kubernetes", "other"
    ]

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
        let instance_id: String?
    }

    private struct InstancePingPayload: Encodable {
        let kind: String
        let app_id: String
        let instance_id: String
        let runtime: String
        let server_version: String
        let active_users_30d: Int
        let total_users: Int
    }

    private struct HealthProbeResponse: Decodable {
        let runtime: String?
        let deploymentRuntime: String?
        let containerImageSource: String?
        let serverVersion: String?
        let telemetryInstanceId: String?
    }

    private struct ProbedServerInfo {
        let instanceId: String?
        let runtime: String
        let serverVersion: String
    }

    private var inFlight = false

    func reportIfNeeded(instanceBaseUrl: String? = nil, authToken: String? = nil) async {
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
        let cachedOrigin = defaults.string(forKey: Self.lastInstanceOriginKey)
        let classified = Self.classifyTarget(instanceBaseUrl, fallbackDeployment: cachedDeployment, fallbackRuntime: cachedRuntime)
        let sameOriginCache = classified.origin != nil && cachedOrigin == classified.origin
        var serverRuntime = classified.inferredRuntime
        var probedInstanceId: String? = nil
        var probedServerVersion = "unknown"

        let trimmedToken = authToken?.trimmingCharacters(in: .whitespacesAndNewlines)
        let nonEmptyToken = (trimmedToken?.isEmpty == false) ? trimmedToken : nil

        if let origin = classified.origin,
           (classified.deployment == "cloud" || classified.deployment == "self_hosted" || classified.deployment == "self_hosted_lan") {
            let isUnifiedCloud = Self.isUnifiedCloudOrigin(origin)
            let shouldProbe = classified.deployment != "cloud" || !isUnifiedCloud || nonEmptyToken != nil
            if shouldProbe {
                let probed = await Self.probeServerTelemetry(
                    origin: origin,
                    authToken: classified.deployment == "cloud" ? nonEmptyToken : nil
                )
                if classified.deployment != "cloud" {
                    if probed.runtime != "unknown" {
                        serverRuntime = probed.runtime
                    } else if serverRuntime == "unknown" && cachedDeployment == classified.deployment && !cachedRuntime.isEmpty {
                        serverRuntime = cachedRuntime
                    }
                }
                probedInstanceId = probed.instanceId
                probedServerVersion = probed.serverVersion
            }
        }

        let resolvedInstanceId: String? = {
            if classified.deployment == "local" { return nil }
            if let probedInstanceId { return probedInstanceId }
            if sameOriginCache || (cachedOrigin == nil && cachedDeployment == classified.deployment) {
                let cached = defaults.string(forKey: Self.lastInstanceIdKey)
                return (cached?.isEmpty == false) ? cached : nil
            }
            return nil
        }()

        if let origin = classified.origin {
            defaults.set(origin, forKey: Self.lastInstanceOriginKey)
        }
        if let resolvedInstanceId {
            defaults.set(resolvedInstanceId, forKey: Self.lastInstanceIdKey)
        }
        if probedServerVersion != "unknown" {
            defaults.set(probedServerVersion, forKey: Self.lastServerVersionKey)
        }
        if serverRuntime != "unknown" {
            defaults.set(classified.deployment, forKey: Self.lastDeploymentKey)
            defaults.set(serverRuntime, forKey: Self.lastServerRuntimeKey)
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
            server_runtime: serverRuntime,
            instance_id: resolvedInstanceId
        )

        let today = Self.utcDayString()
        let fingerprint = "\(payload.client)|\(payload.os)|\(payload.os_version)|\(payload.arch)|\(payload.app_version)|\(payload.locale)|\(payload.deployment)|\(payload.server_runtime)|\(payload.instance_id ?? "")"
        let lastDay = defaults.string(forKey: Self.lastSentDayKey) ?? ""
        let lastFp = defaults.string(forKey: Self.lastFingerprintKey) ?? ""
        if lastDay != today || lastFp != fingerprint {
            if await Self.postPayload(payload) {
                defaults.set(today, forKey: Self.lastSentDayKey)
                defaults.set(fingerprint, forKey: Self.lastFingerprintKey)
                defaults.set(payload.deployment, forKey: Self.lastDeploymentKey)
                defaults.set(payload.server_runtime, forKey: Self.lastServerRuntimeKey)
            }
        }

        if classified.deployment == "self_hosted" || classified.deployment == "self_hosted_lan" {
            let relayInstanceId = resolvedInstanceId
            let candidateRuntime = Self.selfHostedRuntimes.contains(serverRuntime)
                ? serverRuntime
                : (Self.selfHostedRuntimes.contains(cachedRuntime) ? cachedRuntime : nil)
            let relayVersion = probedServerVersion != "unknown"
                ? probedServerVersion
                : (defaults.string(forKey: Self.lastServerVersionKey) ?? "unknown")

            if let relayInstanceId, !relayInstanceId.isEmpty, let relayRuntime = candidateRuntime {
                let instancePayload = InstancePingPayload(
                    kind: "instance",
                    app_id: Self.appId,
                    instance_id: relayInstanceId,
                    runtime: relayRuntime,
                    server_version: relayVersion.isEmpty ? "unknown" : relayVersion,
                    active_users_30d: 0,
                    total_users: 0
                )
                let instFp = "\(instancePayload.runtime)|\(instancePayload.server_version)|0|0"
                let lastInstDay = defaults.string(forKey: Self.lastInstanceSentDayKey) ?? ""
                let lastInstFp = defaults.string(forKey: Self.lastInstanceFingerprintKey) ?? ""
                if lastInstDay != today || lastInstFp != instFp {
                    if await Self.postPayload(instancePayload) {
                        defaults.set(today, forKey: Self.lastInstanceSentDayKey)
                        defaults.set(instFp, forKey: Self.lastInstanceFingerprintKey)
                    }
                }
            }
        }
        #endif
    }

    private static func postPayload<T: Encodable>(_ payload: T) async -> Bool {
        guard let body = try? JSONEncoder().encode(payload) else { return false }
        var request = URLRequest(url: Self.endpoint)
        request.httpMethod = "POST"
        request.timeoutInterval = 8
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = body
        do {
            let (_, response) = try await URLSession.shared.data(for: request)
            if let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) {
                return true
            }
            return false
        } catch {
            return false
        }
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

    private static func isUnifiedCloudOrigin(_ origin: String) -> Bool {
        guard let host = URL(string: origin)?.host?.lowercased() else { return false }
        let normalized = host.hasSuffix(".") ? String(host.dropLast()) : host
        return normalized == "app.edgeever.app"
    }

    private static func probeServerTelemetry(origin: String, authToken: String? = nil) async -> ProbedServerInfo {
        guard let url = URL(string: "\(origin)/api/health") else {
            return ProbedServerInfo(instanceId: nil, runtime: "unknown", serverVersion: "unknown")
        }
        var req = URLRequest(url: url)
        req.httpMethod = "GET"
        req.timeoutInterval = 3
        req.setValue("application/json", forHTTPHeaderField: "Accept")
        if let authToken, !authToken.isEmpty {
            req.setValue("Bearer \(authToken)", forHTTPHeaderField: "Authorization")
        }
        do {
            let (data, response) = try await URLSession.shared.data(for: req)
            guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
                return ProbedServerInfo(instanceId: nil, runtime: "unknown", serverVersion: "unknown")
            }
            let decoded = try JSONDecoder().decode(HealthProbeResponse.self, from: data)
            var runtime = "unknown"
            if let explicit = decoded.deploymentRuntime?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased(),
               Self.selfHostedRuntimes.contains(explicit) {
                runtime = explicit
            } else {
                let rt = decoded.runtime?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
                if rt == "cloudflare-workers" || rt == "cloudflare" {
                    runtime = "cloudflare"
                } else if rt == "self-hosted-bun" {
                    let img = decoded.containerImageSource?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() ?? ""
                    runtime = (!img.isEmpty && img != "unknown") ? "docker" : "bun"
                }
            }
            let rawId = decoded.telemetryInstanceId?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let instanceId = (rawId.count >= 8 && rawId.count <= 64) ? rawId : nil
            let rawVer = decoded.serverVersion?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let serverVersion = rawVer.isEmpty ? "unknown" : rawVer
            return ProbedServerInfo(instanceId: instanceId, runtime: runtime, serverVersion: serverVersion)
        } catch {
            return ProbedServerInfo(instanceId: nil, runtime: "unknown", serverVersion: "unknown")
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
