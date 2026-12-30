import Foundation
import UniformTypeIdentifiers

extension APIClient {
    // MARK: - Resources

    func uploadMemoResource(memoId: String, filename: String, mimeType: String, data: Data, sourceModifiedAt: Date? = nil) async throws -> Resource {
        try await uploadMemoResourceParts(
            memoId: memoId,
            filename: filename,
            mimeType: mimeType,
            byteSize: data.count,
            sourceModifiedAt: sourceModifiedAt,
            readPart: { range in data.subdata(in: range) }
        )
    }

    /// Upload a file without retaining the complete attachment in process memory.
    /// The file handle reads only the server-advertised multipart chunk for each request.
    func uploadMemoResource(memoId: String, filename: String, mimeType: String, fileURL: URL) async throws -> Resource {
        let values = try fileURL.resourceValues(forKeys: [.fileSizeKey, .isRegularFileKey, .contentModificationDateKey])
        guard values.isRegularFile == true, let byteSize = values.fileSize, byteSize > 0 else {
            throw APIError(status: 0, code: nil, message: "Attachment file is unavailable")
        }
        let handle = try FileHandle(forReadingFrom: fileURL)
        defer { try? handle.close() }
        return try await uploadMemoResourceParts(
            memoId: memoId,
            filename: filename,
            mimeType: mimeType,
            byteSize: byteSize,
            sourceModifiedAt: values.contentModificationDate,
            readPart: { range in
                try handle.seek(toOffset: UInt64(range.lowerBound))
                let data = try handle.read(upToCount: range.count) ?? Data()
                guard data.count == range.count else {
                    throw APIError(status: 0, code: nil, message: "Attachment file changed while uploading")
                }
                return data
            }
        )
    }

    private func uploadMemoResourceParts(
        memoId: String,
        filename: String,
        mimeType: String,
        byteSize: Int,
        sourceModifiedAt: Date? = nil,
        readPart: (Range<Int>) throws -> Data
    ) async throws -> Resource {
        struct StartBody: Encodable {
            var filename: String
            var mimeType: String
            var byteSize: Int
            var sourceModifiedAt: String?
        }
        struct Upload: Decodable {
            var id: String
            var partSize: Int
            var partCount: Int
        }
        struct StartResponse: Decodable { var upload: Upload }

        let isoSourceModifiedAt = sourceModifiedAt.map {
            $0.formatted(.iso8601)
        }
        let started: StartResponse = try await request(
            path: "/api/v1/memos/\(memoId)/resource-uploads",
            method: "POST",
            body: StartBody(filename: filename, mimeType: mimeType, byteSize: byteSize, sourceModifiedAt: isoSourceModifiedAt)
        )

        do {
            for partNumber in 1 ... started.upload.partCount {
                let start = (partNumber - 1) * started.upload.partSize
                let end = min(start + started.upload.partSize, byteSize)
                let chunk = try readPart(start ..< end)
                var attempt = 0
                while true {
                    do {
                        var partRequest = URLRequest(
                            url: makeURL(path: "/api/v1/resource-uploads/\(started.upload.id)/parts/\(partNumber)")
                        )
                        partRequest.httpMethod = "PUT"
                        partRequest.setValue("application/octet-stream", forHTTPHeaderField: "Content-Type")
                        partRequest.setValue(String(chunk.count), forHTTPHeaderField: "Content-Length")
                        if let token {
                            partRequest.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
                        }
                        partRequest.httpBody = chunk
                        _ = try await performRaw(partRequest)
                        break
                    } catch {
                        attempt += 1
                        let retryable = !(error is APIError)
                            || ((error as? APIError).map { $0.status == 408 || $0.status == 429 || $0.status >= 500 } ?? false)
                        if !retryable || attempt >= 3 { throw error }
                        try await Task.sleep(for: .milliseconds(attempt * 250))
                    }
                }
            }
            let completed: ResourceResponse = try await request(
                path: "/api/v1/resource-uploads/\(started.upload.id)/complete",
                method: "POST",
                body: EmptyBody()
            )
            return completed.resource
        } catch {
            let _: OkResponse? = try? await request(
                path: "/api/v1/resource-uploads/\(started.upload.id)",
                method: "DELETE"
            )
            throw error
        }
    }

    /// Fetch a resource path (usually `/api/v1/resources/:id/blob`) with session auth.
    func getResourceData(path: String) async throws -> (data: Data, mimeType: String) {
        var request = URLRequest(url: makeURL(path: path))
        request.httpMethod = "GET"
        request.setValue("*/*", forHTTPHeaderField: "Accept")
        if let token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError(status: -1, code: nil, message: "Invalid response")
        }
        if http.statusCode == 401 {
            onUnauthorized?()
        }
        guard (200 ..< 300).contains(http.statusCode) else {
            throw APIError(status: http.statusCode, code: nil, message: HTTPURLResponse.localizedString(forStatusCode: http.statusCode))
        }
        let header = http.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream"
        let mimeType = header.split(separator: ";").first.map(String.init)?.trimmingCharacters(in: .whitespacesAndNewlines)
            ?? "application/octet-stream"
        return (data, mimeType)
    }

    /// Download a protected resource directly to a temporary file without retaining
    /// the complete response body in process memory.
    func downloadResourceFile(path: String, suggestedFilename: String) async throws -> URL {
        var request = URLRequest(url: makeURL(path: path))
        request.httpMethod = "GET"
        request.setValue("*/*", forHTTPHeaderField: "Accept")
        if let token {
            request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
        }
        let (temporaryURL, response) = try await session.download(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError(status: -1, code: nil, message: "Invalid response")
        }
        if http.statusCode == 401 {
            onUnauthorized?()
        }
        guard (200 ..< 300).contains(http.statusCode) else {
            throw APIError(
                status: http.statusCode,
                code: nil,
                message: HTTPURLResponse.localizedString(forStatusCode: http.statusCode)
            )
        }

        let filename = Self.resolvedDownloadFilename(
            suggestedFilename: suggestedFilename,
            mimeType: http.mimeType,
            headerDataPrefix: Self.readHeaderPrefix(from: temporaryURL)
        )
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("edgeever-share", isDirectory: true)
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let destination = directory.appendingPathComponent(filename)
        if FileManager.default.fileExists(atPath: destination.path) {
            try FileManager.default.removeItem(at: destination)
        }
        try FileManager.default.moveItem(at: temporaryURL, to: destination)
        return destination
    }

    nonisolated static func resolvedDownloadFilename(
        suggestedFilename: String,
        mimeType: String?,
        headerDataPrefix: Data? = nil
    ) -> String {
        let safeName = suggestedFilename
            .replacingOccurrences(of: "/", with: "_")
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let baseName = safeName.isEmpty ? "resource" : safeName
        let currentExtension = (baseName as NSString).pathExtension.trimmingCharacters(in: .whitespacesAndNewlines)
        if !currentExtension.isEmpty {
            return baseName
        }

        let normalizedMime = mimeType?
            .split(separator: ";", maxSplits: 1)
            .first?
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .lowercased()

        if let normalizedMime, !normalizedMime.isEmpty, normalizedMime != "application/octet-stream" {
            if normalizedMime == "application/pdf" {
                return "\(baseName).pdf"
            }
            if let ext = UTType(mimeType: normalizedMime)?.preferredFilenameExtension, !ext.isEmpty {
                return "\(baseName).\(ext)"
            }
        }

        if let headerDataPrefix, let sniffedExt = PhotoLibrarySaver.sniffedExtension(for: headerDataPrefix) {
            return "\(baseName).\(sniffedExt)"
        }

        return safeName.isEmpty ? "resource.bin" : baseName
    }

    nonisolated private static func readHeaderPrefix(from fileURL: URL, count: Int = 64) -> Data? {
        guard let handle = try? FileHandle(forReadingFrom: fileURL) else { return nil }
        defer { try? handle.close() }
        return try? handle.read(upToCount: count)
    }

    /// Fetch an absolute public URL and return bytes + mime (for file:// WebView display).
    func getPublicURLData(_ absoluteURL: URL) async throws -> (data: Data, mimeType: String) {
        var request = URLRequest(url: absoluteURL)
        request.httpMethod = "GET"
        request.setValue("*/*", forHTTPHeaderField: "Accept")
        let (data, response) = try await session.data(for: request)
        guard let http = response as? HTTPURLResponse else {
            throw APIError(status: -1, code: nil, message: "Invalid response")
        }
        guard (200 ..< 300).contains(http.statusCode) else {
            throw APIError(status: http.statusCode, code: nil, message: HTTPURLResponse.localizedString(forStatusCode: http.statusCode))
        }
        let header = http.value(forHTTPHeaderField: "Content-Type") ?? "application/octet-stream"
        let mimeType = header.split(separator: ";").first.map(String.init)?.trimmingCharacters(in: .whitespacesAndNewlines)
            ?? "application/octet-stream"
        return (data, mimeType)
    }

    func renameResource(id: String, filename: String) async throws -> Resource {
        struct Body: Encodable { var filename: String }
        let response: ResourceResponse = try await request(
            path: "/api/v1/resources/\(id)",
            method: "PATCH",
            body: Body(filename: filename)
        )
        return response.resource
    }

    func deleteResource(id: String) async throws {
        let _: OkResponse = try await request(path: "/api/v1/resources/\(id)", method: "DELETE")
    }
}
