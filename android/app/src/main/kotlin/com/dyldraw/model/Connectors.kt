package com.dyldraw.model

import kotlin.math.abs

val Item.isConnector
    get() = (type == "line" || type == "arrow") && points.size >= 2

/** A handle sits on a vertex, or inserts a new one just before [index] when dragged. */
data class PointHandle(val index: Int, val point: Pt, val insert: Boolean = false)

private fun Item.worldPoints() = points.map { it.rotate(rect.center, angle) }

fun Item.pointHandles(zoom: Float): List<PointHandle> {
    if (!isConnector || locked) return emptyList()
    val path = worldPoints()
    return buildList {
        for ((i, p) in path.withIndex()) {
            if (i > 0 && (p - path[i - 1]).length * zoom >= 64f) {
                add(PointHandle(i, (p + path[i - 1]) / 2f, true))
            }
            add(PointHandle(i, p))
        }
    }
}

fun Item.withHead(first: Boolean, kind: String?): Item {
    if (!isConnector || locked || head(first) == kind) return this
    return copy(extra = extra.updated((if (first) "startArrowhead" else "endArrowhead") to kind))
}

fun Item.swapHeads(): Item = withHead(true, head(false)).withHead(false, head(true))

val Item.elbowed
    get() = type == "arrow" && extra.bool("elbowed")

/** Explicitly moving a bend takes over from automatic routing. Discard obsolete segment pins. */
private fun Item.routing(automatic: Boolean): Item {
    if (type != "arrow" || (!automatic && !elbowed)) return this
    return copy(
        extra =
            extra.updated(
                "elbowed" to automatic,
                "fixedSegments" to null,
                "startIsSpecial" to null,
                "endIsSpecial" to null,
            )
    )
}

/**
 * Use the longer axis for both legs of an automatic elbow. Anchors and points are in scene space.
 */
private fun orthogonal(path: List<Pt>, a: Item?, b: Item?): List<Pt> {
    val from = a?.rect?.center ?: path.first()
    val to = b?.rect?.center ?: path.last()
    val delta = to - from
    val horizontal = abs(delta.x) >= abs(delta.y)
    val axis =
        if (horizontal) Pt(if (delta.x < 0) -1f else 1f, 0f)
        else Pt(0f, if (delta.y < 0) -1f else 1f)
    val first = a?.let { edgePoint(it, from + axis) } ?: from
    val last = b?.let { edgePoint(it, to - axis) } ?: to
    if (abs(first.x - last.x) < .01f || abs(first.y - last.y) < .01f) return listOf(first, last)
    val middle = (first + last) / 2f
    return if (horizontal) listOf(first, Pt(middle.x, first.y), Pt(middle.x, last.y), last)
    else listOf(first, Pt(first.x, middle.y), Pt(last.x, middle.y), last)
}

internal fun Item.anchoredTo(items: Map<String, Item>, path: List<Pt> = worldPoints()): Item {
    val a = items[start]?.takeIf { it.visible && it.canBind }
    val b = items[end]?.takeIf { it.visible && it.canBind }
    val line =
        if (elbowed) orthogonal(path, a, b)
        else
            path.toMutableList().apply {
                if (a != null)
                    this[0] = edgePoint(a, if (size == 2 && b != null) b.rect.center else this[1])
                if (b != null)
                    this[lastIndex] =
                        edgePoint(
                            b,
                            if (size == 2 && a != null) a.rect.center else this[lastIndex - 1],
                        )
            }
    val routed = if (elbowed) routing(true) else this
    return routed.copy(
        rect = Box.enclosing(line),
        points = line,
        angle = 0f,
        start = a?.id,
        end = b?.id,
    )
}

fun Scene.route(item: Item, elbow: Boolean): Item {
    if (!item.isConnector || item.locked || item.extra.bool("polygon")) return item
    val path = item.worldPoints()
    return item.routing(elbow).anchoredTo(byId, listOf(path.first(), path.last()))
}

fun Scene.dragPoint(item: Item, handle: PointHandle, p: Pt, tolerance: Float): Item {
    if (!item.isConnector || item.locked || handle.index !in item.points.indices) return item
    val path = item.worldPoints().toMutableList()
    val i = handle.index
    val first = !handle.insert && i == 0
    val last = !handle.insert && i == path.lastIndex
    if (handle.insert) path.add(i, p) else path[i] = p
    var edited = item.routing(item.elbowed && (first || last))
    if (item.type == "arrow" && (first || last)) {
        val other = if (first) item.end else item.start
        val target =
            visible.asReversed().firstOrNull {
                it.canBind && !it.locked && it.id != other && it.hits(p, tolerance)
            }
        val key = if (first) "startBinding" else "endBinding"
        edited =
            edited.copy(
                start = if (first) target?.id else item.start,
                end = if (last) target?.id else item.end,
                extra = edited.extra.updated(key to null),
            )
    } else if (item.extra.bool("polygon") && item.points.first() == item.points.last()) {
        if (first) path[path.lastIndex] = p
        if (last) path[0] = p
    }
    return edited.anchoredTo(byId, path)
}

fun Scene.removeBend(item: Item, index: Int): Item {
    if (!item.isConnector || item.locked || index !in 1 until item.points.lastIndex) return item
    if (item.extra.bool("polygon") && item.points.size <= 4) return item
    val path = item.worldPoints().toMutableList().apply { removeAt(index) }
    return item.routing(false).anchoredTo(byId, path)
}
