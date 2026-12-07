import Foundation
import ImageIO
import UniformTypeIdentifiers

enum ImageCompressor {
    /// Cross-platform parity with `@edgeever/shared/image-compression`:
    /// - Regular images (aspect ratio <= 2.5): max longest edge 2560
    /// - Long screenshots / wide diagrams (aspect ratio > 2.5): short edge <= 2048 & total pixels <= 16 MP
    /// - Hard cap 16383 px per side for WebP bitstream compatibility
    /// - Quality 0.86, skip < 100 KB, skip unscaled WebP/AVIF, skip animations, revert when savings are too small
    static let defaultMaxEdge: CGFloat = 2560
    static let longImageAspectRatio: CGFloat = 2.5
    static let maxLongImageShortEdge: CGFloat = 2048
    static let maxLongImagePixels: CGFloat = 16_000_000
    static let maxWebPDimension: CGFloat = 16_383
    static let defaultQuality: CGFloat = 0.86
    static let minCompressibleBytes = 100 * 1024
    static let maxUnscaledSizeRatio = 0.85

    struct TargetDimensions: Equatable {
        let width: Int
        let height: Int
        let resized: Bool
    }

    static func computeTargetDimensions(
        width: CGFloat,
        height: CGFloat,
        maxEdge: CGFloat = defaultMaxEdge
    ) -> TargetDimensions? {
        guard width.isFinite, height.isFinite, width > 0, height > 0 else {
            return nil
        }

        let sourceWidth = Int(width.rounded())
        let sourceHeight = Int(height.rounded())
        guard sourceWidth > 0, sourceHeight > 0 else {
            return nil
        }

        let w = CGFloat(sourceWidth)
        let h = CGFloat(sourceHeight)
        let longest = max(w, h)
        let shortest = min(w, h)
        let aspectRatio = longest / shortest

        var scale: CGFloat = 1
        if aspectRatio > longImageAspectRatio {
            if shortest > maxLongImageShortEdge {
                scale = min(scale, maxLongImageShortEdge / shortest)
            }
            let pixels = w * h
            if pixels > maxLongImagePixels {
                scale = min(scale, sqrt(maxLongImagePixels / pixels))
            }
        } else if longest > maxEdge {
            scale = maxEdge / longest
        }

        if longest * scale > maxWebPDimension {
            scale = min(scale, maxWebPDimension / longest)
        }

        if scale >= 1 {
            return TargetDimensions(width: sourceWidth, height: sourceHeight, resized: false)
        }

        let targetWidth = min(Int(maxWebPDimension), max(1, Int((w * scale).rounded())))
        let targetHeight = min(Int(maxWebPDimension), max(1, Int((h * scale).rounded())))
        let resized = targetWidth < sourceWidth || targetHeight < sourceHeight
        return TargetDimensions(width: targetWidth, height: targetHeight, resized: resized)
    }

    static func shouldKeepCompressed(
        originalSize: Int,
        outputSize: Int,
        resized: Bool
    ) -> Bool {
        guard outputSize > 0 else { return false }
        guard originalSize > 0 else { return true }
        if resized {
            return outputSize < originalSize
        }
        return outputSize <= Int(floor(Double(originalSize) * maxUnscaledSizeRatio))
    }

    static func compressIfNeeded(
        _ data: Data,
        preferredName: String = "image",
        maxEdge: CGFloat = defaultMaxEdge,
        quality: CGFloat = defaultQuality
    ) -> (data: Data, mimeType: String, filename: String) {
        let originalMime = detectRasterMimeType(data)
        let unchangedResult = { () -> (data: Data, mimeType: String, filename: String) in
            let mime = originalMime ?? "application/octet-stream"
            return (data, mime, filenameWithExtension(preferredName, mimeType: mime))
        }

        if isAnimatedRaster(data, mimeType: originalMime) {
            return unchangedResult()
        }

        // Web-safe rasters below 100 KB are kept as-is to avoid unnecessary lossy degradation.
        // Non-web formats (e.g. HEIC) still proceed so they are transcoded to WebP/JPEG.
        if let originalMime, data.count < minCompressibleBytes {
            return (data, originalMime, filenameWithExtension(preferredName, mimeType: originalMime))
        }

        guard let source = CGImageSourceCreateWithData(data as CFData, nil) else {
            return unchangedResult()
        }

        // Preserve animated multi-frame WebP/APNG/AVIF/GIF containers.
        if let originalMime, CGImageSourceGetCount(source) > 1 {
            return (data, originalMime, filenameWithExtension(preferredName, mimeType: originalMime))
        }

        let orientedSize = readOrientedDimensions(source: source)
        guard let orientedSize,
              let plan = computeTargetDimensions(
                  width: orientedSize.width,
                  height: orientedSize.height,
                  maxEdge: maxEdge
              )
        else {
            return unchangedResult()
        }

        // Avoid double lossy re-compression on already-modern lossy formats when dimensions do not shrink.
        if let originalMime,
           !plan.resized,
           (originalMime == "image/webp" || originalMime == "image/avif")
        {
            return (data, originalMime, filenameWithExtension(preferredName, mimeType: originalMime))
        }

        guard let orientedImage = decodeOrientedImage(source: source, targetMaxPixelSize: max(plan.width, plan.height)) else {
            return unchangedResult()
        }

        let encoded: (data: Data, mimeType: String)? = {
            if let webp = encode(cgImage: orientedImage, type: .webP, quality: quality) {
                return (webp, "image/webp")
            }
            if let jpeg = encode(cgImage: orientedImage, type: .jpeg, quality: quality) {
                return (jpeg, "image/jpeg")
            }
            return nil
        }()

        guard let encoded else {
            return unchangedResult()
        }

        // Only revert to original when the input is already a web-safe raster format.
        if let originalMime,
           !shouldKeepCompressed(
               originalSize: data.count,
               outputSize: encoded.data.count,
               resized: plan.resized
           )
        {
            return (data, originalMime, filenameWithExtension(preferredName, mimeType: originalMime))
        }

        return (
            encoded.data,
            encoded.mimeType,
            filenameWithExtension(preferredName, mimeType: encoded.mimeType)
        )
    }

    private static func readOrientedDimensions(source: CGImageSource) -> (width: CGFloat, height: CGFloat)? {
        if let props = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any],
           let rawWidth = (props[kCGImagePropertyPixelWidth] as? NSNumber)?.doubleValue,
           let rawHeight = (props[kCGImagePropertyPixelHeight] as? NSNumber)?.doubleValue,
           rawWidth > 0,
           rawHeight > 0
        {
            let orientation = (props[kCGImagePropertyOrientation] as? NSNumber)?.intValue ?? 1
            // EXIF orientations 5..8 transpose width and height (90°/270° rotations).
            if orientation >= 5 && orientation <= 8 {
                return (CGFloat(rawHeight), CGFloat(rawWidth))
            }
            return (CGFloat(rawWidth), CGFloat(rawHeight))
        }

        guard let cgImage = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
            return nil
        }
        return (CGFloat(cgImage.width), CGFloat(cgImage.height))
    }

    private static func decodeOrientedImage(source: CGImageSource, targetMaxPixelSize: Int) -> CGImage? {
        let options: [CFString: Any] = [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceShouldCacheImmediately: true,
            kCGImageSourceThumbnailMaxPixelSize: max(1, targetMaxPixelSize),
        ]
        if let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) {
            return thumbnail
        }
        return CGImageSourceCreateImageAtIndex(source, 0, nil)
    }

    private static func encode(cgImage: CGImage, type: UTType, quality: CGFloat) -> Data? {
        let mutable = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(
            mutable,
            type.identifier as CFString,
            1,
            nil
        ) else {
            return nil
        }
        CGImageDestinationAddImage(
            dest,
            cgImage,
            [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary
        )
        guard CGImageDestinationFinalize(dest), mutable.length > 0 else {
            return nil
        }
        return mutable as Data
    }

    static func detectRasterMimeType(_ data: Data) -> String? {
        if data.count >= 24,
           data.starts(with: [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        {
            return "image/png"
        }
        if data.count >= 4, data.starts(with: [0xFF, 0xD8, 0xFF]) {
            return "image/jpeg"
        }
        if data.count >= 6,
           (data.starts(with: [0x47, 0x49, 0x46, 0x38, 0x37, 0x61])
            || data.starts(with: [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))
        {
            return "image/gif"
        }
        if data.count >= 16,
           data.starts(with: [0x52, 0x49, 0x46, 0x46]),
           ascii(data, offset: 8, length: 4) == "WEBP"
        {
            let chunk = ascii(data, offset: 12, length: 4)
            if chunk == "VP8 " || chunk == "VP8L" || chunk == "VP8X" {
                return "image/webp"
            }
        }
        if data.count >= 16, ascii(data, offset: 4, length: 4) == "ftyp" {
            let boxSize = min(Int(readUInt32BE(data, offset: 0)), data.count)
            var offset = 8
            while offset + 4 <= boxSize {
                if offset != 12 {
                    let brand = ascii(data, offset: offset, length: 4)
                    if brand == "avif" || brand == "avis" {
                        return "image/avif"
                    }
                }
                offset += 4
            }
        }
        return nil
    }

    static func isAnimatedRaster(_ data: Data, mimeType: String?) -> Bool {
        guard let mime = mimeType ?? detectRasterMimeType(data) else {
            return false
        }
        switch mime {
        case "image/gif":
            return true
        case "image/webp":
            return data.count > 20
                && ascii(data, offset: 12, length: 4) == "VP8X"
                && (data[data.startIndex + 20] & 0x02) != 0
        case "image/png":
            var offset = 8
            while offset + 12 <= data.count {
                let length = Int(readUInt32BE(data, offset: offset))
                let kind = ascii(data, offset: offset + 4, length: 4)
                if kind == "acTL" { return true }
                if kind == "IDAT" || kind == "IEND" { return false }
                let step = 12 + length
                if step <= 0 { return false }
                offset += step
            }
            return false
        case "image/avif":
            guard data.count >= 16 else { return false }
            let boxSize = min(Int(readUInt32BE(data, offset: 0)), data.count)
            var offset = 8
            while offset + 4 <= boxSize {
                if offset != 12 && ascii(data, offset: offset, length: 4) == "avis" {
                    return true
                }
                offset += 4
            }
            return false
        default:
            return false
        }
    }

    private static func filenameWithExtension(_ preferredName: String, mimeType: String) -> String {
        let ext: String
        switch mimeType {
        case "image/webp": ext = "webp"
        case "image/png": ext = "png"
        case "image/gif": ext = "gif"
        case "image/avif": ext = "avif"
        case "image/jpeg": ext = "jpg"
        default: ext = "bin"
        }
        let trimmed = preferredName.trimmingCharacters(in: .whitespacesAndNewlines)
        let stem = (trimmed as NSString).deletingPathExtension
        return stem.isEmpty ? "image.\(ext)" : "\(stem).\(ext)"
    }

    private static func ascii(_ data: Data, offset: Int, length: Int) -> String? {
        guard offset >= 0, offset + length <= data.count else { return nil }
        let start = data.startIndex + offset
        return String(bytes: data[start..<(start + length)], encoding: .ascii)
    }

    private static func readUInt32BE(_ data: Data, offset: Int) -> UInt32 {
        guard offset >= 0, offset + 4 <= data.count else { return 0 }
        let i = data.startIndex + offset
        return (UInt32(data[i]) << 24)
            | (UInt32(data[i + 1]) << 16)
            | (UInt32(data[i + 2]) << 8)
            | UInt32(data[i + 3])
    }
}
