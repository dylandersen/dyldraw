package com.dyldraw.model

private const val CLIPBOARD = "excalidraw/clipboard"

fun Scene.clipboardText(): String {
    val drawing = SceneCodec.encode(Board(scene = this), includeHidden = false)
    drawing.remove("appState")
    drawing.addProperty("type", CLIPBOARD)
    return drawing.toString()
}

fun readClipboardScene(value: String): Scene? {
    if (!value.trimStart().startsWith("{")) return null
    val doc =
        try {
            parseObject(value)
        } catch (_: RuntimeException) {
            return null
        }
    if (doc.string("type") !in setOf(CLIPBOARD, "excalidraw-api/clipboard", "excalidraw"))
        return null
    doc.addProperty("type", "excalidraw")
    val scene = SceneCodec.decode(doc).scene
    require(scene.visible.isNotEmpty())
    val used = scene.visible.fileIds()
    return scene.copy(items = scene.visible, files = scene.files.filterKeys { it in used })
}

/** Remap object references and do not let a file ID in a pasted scene replace another picture. */
fun Scene.copyTo(existing: Map<String, Picture>): Scene {
    val ids = files.mapValues { (id, file) ->
        val other = existing[id]
        if (other == null || other.dataUrl == file.dataUrl) id else newId()
    }
    val values =
        files
            .map { (id, file) ->
                val key = ids.getValue(id)
                key to file.copy(id = key)
            }
            .toMap()
    val next =
        copyItems(visible).map { item ->
            val oldId = item.fileId ?: return@map item
            item.copy(fileId = ids[oldId] ?: oldId.takeUnless { it in existing })
        }
    return Scene(next, existing + values)
}

fun clipboardTable(
    value: String,
    measure: Measure = estimateWidth,
    explicit: Boolean = false,
): List<Item>? {
    if (!explicit && '\t' !in value) return null
    val rows =
        try {
            parseTable(value)
        } catch (_: IllegalArgumentException) {
            return null
        }
    val columns = rows.first().size
    if (!explicit && (columns < 2 || rows.any { it.size != columns })) return null
    return table(rows.size, rows.maxOf { it.size }, rows, measure)
}
