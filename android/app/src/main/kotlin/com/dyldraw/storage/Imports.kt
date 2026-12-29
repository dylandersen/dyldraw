package com.dyldraw.storage

import android.content.ContentResolver
import android.net.Uri
import android.provider.OpenableColumns
import java.io.InputStream
import java.util.zip.ZipInputStream

private const val MAX_ARCHIVE_BYTES = 96 * 1024 * 1024
private const val MAX_FILES = 500

/** Read in place. ZIP entry names are never treated as device paths. */
fun readArchive(source: InputStream, accept: (Import.Drawing) -> Unit) {
    var count = 0
    var remaining = MAX_ARCHIVE_BYTES
    var drawings = 0
    ZipInputStream(source.buffered()).use { input ->
        while (true) {
            val entry = input.nextEntry ?: break
            require(++count <= MAX_FILES)
            val bytes = input.bounded(minOf(remaining, MAX_DOCUMENT_BYTES))
            remaining -= bytes.size
            val name = entry.name.substringAfterLast('/').substringAfterLast('\\')
            if (
                !entry.isDirectory && name.endsWith(".excalidraw", true) && !name.startsWith("._")
            ) {
                val drawing = readDocument(bytes, name, null)
                require(drawing is Import.Drawing)
                accept(drawing)
                drawings++
            }
            input.closeEntry()
        }
    }
    require(drawings > 0)
}

fun ContentResolver.readImports(
    uris: List<Uri>,
    asImage: Boolean,
    ownAuthority: String,
    accept: (Import) -> Unit,
) {
    require(uris.size in 1..MAX_FILES)
    for (uri in uris) {
        require(uri.scheme == "content" && uri.authority != ownAuthority)
        val name =
            query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)
                ?.use {
                    if (it.moveToFirst()) it.getString(0) else null
                }
                .orEmpty()
        val type = getType(uri)
        checkNotNull(openInputStream(uri)).use { stream ->
            if (!asImage && (name.endsWith(".zip", true) || type == "application/zip")) {
                readArchive(stream, accept)
            } else {
                accept(
                    readDocument(
                        stream.bounded(if (asImage) MAX_IMAGE_BYTES else MAX_DOCUMENT_BYTES),
                        name,
                        type,
                        asImage,
                    )
                )
            }
        }
    }
}
