import Foundation
import Photos
import UIKit

enum PhotoLibraryMediaKind: Equatable, Sendable {
    case photo
    case video
}

enum PhotoLibrarySaveError: LocalizedError, Equatable, Sendable {
    case permissionDenied
    case unsupportedMedia
    case saveFailed(String)

    var errorDescription: String? {
        switch self {
        case .permissionDenied:
            return "No permission to save to Photos."
        case .unsupportedMedia:
            return "This media format cannot be saved to Photos."
        case .saveFailed(let message):
            return message
        }
    }
}

enum PhotoLibrarySaver {
    nonisolated static let supportedPhotoExtensions: Set<String> = [
        "jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "avif", "bmp", "tif", "tiff"
    ]

    nonisolated static let supportedVideoExtensions: Set<String> = [
        "mp4", "mov", "m4v", "3gp"
    ]

    /// Sniff a file extension (without leading dot) from file magic bytes.
    nonisolated static func sniffedExtension(for headerDataPrefix: Data) -> String? {
        let bytes = [UInt8](headerDataPrefix)
        let count = bytes.count
        guard count > 0 else { return nil }

        // PDF: %PDF-
        if count >= 5, bytes[0] == 0x25, bytes[1] == 0x50, bytes[2] == 0x44, bytes[3] == 0x46, bytes[4] == 0x2D {
            return "pdf"
        }

        // PNG: 89 50 4E 47 0D 0A 1A 0A
        if count >= 8,
           bytes[0] == 0x89, bytes[1] == 0x50, bytes[2] == 0x4E, bytes[3] == 0x47,
           bytes[4] == 0x0D, bytes[5] == 0x0A, bytes[6] == 0x1A, bytes[7] == 0x0A
        {
            return "png"
        }

        // JPEG: FF D8 FF
        if count >= 3, bytes[0] == 0xFF, bytes[1] == 0xD8, bytes[2] == 0xFF {
            return "jpg"
        }

        // GIF: GIF87a / GIF89a
        if count >= 6, let sig = String(bytes: bytes[0..<6], encoding: .ascii),
           sig == "GIF87a" || sig == "GIF89a"
        {
            return "gif"
        }

        // RIFF containers: WebP / AVI
        if count >= 12, String(bytes: bytes[0..<4], encoding: .ascii) == "RIFF" {
            let fourcc = String(bytes: bytes[8..<12], encoding: .ascii)
            if fourcc == "WEBP" { return "webp" }
            if fourcc == "AVI " { return "avi" }
        }

        // BMP: BM
        if count >= 2, bytes[0] == 0x42, bytes[1] == 0x4D {
            return "bmp"
        }

        // ISO BMFF (ftyp box): HEIC / AVIF / MOV / 3GP / M4V / MP4
        if count >= 12, String(bytes: bytes[4..<8], encoding: .ascii) == "ftyp" {
            var brands: [String] = []
            if let major = String(bytes: bytes[8..<12], encoding: .ascii)?.lowercased() {
                brands.append(major)
            }
            var offset = 16
            while offset + 4 <= count {
                if let compat = String(bytes: bytes[offset..<(offset + 4)], encoding: .ascii)?.lowercased() {
                    brands.append(compat)
                }
                offset += 4
            }
            if brands.contains(where: { ["heic", "heix", "hevc", "hevx", "mif1", "msf1"].contains($0) }) {
                return "heic"
            }
            if brands.contains(where: { $0 == "avif" || $0 == "avis" }) {
                return "avif"
            }
            if brands.contains("qt  ") {
                return "mov"
            }
            if brands.contains(where: { $0.hasPrefix("3gp") || $0.hasPrefix("3g2") }) {
                return "3gp"
            }
            if brands.contains("m4v ") {
                return "m4v"
            }
            if brands.contains(where: { ["isom", "iso2", "iso5", "iso6", "mp41", "mp42", "avc1", "mp71", "mp4v"].contains($0) }) {
                return "mp4"
            }
        }

        // EBML containers: WebM / Matroska
        if count >= 4, bytes[0] == 0x1A, bytes[1] == 0x45, bytes[2] == 0xDF, bytes[3] == 0xA3 {
            let latin1 = String(bytes: bytes, encoding: .isoLatin1)?.lowercased() ?? ""
            if latin1.contains("webm") { return "webm" }
            if latin1.contains("matroska") { return "mkv" }
        }

        return nil
    }

    /// Determine whether a local file can be saved to the iOS Photos library as a photo or video.
    /// Returns `nil` for SVG, MKV, WebM, PDF, and other formats that belong in Files instead.
    nonisolated static func mediaKind(for fileURL: URL) -> PhotoLibraryMediaKind? {
        let ext = fileURL.pathExtension.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        if ext == "svg" {
            return nil
        }
        if supportedPhotoExtensions.contains(ext) {
            return .photo
        }
        if supportedVideoExtensions.contains(ext) {
            return .video
        }

        if let handle = try? FileHandle(forReadingFrom: fileURL) {
            defer { try? handle.close() }
            if let prefix = try? handle.read(upToCount: 64),
               let sniffed = sniffedExtension(for: prefix)
            {
                if supportedPhotoExtensions.contains(sniffed) {
                    return .photo
                }
                if supportedVideoExtensions.contains(sniffed) {
                    return .video
                }
            }
        }
        return nil
    }

    static func saveMedia(at fileURL: URL, kind: PhotoLibraryMediaKind) async throws {
        if kind == .video {
            let compatible = await MainActor.run {
                UIVideoAtPathIsCompatibleWithSavedPhotosAlbum(fileURL.path)
            }
            guard compatible else {
                throw PhotoLibrarySaveError.unsupportedMedia
            }
        }

        let status = await PHPhotoLibrary.requestAuthorization(for: .addOnly)
        guard status == .authorized || status == .limited else {
            throw PhotoLibrarySaveError.permissionDenied
        }

        do {
            try await PHPhotoLibrary.shared().performChanges {
                let request = PHAssetCreationRequest.forAsset()
                let options = PHAssetResourceCreationOptions()
                options.shouldMoveFile = false
                options.originalFilename = fileURL.lastPathComponent
                request.addResource(
                    with: kind == .photo ? .photo : .video,
                    fileURL: fileURL,
                    options: options
                )
            }
        } catch {
            if kind == .photo, let image = UIImage(contentsOfFile: fileURL.path) {
                try await PHPhotoLibrary.shared().performChanges {
                    PHAssetChangeRequest.creationRequestForAsset(from: image)
                }
                return
            }
            throw PhotoLibrarySaveError.saveFailed(error.localizedDescription)
        }
    }
}
