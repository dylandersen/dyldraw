package com.dyldraw.model

import com.google.gson.*
import kotlin.math.abs

/** The common wire format for .excalidraw, local documents, cloud elements and live rooms. */
object SceneCodec {
    const val MIME = "application/vnd.excalidraw+json"
    private val owned =
        setOf(
            "type",
            "id",
            "x",
            "y",
            "width",
            "height",
            "angle",
            "points",
            "pressures",
            "strokeColor",
            "backgroundColor",
            "strokeWidth",
            "roughness",
            "fillStyle",
            "strokeStyle",
            "opacity",
            "groupIds",
            "frameId",
            "containerId",
            "link",
            "fileId",
            "customData",
            "locked",
            "isDeleted",
            "index",
            "seed",
            "version",
            "versionNonce",
            "updated",
            "boundElements",
        )

    fun encode(
        board: Board,
        includeHidden: Boolean = true,
        includeDeleted: Boolean = false,
    ): JsonObject {
        val items =
            board.scene.items.filter {
                (includeDeleted || !it.deleted) && (includeHidden || !it.hidden)
            }
        val files = JsonObject()
        for (id in items.fileIds()) board.scene.files[id]?.let { files.add(id, picture(it)) }
        return json(
            "type" to "excalidraw",
            "version" to 2,
            "source" to "https://dyldraw.com",
            "elements" to elements(items),
            "appState" to
                board.scene.appState.updated(
                    "viewBackgroundColor" to board.meta.background,
                    "dyldrawPattern" to board.meta.pattern,
                ),
            "files" to files,
        )
    }

    fun decode(doc: JsonObject, name: String? = null): Board {
        require(
            doc.string("type") in listOf(null, "excalidraw") && doc.get("elements") is JsonArray
        ) {
            "Choose a Dyldraw or Excalidraw drawing."
        }
        val items = readItems(doc.array("elements"))
        val state = doc.obj("appState") ?: JsonObject()
        val files =
            doc.obj("files")
                ?.entrySet()
                ?.associate { (key, file) ->
                    key to readPicture(file.asJsonObject, key)
                }
                .orEmpty()
        val scene = Scene(items, files, state)
        val title = name?.takeIf { it.isNotBlank() }
        return Board(
            meta =
                Meta(
                    name = title ?: scene.title() ?: "Untitled",
                    autoNamed = title == null,
                    background = state.string("viewBackgroundColor", "#ffffff"),
                    pattern = state.string("dyldrawPattern")?.takeIf { it in patterns } ?: "none",
                    count = scene.visible.size,
                ),
            scene = scene,
        )
    }

    fun picture(file: Picture) =
        json(
            "id" to file.id,
            "dataURL" to file.dataUrl,
            "mimeType" to file.mime,
            "created" to file.created,
        )

    fun readPicture(file: JsonObject, id: String) =
        Picture(
            id,
            file.string("mimeType", "image/png"),
            requireNotNull(file.string("dataURL")),
            file.long("created") ?: now(),
        )

    fun readItems(array: JsonArray): List<Item> {
        require(array.size() <= 100_000) { "This drawing has too many elements." }
        val items = array.map { readItem(it.asJsonObject) }
        require(items.ids().size == items.size) { "The drawing has duplicate element IDs." }
        return ordered(items)
    }

    fun readItem(o: JsonObject): Item {
        val origin = Pt(o.float("x"), o.float("y"))
        val type = requireNotNull(o.string("type"))
        val id = o.string("id") ?: newId()
        require(id.isNotBlank() && id.length <= 1024)
        val points =
            o.array("points").map {
                val p = it.asJsonArray
                val x = p[0].asFloat
                val y = p[1].asFloat
                require(x.isFinite() && y.isFinite())
                origin + Pt(x, y)
            }
        val rect =
            if (points.isEmpty())
                Box.between(origin, origin + Pt(o.float("width"), o.float("height")))
            else Box.enclosing(points)
        require(rect.corners.all { abs(it.x) <= 100_000_000 && abs(it.y) <= 100_000_000 })
        val extra =
            JsonObject().apply {
                for ((k, v) in o.entrySet()) if (k !in owned) add(k, v)
            }
        return Item(
            type = type,
            id = id,
            rect = rect,
            angle = o.float("angle"),
            style =
                Style(
                    stroke = o.string("strokeColor", INK),
                    fill = o.string("backgroundColor", CLEAR),
                    width = o.float("strokeWidth", 2f).coerceIn(.1f, 100f),
                    roughness = o.int("roughness", 1),
                    dash = o.string("strokeStyle", "solid"),
                    fillStyle = o.string("fillStyle", "hachure"),
                    opacity = o.int("opacity", 100).coerceIn(0, 100),
                    rounded = o.obj("roundness") != null,
                    fontSize = o.float("fontSize", 20f).coerceIn(1f, 2048f),
                    fontFamily = o.int("fontFamily", 58),
                    align = o.string("textAlign", "left"),
                ),
            text =
                when (type) {
                    "text" -> o.string("originalText") ?: o.string("text", "")
                    "frame",
                    "magicframe" -> o.string("name", "")
                    else -> ""
                },
            points = points,
            pressures = o.array("pressures").map { it.asFloat.coerceIn(0f, 1f) },
            groups = o.array("groupIds").map { it.asString },
            frame = o.string("frameId"),
            container = o.string("containerId"),
            fileId = o.string("fileId"),
            link = o.string("link"),
            start = o.obj("startBinding")?.string("elementId"),
            end = o.obj("endBinding")?.string("elementId"),
            custom = o.obj("customData"),
            extra = extra,
            locked = o.bool("locked"),
            deleted = o.bool("isDeleted"),
            seed = o.int("seed", nonce()),
            index = o.string("index"),
            stamp =
                Stamp(o.int("version", 1), o.int("versionNonce", 0), o.long("updated") ?: now()),
        )
    }

    fun reverseBindings(items: List<Item>): Map<String, List<JsonObject>> {
        val bound = mutableMapOf<String, MutableList<JsonObject>>()
        for (e in items) {
            if (e.deleted) continue
            for (target in listOfNotNull(e.container, e.start, e.end).distinct()) {
                bound.getOrPut(target) { mutableListOf() }.add(json("id" to e.id, "type" to e.type))
            }
        }
        return bound
    }

    fun elements(items: List<Item>): JsonArray {
        val bindings = reverseBindings(items)
        return JsonArray(items.size).also { array ->
            items.forEach { array.add(item(it, bindings[it.id])) }
        }
    }

    fun item(e: Item, bound: List<JsonObject>? = null): JsonObject {
        val s = e.style
        val out =
            e.extra.updated(
                "type" to e.type,
                "id" to e.id,
                "x" to e.origin.x,
                "y" to e.origin.y,
                "width" to e.rect.width,
                "height" to e.rect.height,
                "angle" to e.angle,
                "strokeColor" to s.stroke,
                "backgroundColor" to s.fill,
                "strokeWidth" to s.width,
                "roughness" to s.roughness,
                "strokeStyle" to s.dash,
                "fillStyle" to s.fillStyle,
                "opacity" to s.opacity,
                "groupIds" to e.groups,
                "frameId" to e.frame,
                "boundElements" to bound,
                "link" to e.link,
                "locked" to e.locked,
                "seed" to e.seed,
                "isDeleted" to e.deleted,
                "index" to e.index,
                "version" to e.stamp.version,
                "versionNonce" to e.stamp.nonce,
                "updated" to e.stamp.updated,
            )
        if (e.custom != null) out.add("customData", e.custom)
        val rounded =
            s.rounded &&
                (e.type == "rectangle" ||
                    e.type == "diamond" ||
                    e.type == "line" ||
                    e.type == "arrow")
        out.add(
            "roundness",
            if (rounded)
                e.extra.obj("roundness") ?: json("type" to if (e.type == "rectangle") 3 else 2)
            else null,
        )
        if (e.isFrame) out.addProperty("name", e.text.ifBlank { null })
        if (e.type == "text") {
            val display =
                if (e.extra.string("originalText") == e.text) e.extra.string("text", e.text)
                else e.text
            out.addProperty("text", display)
            out.addProperty("originalText", e.text)
            out.addProperty("fontSize", s.fontSize)
            out.addProperty("fontFamily", s.fontFamily)
            out.addProperty("textAlign", s.align)
            out.addProperty(
                "verticalAlign",
                e.extra.string("verticalAlign", if (e.container == null) "top" else "middle"),
            )
            out.addProperty("lineHeight", e.extra.float("lineHeight", 1.25f))
            out.addProperty("containerId", e.container)
            if (!out.has("autoResize")) out.addProperty("autoResize", true)
        }
        if (e.isPath) out.add("points", e.points.map { it - e.origin }.jsonValue())
        if (e.type == "freedraw") {
            out.add("pressures", e.pressures.jsonValue())
            out.addProperty("simulatePressure", e.pressures.size != e.points.size)
            out.add("lastCommittedPoint", null)
        }
        if (e.type == "arrow" || e.type == "line") {
            fun binding(key: String, id: String?): JsonObject? {
                id ?: return null
                val orig = e.extra.obj(key)
                if (orig?.string("elementId") == id) return orig
                return json(
                    "elementId" to id,
                    "mode" to "orbit",
                    "fixedPoint" to Pt(.5001f, .5001f),
                )
            }
            out.add("startBinding", binding("startBinding", e.start))
            out.add("endBinding", binding("endBinding", e.end))
            if (!out.has("startArrowhead")) out.add("startArrowhead", null)
            if (!out.has("endArrowhead"))
                out.addProperty("endArrowhead", if (e.type == "arrow") "arrow" else null)
            if (e.type == "arrow" && !out.has("elbowed")) out.addProperty("elbowed", false)
            if (e.type == "line" && !out.has("polygon")) out.addProperty("polygon", false)
        }
        if (e.type == "image") {
            out.addProperty("fileId", e.fileId)
            if (!out.has("status")) out.addProperty("status", "saved")
            if (!out.has("scale")) out.add("scale", listOf(1, 1).jsonValue())
            if (!out.has("crop")) out.add("crop", null)
        }
        return out
    }
}

// Fractional-indexing's positive integer keys. Normal appends leave all previous indices
// alone. Repair missing or reordered layers in array order, including imported legacy files.
private const val DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

private fun nextIndex(previous: String?): String {
    if (previous == null || previous.first() < 'a') return "a0"
    val size = previous.first() - 'a' + 1
    val digits = previous.substring(1, size + 1).toCharArray()
    for (pos in digits.indices.reversed()) {
        val i = DIGITS.indexOf(digits[pos])
        if (i < DIGITS.lastIndex) {
            digits[pos] = DIGITS[i + 1]
            return previous.first() + digits.concatToString()
        }
        digits[pos] = '0'
    }
    if (previous.first() == 'z') return previous + 'V'
    return (previous.first() + 1) + "0".repeat(size + 1)
}

fun ordered(items: List<Item>): List<Item> {
    var last: String? = null
    return items.map { item ->
        val key = item.index
        val head = key?.firstOrNull()
        val count =
            when (head) {
                in 'a'..'z' -> head!! - 'a' + 2
                in 'A'..'Z' -> 'Z' - head!! + 2
                else -> Int.MAX_VALUE
            }
        val valid =
            key != null &&
                key.length >= count &&
                key.all { it in DIGITS } &&
                (key.length == count || !key.endsWith('0')) &&
                (last == null || key > last)
        last = if (valid) key else nextIndex(last)
        if (valid) item else item.copy(index = last)
    }
}
