package com.dyldraw.model

import com.google.gson.JsonObject
import java.util.UUID
import kotlin.math.*
import kotlin.random.Random

fun newId(): String = UUID.randomUUID().toString().replace("-", "").take(20)

fun now() = System.currentTimeMillis()

fun nonce() = Random.nextInt(1, Int.MAX_VALUE)

const val INK = "#1e1e1e"
const val CLEAR = "transparent"
val pastels =
    listOf("#a5d8ff", "#d0bfff", "#ffec99", "#b2f2bb", "#ffc9c9", "#fcc2d7", "#ffd8a8", "#96f2d7")
val inks = listOf(INK, "#e03131", "#2f9e44", "#1971c2", "#f08c00", "#6741d9", "#0c8599", "#ffffff")
val patterns = listOf("none", "dots", "grid", "lines")

data class Style(
    val stroke: String = INK,
    val fill: String = CLEAR,
    val width: Float = 2f,
    val roughness: Int = 1,
    val dash: String = "solid",
    val fillStyle: String = "solid",
    val opacity: Int = 100,
    val rounded: Boolean = true,
    val fontSize: Float = 20f,
    val fontFamily: Int = 58,
    val align: String = "left",
)

data class Stamp(val version: Int = 1, val nonce: Int = nonce(), val updated: Long = now()) {
    fun newerThan(other: Stamp) =
        version > other.version || (version == other.version && nonce < other.nonce)

    fun next() = Stamp(version + 1)

    fun matches(other: Stamp) = version == other.version && nonce == other.nonce
}

/**
 * The scene keeps the site's element IDs and relationships. [extra] contains fields that this
 * editor retains in the website's format, including crops and connector metadata. Treat it as
 * immutable and copy it before editing, just like the other parts of a history entry.
 */
data class Item(
    val type: String,
    val rect: Box,
    val id: String = newId(),
    val style: Style = Style(),
    val angle: Float = 0f,
    val text: String = "",
    val points: List<Pt> = emptyList(), // absolute, before rotation
    val pressures: List<Float> = emptyList(),
    val groups: List<String> = emptyList(),
    val container: String? = null,
    val frame: String? = null,
    val start: String? = null,
    val end: String? = null,
    val fileId: String? = null,
    val link: String? = null,
    val custom: JsonObject? = null,
    val extra: JsonObject = JsonObject(),
    val locked: Boolean = false,
    val deleted: Boolean = false,
    val seed: Int = nonce(),
    val index: String? = null,
    val stamp: Stamp = Stamp(),
) {
    val hidden
        get() = custom?.let { it.has("comment") || it.has("workshop") } == true

    val visible
        get() = !deleted && !hidden

    val isFrame
        get() = type == "frame" || type == "magicframe"

    val isPath
        get() = type == "line" || type == "arrow" || type == "freedraw"

    val isShape
        get() = type == "rectangle" || type == "diamond" || type == "ellipse"

    val canBind
        get() = isShape || type == "image" || type == "text" && container == null

    val shape
        get() = custom?.string("shape")

    val cell
        get() = custom?.obj("table")

    val bounds
        get() = rect.rotated(angle)

    val origin
        get() = points.firstOrNull() ?: rect.start

    fun move(d: Pt) =
        if (d == Pt.Zero) this else copy(rect = rect.move(d), points = points.map { it + d })

    fun resize(to: Box): Item {
        val sx = to.width / rect.width.coerceAtLeast(.001f)
        val sy = to.height / rect.height.coerceAtLeast(.001f)
        return copy(
            rect = to,
            points =
                points.map { p -> to.start + Pt((p.x - rect.left) * sx, (p.y - rect.top) * sy) },
            style =
                if (type == "text") style.copy(fontSize = (style.fontSize * sy).coerceIn(4f, 512f))
                else style,
        )
    }

    fun hits(point: Pt, tolerance: Float): Boolean {
        val p = point.rotate(rect.center, -angle)
        if (p !in rect.expand(tolerance)) return false
        if (points.isNotEmpty()) {
            if (points.size == 1) return (points[0] - p).length <= tolerance
            return (1..points.lastIndex).any {
                p.distanceToSegment(points[it - 1], points[it]) <= tolerance + style.width
            }
        }
        val d = p - rect.center
        val nx = abs(d.x) / (rect.width / 2 + tolerance).coerceAtLeast(.01f)
        val ny = abs(d.y) / (rect.height / 2 + tolerance).coerceAtLeast(.01f)
        return when (type) {
            "ellipse" -> nx * nx + ny * ny <= 1
            "diamond" -> nx + ny <= 1
            "frame",
            "magicframe" -> p !in rect.expand(-tolerance)
            else -> true
        }
    }
}

data class Picture(val id: String, val mime: String, val dataUrl: String, val created: Long = now())

data class Meta(
    val id: String = newId(),
    val name: String = "Untitled",
    val autoNamed: Boolean = true,
    val createdAt: Long = now(),
    val updatedAt: Long = createdAt,
    val trashedAt: Long? = null,
    val pinned: Boolean = false,
    val background: String = "#ffffff",
    val pattern: String = "none",
    val count: Int = 0,
)

data class Scene(
    val items: List<Item> = emptyList(),
    val files: Map<String, Picture> = emptyMap(),
    val appState: JsonObject = JsonObject(),
) {
    val byId by lazy(LazyThreadSafetyMode.PUBLICATION) { items.associateBy { it.id } }
    val visible by lazy(LazyThreadSafetyMode.PUBLICATION) { items.filter { it.visible } }
    val slides by
        lazy(LazyThreadSafetyMode.PUBLICATION) {
            val rows = mutableListOf<MutableList<Item>>()
            for (frame in visible.filter { it.isFrame }.sortedBy { it.rect.top }) {
                val row = rows.lastOrNull()
                if (row != null && frame.rect.top < row.first().rect.center.y) row.add(frame)
                else rows.add(mutableListOf(frame))
            }
            rows.flatMap { it.sortedBy { item -> item.rect.left } }
        }

    fun label(id: String) = visible.firstOrNull { it.container == id && it.type == "text" }

    fun hit(p: Pt, tolerance: Float, includeLocked: Boolean = false): Item? {
        val target =
            visible.asReversed().firstOrNull {
                (includeLocked || !it.locked) && it.hits(p, tolerance)
            } ?: return null
        return target.container?.let { byId[it] }?.takeIf { it.visible } ?: target
    }

    fun title(): String? {
        val best =
            visible
                .asSequence()
                .filter { it.type == "text" && it.text.isNotBlank() }
                .maxWithOrNull(
                    compareBy<Item> { it.style.fontSize * if (it.container == null) 1f else .6f }
                        .thenBy { -it.rect.top }
                ) ?: return null
        val line = best.text.trim().substringBefore('\n').trim()
        return if (line.length <= 48) line else line.take(47).trimEnd() + "…"
    }
}

data class Board(
    val meta: Meta = Meta(),
    val scene: Scene = Scene(),
    val camera: Camera = Camera(),
    // Local view preference. A missing value restores the exact manual position.
    val fitZoomLimit: Float? = null,
)

fun List<Item>.bounds(): Box? =
    asSequence().filter { it.visible }.map { it.bounds }.reduceOrNull(Box::union)

fun List<Item>.fileIds() = mapNotNullTo(mutableSetOf()) { it.fileId }

fun Iterable<Item>.ids() = mapTo(linkedSetOf()) { it.id }

fun mergeItems(local: List<Item>, remote: List<Item>): List<Item> {
    val result = local.associateByTo(linkedMapOf()) { it.id }
    for (item in remote) {
        val old = result[item.id]
        if (old == null || item.stamp.newerThan(old.stamp)) result[item.id] = item
    }
    return result.values.sortedWith(compareBy<Item> { it.index ?: "~" }.thenBy { it.id })
}
