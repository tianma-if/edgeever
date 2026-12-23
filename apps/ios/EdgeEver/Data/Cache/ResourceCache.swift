import Foundation
import CryptoKit

actor ResourceCache {
    private let directory: URL
    private let thumbnailDirectory: URL
    private let maxBytes: Int64 = 200 * 1024 * 1024
    private let maxThumbnails = 120

    init() {
        let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first!
        directory = base.appendingPathComponent("resource-cache", isDirectory: true)
        thumbnailDirectory = base.appendingPathComponent("video-thumbnails", isDirectory: true)
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: thumbnailDirectory, withIntermediateDirectories: true)
    }

    func fileURL(for resourceId: String) -> URL {
        let safe = resourceId.replacingOccurrences(of: "/", with: "_")
        return directory.appendingPathComponent(safe)
    }

    func dataURL(for resourceId: String, data: Data, mimeType: String) throws -> String {
        let url = fileURL(for: resourceId)
        try data.write(to: url, options: .atomic)
        let base64 = data.base64EncodedString()
        return "data:\(mimeType);base64,\(base64)"
    }

    func cachedData(for resourceId: String) -> Data? {
        let url = fileURL(for: resourceId)
        return try? Data(contentsOf: url)
    }

    func videoThumbnailFileURL(for resourceId: String) -> URL {
        let safe = resourceId
            .replacingOccurrences(of: "/", with: "_")
            .replacingOccurrences(of: ":", with: "_")
        return thumbnailDirectory.appendingPathComponent("\(safe).jpg")
    }

    func cachedVideoThumbnailData(for resourceId: String) -> Data? {
        let url = videoThumbnailFileURL(for: resourceId)
        guard Self.nonEmptyFileExists(at: url) else { return nil }
        return try? Data(contentsOf: url)
    }

    func storeVideoThumbnailData(_ data: Data, for resourceId: String) {
        guard !data.isEmpty else { return }
        try? FileManager.default.createDirectory(at: thumbnailDirectory, withIntermediateDirectories: true)
        let url = videoThumbnailFileURL(for: resourceId)
        try? data.write(to: url, options: .atomic)
        pruneVideoThumbnailsIfNeeded()
    }

    private func pruneVideoThumbnailsIfNeeded() {
        let keys: [URLResourceKey] = [.contentModificationDateKey, .isRegularFileKey]
        guard let urls = try? FileManager.default.contentsOfDirectory(
            at: thumbnailDirectory,
            includingPropertiesForKeys: keys,
            options: [.skipsHiddenFiles]
        ) else { return }
        let files = urls.filter { (try? $0.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true }
        guard files.count > maxThumbnails else { return }
        let sorted = files.sorted { lhs, rhs in
            let lDate = (try? lhs.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            let rDate = (try? rhs.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
            return lDate < rDate
        }
        for url in sorted.prefix(files.count - maxThumbnails) {
            try? FileManager.default.removeItem(at: url)
        }
    }

    func cachedVideoFileURL(for resourceId: String, filename: String, mimeType: String? = nil) -> URL? {
        let safe = resourceId.replacingOccurrences(of: "/", with: "_")
        let ext = Self.preferredVideoExtension(filename: filename, mimeType: mimeType)
        let extURL = directory.appendingPathComponent("\(safe).\(ext)")
        if Self.nonEmptyFileExists(at: extURL) {
            return extURL
        }
        let rawURL = fileURL(for: resourceId)
        guard Self.nonEmptyFileExists(at: rawURL) else {
            return nil
        }
        try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        if !FileManager.default.fileExists(atPath: extURL.path) {
            do {
                try FileManager.default.linkItem(at: rawURL, to: extURL)
            } catch {
                try? FileManager.default.copyItem(at: rawURL, to: extURL)
            }
        }
        return Self.nonEmptyFileExists(at: extURL) ? extURL : nil
    }

    private static func nonEmptyFileExists(at url: URL) -> Bool {
        guard let values = try? url.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]),
              values.isRegularFile == true,
              let size = values.fileSize,
              size > 0
        else { return false }
        return true
    }

    private static func preferredVideoExtension(filename: String, mimeType: String?) -> String {
        let rawExt = (filename as NSString).pathExtension
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()
        if !rawExt.isEmpty {
            return rawExt
        }
        let mime = (mimeType ?? "")
            .split(separator: ";", maxSplits: 1)
            .first?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased() ?? ""
        switch mime {
        case "video/quicktime": return "mov"
        case "video/x-m4v": return "m4v"
        case "video/webm": return "webm"
        case "video/ogg": return "ogv"
        case "video/3gpp": return "3gp"
        case "video/x-matroska": return "mkv"
        case "video/x-msvideo": return "avi"
        default: return "mp4"
        }
    }

    static func resourceId(from source: String) -> String? {
        // /api/v1/resources/:id or .../blob
        guard let url = URL(string: source, relativeTo: URL(string: "https://placeholder.local")) else { return nil }
        let parts = url.path.split(separator: "/").map(String.init)
        if let idx = parts.firstIndex(of: "resources"), idx + 1 < parts.count {
            return parts[idx + 1]
        }
        return nil
    }

    /// Match Android `normalizeProtectedResourcePath` — ensure blob route.
    static func normalizeProtectedResourcePath(_ source: String, baseURL: URL?) -> String {
        var path = source
        if let base = baseURL?.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")),
           path.hasPrefix(base + "/")
        {
            path = String(path.dropFirst(base.count))
        }
        if path.hasPrefix("http://") || path.hasPrefix("https://"),
           let url = URL(string: path)
        {
            path = url.path
        }
        guard path.hasPrefix("/api/v1/resources/") else { return path }
        if path.range(of: #"/blob(?:$|[?#])"#, options: .regularExpression) != nil {
            return path
        }
        if let match = path.range(of: #"^/api/v1/resources/[^/?#]+"#, options: .regularExpression) {
            return String(path[match]) + "/blob"
        }
        return path
    }

    static func isProtectedResourceSource(_ source: String, baseURL: URL?) -> Bool {
        // Match Android / editor JS: any path that points at the protected resources API.
        if source.hasPrefix("/api/v1/resources/") { return true }
        if source.contains("/api/v1/resources/") { return true }
        if let base = baseURL?.absoluteString.trimmingCharacters(in: CharacterSet(charactersIn: "/")),
           source.hasPrefix(base + "/api/v1/resources/")
        {
            return true
        }
        return false
    }
}
