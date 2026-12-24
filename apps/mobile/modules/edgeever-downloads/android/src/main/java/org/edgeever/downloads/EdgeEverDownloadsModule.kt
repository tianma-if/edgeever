package org.edgeever.downloads

import android.annotation.TargetApi
import android.content.ContentResolver
import android.content.ContentValues
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.nio.charset.StandardCharsets

private const val SUBDIRECTORY_NAME = "EdgeEver"
private const val COPY_BUFFER_SIZE = 64 * 1024
private const val HEADER_SNIFF_BYTES = 64

private class DownloadsApiUnsupportedException :
  CodedException("ERR_DOWNLOADS_API_UNSUPPORTED", "MediaStore saves require Android 10 (API 29) or higher", null)

private class DownloadsWriteException(message: String, cause: Throwable? = null) :
  CodedException("ERR_DOWNLOADS_WRITE_FAILED", message, cause)

private data class MediaStoreDestination(
  val collectionUri: Uri,
  val relativePath: String,
  val includeDateTaken: Boolean,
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
      val safeFilename = ensureMediaFilenameExtension(sanitizeDisplayName(filename), safeMimeType)
      val resolver = context.contentResolver

      val destinations = buildDestinations(safeMimeType)
      var lastError: Exception? = null

      for (destination in destinations) {
        try {
          return@AsyncFunction saveToDestination(
            resolver = resolver,
            sourceFile = sourceFile,
            filename = safeFilename,
            mimeType = safeMimeType,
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
    return listOf(
      MediaStoreDestination(
        collectionUri = MediaStore.Images.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
        relativePath = "${Environment.DIRECTORY_PICTURES}/$SUBDIRECTORY_NAME",
        includeDateTaken = true,
      ),
      downloadsDestination,
    )
  }

  if (isGalleryVideoMime(mimeType)) {
    return listOf(
      MediaStoreDestination(
        collectionUri = MediaStore.Video.Media.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY),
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
  if (normalized.isNotEmpty() && normalized != "application/octet-stream") {
    return normalized
  }
  val sniffed = sniffMediaMimeType(sourceFile)
  if (sniffed != null) {
    return sniffed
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
