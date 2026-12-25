package org.edgeever.downloads

import android.annotation.TargetApi
import android.content.ContentResolver
import android.content.ContentValues
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.io.FileOutputStream
import java.nio.charset.StandardCharsets

private const val SUBDIRECTORY_NAME = "EdgeEver"
private const val COPY_BUFFER_SIZE = 64 * 1024
private const val HEADER_SNIFF_BYTES = 64
private const val MAX_TRANSCODE_PIXELS = 64_000_000L
private const val TRANSCODE_JPEG_QUALITY = 95

private class DownloadsApiUnsupportedException :
  CodedException("ERR_DOWNLOADS_API_UNSUPPORTED", "MediaStore saves require Android 10 (API 29) or higher", null)

private class DownloadsWriteException(message: String, cause: Throwable? = null) :
  CodedException("ERR_DOWNLOADS_WRITE_FAILED", message, cause)

private data class MediaStoreDestination(
  val collectionUri: Uri,
  val relativePath: String,
  val includeDateTaken: Boolean,
)

private data class PreparedMediaUpload(
  val file: File,
  val filename: String,
  val mimeType: String,
  val tempFile: File? = null,
) {
  fun cleanup() {
    runCatching { tempFile?.delete() }
  }
}

private val ALL_KNOWN_IMAGE_EXTENSIONS: Set<String> = setOf(
  ".jpg",
  ".jpeg",
  ".png",
  ".webp",
  ".gif",
  ".heic",
  ".heif",
  ".avif",
  ".bmp",
  ".tif",
  ".tiff",
)

private val ACCEPTED_EXTENSIONS_BY_MIME: Map<String, List<String>> = mapOf(
  "image/jpeg" to listOf(".jpg", ".jpeg"),
  "image/png" to listOf(".png"),
  "image/webp" to listOf(".webp"),
  "image/gif" to listOf(".gif"),
  "image/heic" to listOf(".heic", ".heif"),
  "image/heif" to listOf(".heif", ".heic"),
  "image/avif" to listOf(".avif"),
  "image/bmp" to listOf(".bmp"),
  "image/tiff" to listOf(".tiff", ".tif"),
  "video/mp4" to listOf(".mp4", ".m4v"),
  "video/quicktime" to listOf(".mov"),
  "video/x-m4v" to listOf(".m4v", ".mp4"),
  "video/webm" to listOf(".webm"),
  "video/ogg" to listOf(".ogv", ".ogg"),
  "video/3gpp" to listOf(".3gp"),
  "video/x-matroska" to listOf(".mkv"),
  "video/x-msvideo" to listOf(".avi"),
)

class EdgeEverDownloadsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("EdgeEverDownloads")

    AsyncFunction("saveToDownloads") { sourceUriString: String, filename: String, mimeType: String ->
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
        throw DownloadsApiUnsupportedException()
      }

      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val sourceUri = Uri.parse(sourceUriString)
      if (sourceUri.scheme != "file" || sourceUri.path.isNullOrBlank()) {
        throw DownloadsWriteException("Only local cached file URIs can be saved to MediaStore")
      }

      val cacheRoot = context.cacheDir.canonicalFile
      val sourceFile = File(requireNotNull(sourceUri.path)).canonicalFile
      val cachePrefix = cacheRoot.path.trimEnd(File.separatorChar) + File.separator
      if (!sourceFile.path.startsWith(cachePrefix) || !sourceFile.isFile) {
        throw DownloadsWriteException("Source file must exist inside the app cache directory")
      }

      val safeMimeType = resolveEffectiveMimeType(sourceFile, mimeType)
      val prepared = prepareGalleryCompatibleUpload(
        cacheDir = cacheRoot,
        sourceFile = sourceFile,
        rawFilename = filename,
        mimeType = safeMimeType,
      )
      val resolver = context.contentResolver

      try {
        val destinations = buildDestinations(prepared.mimeType)
        var lastError: Exception? = null

        for (destination in destinations) {
          try {
            return@AsyncFunction saveToDestination(
              resolver = resolver,
              sourceFile = prepared.file,
              filename = prepared.filename,
              mimeType = prepared.mimeType,
              destination = destination,
            )
          } catch (error: Exception) {
            lastError = error
          }
        }

        val error = lastError
        if (error is CodedException) {
          throw error
        }
        throw DownloadsWriteException(error?.message ?: "Failed to save file to MediaStore", error)
      } finally {
        prepared.cleanup()
      }
    }
  }
}

@TargetApi(Build.VERSION_CODES.Q)
private fun buildDestinations(mimeType: String): List<MediaStoreDestination> {
  val downloadsDestination = MediaStoreDestination(
    collectionUri = MediaStore.Downloads.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
    relativePath = "${Environment.DIRECTORY_DOWNLOADS}/$SUBDIRECTORY_NAME",
    includeDateTaken = false,
  )

  if (isGalleryImageMime(mimeType)) {
    val imagesCollection = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    return listOf(
      MediaStoreDestination(
        collectionUri = imagesCollection,
        relativePath = "${Environment.DIRECTORY_DCIM}/$SUBDIRECTORY_NAME",
        includeDateTaken = true,
      ),
      MediaStoreDestination(
        collectionUri = imagesCollection,
        relativePath = "${Environment.DIRECTORY_PICTURES}/$SUBDIRECTORY_NAME",
        includeDateTaken = true,
      ),
      downloadsDestination,
    )
  }

  if (isGalleryVideoMime(mimeType)) {
    val videoCollection = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY)
    return listOf(
      MediaStoreDestination(
        collectionUri = videoCollection,
        relativePath = "${Environment.DIRECTORY_DCIM}/$SUBDIRECTORY_NAME",
        includeDateTaken = true,
      ),
      MediaStoreDestination(
        collectionUri = videoCollection,
        relativePath = "${Environment.DIRECTORY_MOVIES}/$SUBDIRECTORY_NAME",
        includeDateTaken = true,
      ),
      downloadsDestination,
    )
  }

  return listOf(downloadsDestination)
}

@TargetApi(Build.VERSION_CODES.Q)
private fun saveToDestination(
  resolver: ContentResolver,
  sourceFile: File,
  filename: String,
  mimeType: String,
  destination: MediaStoreDestination,
): Map<String, String> {
  val destinationUri = insertMediaEntry(
    resolver = resolver,
    collectionUri = destination.collectionUri,
    filename = filename,
    mimeType = mimeType,
    relativePath = destination.relativePath,
    includeDateTaken = destination.includeDateTaken,
  ) ?: throw DownloadsWriteException("Failed to create entry in ${destination.relativePath}")

  try {
    resolver.openOutputStream(destinationUri, "w")?.use { output ->
      sourceFile.inputStream().use { input ->
        val buffer = ByteArray(COPY_BUFFER_SIZE)
        while (true) {
          val read = input.read(buffer)
          if (read < 0) break
          output.write(buffer, 0, read)
        }
        output.flush()
      }
    } ?: throw DownloadsWriteException("Failed to open destination stream in ${destination.relativePath}")

    val publishValues = ContentValues().apply {
      put(MediaStore.MediaColumns.IS_PENDING, 0)
    }
    resolver.update(destinationUri, publishValues, null, null)

    val resolved = querySavedMetadata(resolver, destinationUri, filename, destination.relativePath)
    return mapOf(
      "uri" to destinationUri.toString(),
      "filename" to resolved.first,
      "displayPath" to resolved.second,
    )
  } catch (error: Exception) {
    runCatching { resolver.delete(destinationUri, null, null) }
    if (error is CodedException) {
      throw error
    }
    throw DownloadsWriteException(error.message ?: "Failed to save file to ${destination.relativePath}", error)
  }
}

private fun isGalleryImageMime(mimeType: String): Boolean {
  return mimeType.startsWith("image/") && mimeType != "image/svg+xml"
}

private fun isGalleryVideoMime(mimeType: String): Boolean {
  return mimeType.startsWith("video/")
}

private fun normalizeMimeType(raw: String): String {
  return raw.substringBefore(';').trim().lowercase()
}

private fun resolveEffectiveMimeType(sourceFile: File, rawMimeType: String): String {
  val normalized = normalizeMimeType(rawMimeType)
  if (normalized.isEmpty() || normalized == "application/octet-stream" || normalized.startsWith("image/")) {
    val sniffed = sniffMediaMimeType(sourceFile)
    if (sniffed != null) {
      return sniffed
    }
  }
  return normalized.ifEmpty { "application/octet-stream" }
}

private fun sniffMediaMimeType(sourceFile: File): String? {
  val header = ByteArray(HEADER_SNIFF_BYTES)
  val read = runCatching {
    sourceFile.inputStream().use { input -> input.read(header) }
  }.getOrDefault(-1)
  if (read <= 0) return null

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    read >= 8 &&
    header[0] == 0x89.toByte() &&
    header[1] == 0x50.toByte() &&
    header[2] == 0x4E.toByte() &&
    header[3] == 0x47.toByte() &&
    header[4] == 0x0D.toByte() &&
    header[5] == 0x0A.toByte() &&
    header[6] == 0x1A.toByte() &&
    header[7] == 0x0A.toByte()
  ) {
    return "image/png"
  }

  // JPEG: FF D8 FF
  if (
    read >= 3 &&
    header[0] == 0xFF.toByte() &&
    header[1] == 0xD8.toByte() &&
    header[2] == 0xFF.toByte()
  ) {
    return "image/jpeg"
  }

  // GIF: GIF87a / GIF89a
  if (read >= 6) {
    val gifSig = String(header, 0, 6, StandardCharsets.US_ASCII)
    if (gifSig == "GIF87a" || gifSig == "GIF89a") {
      return "image/gif"
    }
  }

  // RIFF containers: WebP / AVI
  if (read >= 12 && asciiEquals(header, 0, "RIFF")) {
    if (asciiEquals(header, 8, "WEBP")) {
      return "image/webp"
    }
    if (asciiEquals(header, 8, "AVI ")) {
      return "video/x-msvideo"
    }
  }

  // BMP: BM
  if (read >= 2 && header[0] == 0x42.toByte() && header[1] == 0x4D.toByte()) {
    return "image/bmp"
  }

  // ISO BMFF (ftyp box): HEIC / AVIF / MP4 / MOV / 3GP / M4V
  if (read >= 12 && asciiEquals(header, 4, "ftyp")) {
    val brands = mutableListOf<String>()
    brands.add(String(header, 8, 4, StandardCharsets.US_ASCII).lowercase())
    var offset = 16
    while (offset + 4 <= read) {
      brands.add(String(header, offset, 4, StandardCharsets.US_ASCII).lowercase())
      offset += 4
    }
    if (brands.any { it == "heic" || it == "heix" || it == "hevc" || it == "hevx" || it == "mif1" || it == "msf1" }) {
      return "image/heic"
    }
    if (brands.any { it == "avif" || it == "avis" }) {
      return "image/avif"
    }
    if (brands.any { it == "qt  " }) {
      return "video/quicktime"
    }
    if (brands.any { it.startsWith("3gp") || it.startsWith("3g2") }) {
      return "video/3gpp"
    }
    if (brands.any { it == "m4v " }) {
      return "video/x-m4v"
    }
    if (brands.any { it == "isom" || it == "iso2" || it == "iso5" || it == "iso6" || it == "mp41" || it == "mp42" || it == "avc1" || it == "mp71" || it == "mp4v" }) {
      return "video/mp4"
    }
  }

  // EBML containers: WebM / Matroska
  if (
    read >= 4 &&
    header[0] == 0x1A.toByte() &&
    header[1] == 0x45.toByte() &&
    header[2] == 0xDF.toByte() &&
    header[3] == 0xA3.toByte()
  ) {
    val asciiHeader = String(header, 0, read, StandardCharsets.ISO_8859_1).lowercase()
    if (asciiHeader.contains("webm")) {
      return "video/webm"
    }
    if (asciiHeader.contains("matroska")) {
      return "video/x-matroska"
    }
  }

  return null
}

private fun asciiEquals(buffer: ByteArray, offset: Int, expected: String): Boolean {
  if (offset + expected.length > buffer.size) return false
  for (i in expected.indices) {
    if (buffer[offset + i].toInt().toChar() != expected[i]) {
      return false
    }
  }
  return true
}

/**
 * Transcode static WebP / AVIF images to universally compatible JPEG or PNG before writing
 * to Android MediaStore. Third-party Android photo pickers such as WeChat filter out `image/webp`
 * and `image/avif` entries even when MediaStore indexes them properly.
 *
 * Animated WebP/AVIF, oversized images (> 64 MP), and any decode/encode failure gracefully fall
 * back to saving the original source file untouched.
 */
private fun prepareGalleryCompatibleUpload(
  cacheDir: File,
  sourceFile: File,
  rawFilename: String,
  mimeType: String,
): PreparedMediaUpload {
  val sanitizedName = sanitizeDisplayName(rawFilename)
  val fallback = PreparedMediaUpload(
    file = sourceFile,
    filename = ensureMediaFilenameExtension(sanitizedName, mimeType),
    mimeType = mimeType,
  )

  val shouldTranscode = when (mimeType) {
    "image/webp" -> !isAnimatedWebp(sourceFile)
    "image/avif" -> !isAnimatedAvif(sourceFile)
    else -> false
  }
  if (!shouldTranscode) {
    return fallback
  }

  var tempFile: File? = null
  var bitmap: Bitmap? = null
  return try {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeFile(sourceFile.path, bounds)
    val width = bounds.outWidth
    val height = bounds.outHeight
    if (width <= 0 || height <= 0 || width.toLong() * height.toLong() > MAX_TRANSCODE_PIXELS) {
      return fallback
    }

    bitmap = BitmapFactory.decodeFile(sourceFile.path) ?: return fallback
    val usePng = bitmap.hasAlpha()
    val targetMime = if (usePng) "image/png" else "image/jpeg"
    val targetExt = if (usePng) ".png" else ".jpg"
    val compressFormat = if (usePng) Bitmap.CompressFormat.PNG else Bitmap.CompressFormat.JPEG
    val quality = if (usePng) 100 else TRANSCODE_JPEG_QUALITY

    tempFile = File.createTempFile("edgeever-gallery-", targetExt, cacheDir)
    val encoded = FileOutputStream(tempFile).use { output ->
      bitmap.compress(compressFormat, quality, output).also {
        output.flush()
      }
    }
    if (!encoded || !tempFile.isFile || tempFile.length() <= 0L) {
      runCatching { tempFile.delete() }
      return fallback
    }

    PreparedMediaUpload(
      file = tempFile,
      filename = replaceOrAppendImageExtension(sanitizedName, targetMime),
      mimeType = targetMime,
      tempFile = tempFile,
    )
  } catch (_: Throwable) {
    runCatching { tempFile?.delete() }
    fallback
  } finally {
    bitmap?.recycle()
  }
}

private fun isAnimatedWebp(sourceFile: File): Boolean {
  val header = ByteArray(32)
  val read = runCatching {
    sourceFile.inputStream().use { input -> input.read(header) }
  }.getOrDefault(-1)
  if (read < 21) return false
  if (!asciiEquals(header, 0, "RIFF") || !asciiEquals(header, 8, "WEBP")) return false
  if (!asciiEquals(header, 12, "VP8X")) return false
  // VP8X flags byte at offset 20: bit 1 (0x02) indicates an animated WebP.
  return (header[20].toInt() and 0x02) != 0
}

private fun isAnimatedAvif(sourceFile: File): Boolean {
  val header = ByteArray(HEADER_SNIFF_BYTES)
  val read = runCatching {
    sourceFile.inputStream().use { input -> input.read(header) }
  }.getOrDefault(-1)
  if (read < 12 || !asciiEquals(header, 4, "ftyp")) return false
  val major = String(header, 8, 4, StandardCharsets.US_ASCII).lowercase()
  if (major == "avis") return true
  var offset = 16
  while (offset + 4 <= read) {
    if (String(header, offset, 4, StandardCharsets.US_ASCII).lowercase() == "avis") {
      return true
    }
    offset += 4
  }
  return false
}

private fun replaceOrAppendImageExtension(filename: String, mimeType: String): String {
  val accepted = ACCEPTED_EXTENSIONS_BY_MIME[mimeType] ?: return filename
  val lower = filename.lowercase()
  if (accepted.any { lower.endsWith(it) }) {
    return filename
  }
  val existingImageExt = ALL_KNOWN_IMAGE_EXTENSIONS.firstOrNull { lower.endsWith(it) }
  val stem = if (existingImageExt != null && filename.length > existingImageExt.length) {
    filename.substring(0, filename.length - existingImageExt.length)
  } else {
    filename
  }
  return "$stem${accepted.first()}"
}

private fun ensureMediaFilenameExtension(filename: String, mimeType: String): String {
  val accepted = ACCEPTED_EXTENSIONS_BY_MIME[mimeType] ?: return filename
  val lower = filename.lowercase()
  if (accepted.any { lower.endsWith(it) }) {
    return filename
  }
  return "$filename${accepted.first()}"
}

private fun sanitizeDisplayName(raw: String): String {
  val cleaned = raw
    .replace('\\', '/')
    .substringAfterLast('/')
    .replace(Regex("[\\u0000-\\u001F<>:\"|?*]"), "_")
    .trim()
    .trimStart('.')
  return cleaned.ifEmpty { "download" }
}

private fun buildCandidateDisplayNames(filename: String): List<String> {
  val dotIndex = filename.lastIndexOf('.')
  val hasExtension = dotIndex > 0 && dotIndex < filename.length - 1
  val stem = if (hasExtension) filename.substring(0, dotIndex) else filename
  val ext = if (hasExtension) filename.substring(dotIndex) else ""

  val candidates = mutableListOf(filename)
  for (index in 1..5) {
    candidates.add("$stem ($index)$ext")
  }
  candidates.add("$stem-${System.currentTimeMillis()}$ext")
  return candidates
}

/**
 * Insert a pending MediaStore entry, retrying with disambiguated names if Android 10's
 * MediaProvider hits a stale `files._data` UNIQUE constraint (e.g. after the previous file was
 * deleted outside MediaStore).
 */
@TargetApi(Build.VERSION_CODES.Q)
private fun insertMediaEntry(
  resolver: ContentResolver,
  collectionUri: Uri,
  filename: String,
  mimeType: String,
  relativePath: String,
  includeDateTaken: Boolean,
): Uri? {
  val nowMillis = System.currentTimeMillis()
  for (candidate in buildCandidateDisplayNames(filename)) {
    val insertValues = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, candidate)
      put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
      put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
      if (includeDateTaken) {
        put(MediaStore.MediaColumns.DATE_TAKEN, nowMillis)
      }
    }
    val inserted = runCatching {
      resolver.insert(collectionUri, insertValues)
    }.getOrNull()
    if (inserted != null) {
      return inserted
    }
  }
  return null
}

private fun querySavedMetadata(
  resolver: ContentResolver,
  uri: Uri,
  fallbackFilename: String,
  fallbackRelativePath: String,
): Pair<String, String> {
  var actualName = fallbackFilename
  var actualRelativePath = fallbackRelativePath

  runCatching {
    resolver.query(
      uri,
      arrayOf(
        MediaStore.MediaColumns.DISPLAY_NAME,
        MediaStore.MediaColumns.RELATIVE_PATH,
      ),
      null,
      null,
      null,
    )?.use { cursor ->
      if (cursor.moveToFirst()) {
        val nameIdx = cursor.getColumnIndex(MediaStore.MediaColumns.DISPLAY_NAME)
        if (nameIdx >= 0) {
          cursor.getString(nameIdx)?.takeIf { it.isNotBlank() }?.let { actualName = it }
        }
        val pathIdx = cursor.getColumnIndex(MediaStore.MediaColumns.RELATIVE_PATH)
        if (pathIdx >= 0) {
          cursor.getString(pathIdx)?.takeIf { it.isNotBlank() }?.let { actualRelativePath = it }
        }
      }
    }
  }

  val normalizedRelativePath = actualRelativePath.trim().trim('/')
  val displayPath = if (normalizedRelativePath.isNotEmpty()) {
    "$normalizedRelativePath/$actualName"
  } else {
    actualName
  }
  return Pair(actualName, displayPath)
}
