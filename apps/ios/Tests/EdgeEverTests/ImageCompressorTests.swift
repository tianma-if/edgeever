import CoreGraphics
import ImageIO
import UniformTypeIdentifiers
import XCTest
@testable import EdgeEver

final class ImageCompressorTests: XCTestCase {
    func testTargetDimensionsProtectLongScreenshotsAndScaleRegularPhotos() {
        XCTAssertEqual(
            ImageCompressor.computeTargetDimensions(width: 4000, height: 3000),
            .init(width: 2560, height: 1920, resized: true)
        )
        XCTAssertEqual(
            ImageCompressor.computeTargetDimensions(width: 1920, height: 1080),
            .init(width: 1920, height: 1080, resized: false)
        )
        // Long screenshot: 1200x8000 (9.6 MP) must not be crushed to 384x2560.
        XCTAssertEqual(
            ImageCompressor.computeTargetDimensions(width: 1200, height: 8000),
            .init(width: 1200, height: 8000, resized: false)
        )
        // Wide architecture diagram: 5000x1200 (6 MP) keeps full resolution.
        XCTAssertEqual(
            ImageCompressor.computeTargetDimensions(width: 5000, height: 1200),
            .init(width: 5000, height: 1200, resized: false)
        )
        // Large Retina long screenshot: 2400x10000 (24 MP) bounded by 16 MP while preserving ~2K width.
        let retinaLong = ImageCompressor.computeTargetDimensions(width: 2400, height: 10000)
        XCTAssertNotNil(retinaLong)
        XCTAssertEqual(retinaLong?.resized, true)
        XCTAssertGreaterThanOrEqual(retinaLong?.width ?? 0, 1950)
        XCTAssertLessThanOrEqual(retinaLong?.width ?? 0, 2048)

        // Ultra-long screenshot clamped within WebP's 16383px limit.
        let ultraLong = ImageCompressor.computeTargetDimensions(width: 1170, height: 20000)
        XCTAssertEqual(ultraLong?.resized, true)
        XCTAssertLessThanOrEqual(ultraLong?.height ?? 0, Int(ImageCompressor.maxWebPDimension))
        XCTAssertGreaterThan(ultraLong?.width ?? 0, 900)
    }

    func testShouldKeepCompressedEnforcesSavingsThreshold() {
        XCTAssertTrue(ImageCompressor.shouldKeepCompressed(originalSize: 1000, outputSize: 850, resized: false))
        XCTAssertFalse(ImageCompressor.shouldKeepCompressed(originalSize: 1000, outputSize: 851, resized: false))
        XCTAssertTrue(ImageCompressor.shouldKeepCompressed(originalSize: 1000, outputSize: 999, resized: true))
        XCTAssertFalse(ImageCompressor.shouldKeepCompressed(originalSize: 1000, outputSize: 1000, resized: true))
    }

    func testSmallImageIsKeptUntouchedWithOriginalFilename() throws {
        let png = try makeImageData(width: 120, height: 80, type: .png)
        XCTAssertLessThan(png.count, ImageCompressor.minCompressibleBytes)

        let result = ImageCompressor.compressIfNeeded(png, preferredName: "diagram.png")
        XCTAssertEqual(result.data, png)
        XCTAssertEqual(result.mimeType, "image/png")
        XCTAssertEqual(result.filename, "diagram.png")
    }

    func testLargePNGCompressesWithPreservedFilenameStem() throws {
        let png = try makeNoisyImageData(width: 800, height: 600, type: .png)
        XCTAssertGreaterThan(png.count, ImageCompressor.minCompressibleBytes)

        let result = ImageCompressor.compressIfNeeded(png, preferredName: "screenshot.png")
        XCTAssertTrue(["image/webp", "image/jpeg"].contains(result.mimeType))
        let expectedExt = result.mimeType == "image/webp" ? "webp" : "jpg"
        XCTAssertEqual(result.filename, "screenshot.\(expectedExt)")
        XCTAssertLessThan(result.data.count, png.count)
    }

    func testLongScreenshotPreservesReadableDimensions() throws {
        let png = try makeNoisyImageData(width: 1000, height: 4000, type: .png)
        XCTAssertGreaterThan(png.count, ImageCompressor.minCompressibleBytes)

        let result = ImageCompressor.compressIfNeeded(png, preferredName: "long.png")
        XCTAssertTrue(["image/webp", "image/jpeg"].contains(result.mimeType))
        let source = try XCTUnwrap(CGImageSourceCreateWithData(result.data as CFData, nil))
        let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil))
        XCTAssertEqual(image.width, 1000)
        XCTAssertEqual(image.height, 4000)
    }

    func testExifOrientationIsPreservedWhenCompressingPortraitPhoto() throws {
        // Sensor-landscape 4000x3000 with EXIF Orientation 6 (90° CW -> portrait 3000x4000).
        let jpeg = try makeNoisyImageData(width: 4000, height: 3000, type: .jpeg, orientation: 6)
        XCTAssertGreaterThan(jpeg.count, ImageCompressor.minCompressibleBytes)

        let result = ImageCompressor.compressIfNeeded(jpeg, preferredName: "IMG_0001.JPG")
        XCTAssertTrue(["image/webp", "image/jpeg"].contains(result.mimeType))
        let expectedExt = result.mimeType == "image/webp" ? "webp" : "jpg"
        XCTAssertEqual(result.filename, "IMG_0001.\(expectedExt)")

        let source = try XCTUnwrap(CGImageSourceCreateWithData(result.data as CFData, nil))
        let image = try XCTUnwrap(CGImageSourceCreateImageAtIndex(source, 0, nil))
        XCTAssertEqual(image.width, 1920)
        XCTAssertEqual(image.height, 2560)
    }

    func testAnimatedWebPAndGIFFlagsSkipCompression() {
        var gif = Data([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])
        gif.append(Data(repeating: 0, count: ImageCompressor.minCompressibleBytes + 64))
        let gifResult = ImageCompressor.compressIfNeeded(gif, preferredName: "anim.gif")
        XCTAssertEqual(gifResult.data, gif)
        XCTAssertEqual(gifResult.mimeType, "image/gif")
        XCTAssertEqual(gifResult.filename, "anim.gif")

        // Minimal RIFF...WEBPVP8X header with animation flag bit (0x02) at byte 20.
        var animatedWebP = Data("RIFF\0\0\0\0WEBPVP8X\0\0\0\0".utf8)
        animatedWebP.append(0x02)
        animatedWebP.append(Data(repeating: 0, count: ImageCompressor.minCompressibleBytes + 64))
        XCTAssertTrue(ImageCompressor.isAnimatedRaster(animatedWebP, mimeType: "image/webp"))
        let webpResult = ImageCompressor.compressIfNeeded(animatedWebP, preferredName: "sticker.webp")
        XCTAssertEqual(webpResult.data, animatedWebP)
        XCTAssertEqual(webpResult.mimeType, "image/webp")
        XCTAssertEqual(webpResult.filename, "sticker.webp")
    }

    private func makeImageData(width: Int, height: Int, type: UTType, orientation: Int? = nil) throws -> Data {
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        guard let ctx = CGContext(
            data: nil,
            width: width,
            height: height,
            bitsPerComponent: 8,
            bytesPerRow: width * 4,
            space: colorSpace,
            bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
        ) else {
            throw XCTSkip("Could not create CGContext")
        }
        ctx.setFillColor(red: 0.2, green: 0.5, blue: 0.8, alpha: 1.0)
        ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))
        let image = try XCTUnwrap(ctx.makeImage())
        return try encode(image: image, type: type, orientation: orientation)
    }

    private func makeNoisyImageData(width: Int, height: Int, type: UTType, orientation: Int? = nil) throws -> Data {
        var bytes = [UInt8](repeating: 255, count: width * height * 4)
        var state: UInt32 = 0x1234_5678
        for i in stride(from: 0, to: bytes.count, by: 4) {
            state = state &* 1_664_525 &+ 1_013_904_223
            bytes[i] = UInt8((state >> 16) & 0xFF)
            bytes[i + 1] = UInt8((state >> 8) & 0xFF)
            bytes[i + 2] = UInt8(state & 0xFF)
            bytes[i + 3] = 255
        }
        let colorSpace = CGColorSpaceCreateDeviceRGB()
        let image: CGImage = try bytes.withUnsafeMutableBytes { raw in
            guard let ctx = CGContext(
                data: raw.baseAddress,
                width: width,
                height: height,
                bitsPerComponent: 8,
                bytesPerRow: width * 4,
                space: colorSpace,
                bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ),
            let made = ctx.makeImage()
            else {
                throw XCTSkip("Could not create noisy CGImage")
            }
            return made
        }
        return try encode(image: image, type: type, orientation: orientation)
    }

    private func encode(image: CGImage, type: UTType, orientation: Int? = nil) throws -> Data {
        let data = NSMutableData()
        guard let dest = CGImageDestinationCreateWithData(data, type.identifier as CFString, 1, nil) else {
            throw XCTSkip("Image destination unavailable for \(type.identifier)")
        }
        var props: [CFString: Any] = [kCGImageDestinationLossyCompressionQuality: 0.95]
        if let orientation {
            props[kCGImagePropertyOrientation] = orientation
        }
        CGImageDestinationAddImage(dest, image, props as CFDictionary)
        XCTAssertTrue(CGImageDestinationFinalize(dest))
        return data as Data
    }
}
