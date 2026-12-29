package com.dyldraw.storage

import com.dyldraw.model.*
import com.google.gson.JsonObject
import java.io.*
import java.nio.file.Files
import java.nio.file.StandardCopyOption.*
import java.security.MessageDigest
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

data class Recovery(val meta: Meta, val at: Long)

data class LocalBoards(
    val entries: List<Entry>,
    val board: Board,
    val unavailable: Int,
    val backups: List<Recovery>,
)

data class Entry(val meta: Meta, val search: String = "", val preview: List<Item> = emptyList())

data class Revision(
    val at: Long,
    val label: String?,
    val count: Int,
    val device: String = "Dyldraw on Android",
)

fun digest(bytes: ByteArray): String =
    MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") {
        (it.toInt() and 255).toString(16).padStart(2, '0')
    }

private fun key(id: String) = digest(id.toByteArray())

/**
 * No identifiers from imported files or links are ever used as paths. All writes are serialized by
 * the workspace.
 */
class BoardStore(root: File, val owner: String?) {
    private val home = root.resolve(if (owner == null) "guest" else key(owner))

    private fun directory(id: String) = home.resolve(key(id))

    private fun current(id: String) = directory(id).resolve("board.gz")

    private fun version(id: String, at: Long) = directory(id).resolve("history/$at.gz")

    private fun picture(id: String, fileId: String) =
        directory(id).resolve("pictures/${key(fileId)}.gz")

    private val lastFile = home.resolve("last")

    fun last(): String? = lastFile.takeIf { it.isFile }?.readText()

    fun select(id: String) = lastFile.replace { it.write(id.toByteArray()) }

    fun exists(id: String) = current(id).isFile

    fun entries(): List<Entry> = entriesSkipping {}

    private fun entriesSkipping(unavailable: (File) -> Unit): List<Entry> =
        home
            .listFiles()
            .orEmpty()
            .mapNotNull { dir ->
                val file = dir.resolve("board.gz")
                if (!file.isFile) return@mapNotNull null
                try {
                    file.readGzip { input ->
                        val header = parseObject(input.readLine())
                        val meta = readMeta(header)
                        require(directory(meta.id) == dir)
                        Entry(
                            meta,
                            header.string("search", ""),
                            header.array("preview").map { SceneCodec.readItem(it.asJsonObject) },
                        )
                    }
                } catch (_: Exception) {
                    unavailable(dir)
                    null
                }
            }
            .sortedWith(
                compareByDescending<Entry> { it.meta.pinned }.thenByDescending { it.meta.updatedAt }
            )

    // A damaged board must never prevent access to the rest of the workspace.
    // Leave its bytes alone. Opening a backup always makes an independent copy.
    fun openRecent(): LocalBoards {
        val damaged = mutableSetOf<File>()
        val all = entriesSkipping { damaged.add(it) }
        val last = last()
        val board =
            all.asSequence()
                .filter { it.meta.trashedAt == null }
                .sortedByDescending { it.meta.id == last }
                .firstNotNullOfOrNull { entry ->
                    try {
                        read(entry.meta.id)
                    } catch (_: Exception) {
                        damaged.add(directory(entry.meta.id))
                        null
                    }
                } ?: Board().also { write(it) }
        select(board.meta.id)
        val backups = damaged.mapNotNull { dir ->
            dir.resolve("history")
                .listFiles()
                .orEmpty()
                .filter { it.extension == "gz" }
                .sortedByDescending { it.nameWithoutExtension.toLongOrNull() }
                .firstNotNullOfOrNull { file ->
                    try {
                        val at = file.nameWithoutExtension.toLong()
                        val meta = file.readGzip { readMeta(parseObject(it.readLine())) }
                        require(directory(meta.id) == dir)
                        Recovery(read(meta.id, at).meta, at)
                    } catch (_: Exception) {
                        null
                    }
                }
        }
        return LocalBoards(
            all.filterNot { directory(it.meta.id) in damaged },
            board,
            damaged.size,
            backups,
        )
    }

    fun uncopied(guest: BoardStore) =
        guest.entries().filter {
            val receipt = home.resolve("copies/${key(it.meta.id)}")
            it.meta.trashedAt == null &&
                (!receipt.isFile || receipt.readText().toLongOrNull() != it.meta.updatedAt)
        }

    fun copyFrom(guest: BoardStore, meta: Meta): Entry {
        require(owner != null && guest.owner == null)
        val source = guest.read(meta.id)
        val result = write(source.copy(meta = source.meta.copy(id = newId(), updatedAt = now())))
        home.resolve("copies/${key(meta.id)}").replace {
            it.write(source.meta.updatedAt.toString().toByteArray())
        }
        return result
    }

    fun read(id: String, at: Long? = null): Board {
        val file = if (at == null) current(id) else version(id, at)
        return file.readGzip { input ->
            val header = parseObject(input.readLine())
            val meta = readMeta(header)
            check(meta.id == id)
            val camera =
                Camera(
                    Pt(header.float("centerX"), header.float("centerY")),
                    header.float("zoom", 1f),
                )
            val state = parseObject(input.readLine())
            val items = input.lineSequence().map { SceneCodec.readItem(parseObject(it)) }.toList()
            val files =
                items
                    .fileIds()
                    .mapNotNull { fileId ->
                        val picture = picture(id, fileId)
                        if (!picture.exists())
                            return@mapNotNull null // still downloading from another device
                        fileId to
                            picture.readGzip {
                                SceneCodec.readPicture(parseObject(it.readLine()), fileId)
                            }
                    }
                    .toMap()
            val fitZoomLimit =
                header.float("fitZoomLimit").takeIf { it in Camera.MIN_ZOOM..Camera.MAX_ZOOM }
            Board(meta, Scene(items, files, state), camera, fitZoomLimit)
        }
    }

    fun write(board: Board): Entry {
        val (meta, scene, camera) = board
        for ((id, value) in scene.files) {
            val file = picture(meta.id, id)
            if (!file.exists()) file.gzip { it.write(SceneCodec.picture(value).toString()) }
        }
        val entry = summarize(board)
        val header =
            meta
                .json()
                .updated(
                    "centerX" to camera.center.x,
                    "centerY" to camera.center.y,
                    "zoom" to camera.zoom,
                    "fitZoomLimit" to board.fitZoomLimit,
                    "search" to entry.search,
                    "preview" to SceneCodec.elements(entry.preview),
                )
        val bindings = SceneCodec.reverseBindings(scene.items)
        current(meta.id).gzip { out ->
            out.appendLine(header.toString())
            out.appendLine(scene.appState.toString())
            for (item in scene.items) out.appendLine(
                SceneCodec.item(item, bindings[item.id]).toString()
            )
        }
        return entry
    }

    fun checkpoint(id: String, label: String? = null, force: Boolean = false): Revision? {
        val file = current(id)
        if (!file.isFile) return null
        val previous = versions(id)
        val latest = previous.firstOrNull() ?: 0L
        val at = maxOf(now(), latest + 1)
        if (label == null && !force && at - latest < 5 * 60_000) return null
        val header = file.readGzip { parseObject(it.readLine()) }
        val count = header.int("count", 0)
        if (count == 0) return null
        version(id, at).replace { out -> file.inputStream().use { it.copyTo(out) } }
        if (!label.isNullOrBlank())
            version(id, at).resolveSibling("$at.name").replace { it.write(label.toByteArray()) }
        if (owner != null) version(id, at).resolveSibling("$at.pending").createNewFile()
        if (label == null)
            previous
                .filterNot { version(id, it).resolveSibling("$it.name").isFile }
                .drop(39)
                .forEach {
                    version(id, it).delete()
                    uploaded(id, it)
                }
        return Revision(at, label, count)
    }

    private fun versions(id: String, extension: String = "gz") =
        directory(id)
            .resolve("history")
            .listFiles()
            .orEmpty()
            .mapNotNull {
                if (it.extension == extension) it.nameWithoutExtension.toLongOrNull() else null
            }
            .sortedDescending()

    fun pendingHistory(id: String) = versions(id, "pending")

    fun uploaded(id: String, at: Long) {
        version(id, at).resolveSibling("$at.pending").delete()
    }

    fun hasVersion(id: String, at: Long) = version(id, at).isFile

    fun history(id: String) =
        versions(id).mapNotNull { at ->
            try {
                val file = version(id, at)
                val label = file.resolveSibling("$at.name").takeIf { it.isFile }?.readText()
                Revision(at, label, file.readGzip { parseObject(it.readLine()).int("count", 0) })
            } catch (_: Exception) {
                null
            }
        }

    fun remove(id: String) {
        check(directory(id).deleteRecursively())
    }

    fun readLibrary(): JsonObject =
        home.resolve("library.gz").takeIf { it.isFile }?.readGzip { parseObject(it.readText()) }
            ?: JsonObject()

    fun libraryBaseline() =
        home
            .resolve("library.ids")
            .takeIf { it.isFile }
            ?.readText()
            ?.let { parseObject(it).keySet().toSet() }
            .orEmpty()

    fun acknowledgeLibrary(ids: Set<String>) =
        home.resolve("library.ids").replace { out ->
            val value = JsonObject().apply { ids.forEach { addProperty(it, true) } }
            out.write(value.toString().toByteArray())
        }

    fun writeLibrary(data: JsonObject) =
        home.resolve("library.gz").gzip { it.write(data.toString()) }

    fun readSync(id: String): JsonObject =
        directory(id)
            .resolve("sync.gz")
            .takeIf { it.isFile }
            ?.readGzip { parseObject(it.readText()) } ?: JsonObject()

    fun writeSync(id: String, data: JsonObject) =
        directory(id).resolve("sync.gz").gzip { it.write(data.toString()) }
}

fun summarize(board: Board): Entry {
    val items = board.scene.visible
    val preview =
        items.take(64).map { e ->
            // The board picker only needs the silhouette of each object.
            val points =
                if (e.points.size <= 16) e.points
                else List(16) { e.points[it * e.points.lastIndex / 15] }
            e.copy(
                points = points,
                pressures = emptyList(),
                text = e.text.take(80),
                extra = JsonObject(),
            )
        }
    val search =
        items
            .asSequence()
            .filter { it.text.isNotBlank() }
            .joinToString("\n") { it.text }
            .take(32_768)
    return Entry(board.meta, search, preview)
}

fun Meta.json() =
    json(
        "id" to id,
        "name" to name,
        "autoNamed" to autoNamed,
        "createdAt" to createdAt,
        "updatedAt" to updatedAt,
        "pinned" to pinned,
        "trashedAt" to trashedAt,
        "pattern" to pattern,
        "background" to background,
        "count" to count,
    )

fun readMeta(o: JsonObject) =
    Meta(
        id = requireNotNull(o.string("id")),
        name = o.string("name", "Untitled"),
        autoNamed = o.bool("autoNamed"),
        createdAt = o.long("createdAt") ?: now(),
        updatedAt = o.long("updatedAt") ?: now(),
        trashedAt = o.long("trashedAt"),
        pinned = o.bool("pinned"),
        pattern = o.string("pattern", "none"),
        background = o.string("background", "#ffffff"),
        count = o.int("count", 0),
    )

private inline fun <T> File.readGzip(read: (BufferedReader) -> T): T =
    inputStream().use { input -> GZIPInputStream(input.buffered()).bufferedReader().use(read) }

private fun File.gzip(write: (BufferedWriter) -> Unit) = replace { file ->
    val sink =
        object : FilterOutputStream(file) {
            override fun write(b: ByteArray, off: Int, len: Int) = out.write(b, off, len)

            override fun close() = flush() // replace() syncs and closes the descriptor
        }
    GZIPOutputStream(sink.buffered()).bufferedWriter().use(write)
}

// The old document is intact if a write fails or Android stops the process.
private fun File.replace(write: (FileOutputStream) -> Unit) {
    parentFile?.mkdirs()
    val temp = resolveSibling("$name.part")
    try {
        temp.outputStream().use {
            write(it)
            it.fd.sync()
        }
        Files.move(temp.toPath(), toPath(), REPLACE_EXISTING, ATOMIC_MOVE)
    } finally {
        temp.delete()
    }
}
