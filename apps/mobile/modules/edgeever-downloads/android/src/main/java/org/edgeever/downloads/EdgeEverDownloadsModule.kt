package org.edgeever.downloads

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

private const val SUBDIRECTORY_NAME = "EdgeEver"
private const val COPY_BUFFER_SIZE = 64 * 1024

private class DownloadsApiUnsupportedException :
  CodedException("ERR_DOWNLOADS_API_UNSUPPORTED", "MediaStore.Downloads requires Android 10 (API 29) or higher", null)

private class DownloadsWriteException(message: String, cause: Throwable? = null) :
  CodedException("ERR_DOWNLOADS_WRITE_FAILED", message, cause)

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
        throw DownloadsWriteException("Only local cached file URIs can be saved to Downloads")
      }

      val cacheRoot = context.cacheDir.canonicalFile
      val sourceFile = File(requireNotNull(sourceUri.path)).canonicalFile
      val cachePrefix = cacheRoot.path.trimEnd(File.separatorChar) + File.separator
      if (!sourceFile.path.startsWith(cachePrefix) || !sourceFile.isFile) {
        throw DownloadsWriteException("Source file must exist inside the app cache directory")
      }

      val safeFilename = sanitizeDisplayName(filename)
      val safeMimeType = mimeType.trim().ifEmpty { "application/octet-stream" }
      val relativePath = "${Environment.DIRECTORY_DOWNLOADS}/$SUBDIRECTORY_NAME"
      val resolver = context.contentResolver

      val destinationUri = insertDownloadEntry(resolver, safeFilename, safeMimeType, relativePath)
        ?: throw DownloadsWriteException("Failed to create entry in Downloads")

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
        } ?: throw DownloadsWriteException("Failed to open destination stream in Downloads")

        val publishValues = ContentValues().apply {
          put(MediaStore.MediaColumns.IS_PENDING, 0)
        }
        resolver.update(destinationUri, publishValues, null, null)

        val resolved = querySavedMetadata(resolver, destinationUri, safeFilename, relativePath)
        mapOf(
          "uri" to destinationUri.toString(),
          "filename" to resolved.first,
          "displayPath" to resolved.second,
        )
      } catch (error: Exception) {
        runCatching { resolver.delete(destinationUri, null, null) }
        if (error is CodedException) {
          throw error
        }
        throw DownloadsWriteException(error.message ?: "Failed to save file to Downloads", error)
      }
    }
  }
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
 * Insert a pending MediaStore.Downloads entry, retrying with disambiguated names if Android 10's
 * MediaProvider hits a stale `files._data` UNIQUE constraint (e.g. after the previous file was
 * deleted outside MediaStore).
 */
private fun insertDownloadEntry(
  resolver: android.content.ContentResolver,
  filename: String,
  mimeType: String,
  relativePath: String,
): Uri? {
  for (candidate in buildCandidateDisplayNames(filename)) {
    val insertValues = ContentValues().apply {
      put(MediaStore.MediaColumns.DISPLAY_NAME, candidate)
      put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
      put(MediaStore.MediaColumns.RELATIVE_PATH, relativePath)
      put(MediaStore.MediaColumns.IS_PENDING, 1)
    }
    val inserted = runCatching {
      resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, insertValues)
    }.getOrNull()
    if (inserted != null) {
      return inserted
    }
  }
  return null
}

private fun querySavedMetadata(
  resolver: android.content.ContentResolver,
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
