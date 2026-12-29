package com.dyldraw.model

import kotlin.math.*

typealias Measure = (String, Style) -> Float

val estimateWidth: Measure = { text, style -> text.length * style.fontSize * .53f }

fun wrap(text: String, width: Float, style: Style, measure: Measure): List<String> {
    val result = mutableListOf<String>()
    for (paragraph in text.split('\n')) {
        if (paragraph.isEmpty() || measure(paragraph, style) <= width) {
            result.add(paragraph)
            continue
        }
        var from = 0
        while (from < paragraph.length) {
            var lo = from + 1
            var hi = paragraph.length.coerceAtMost(from + 4096)
            while (lo < hi) {
                val mid = (lo + hi + 1) / 2
                if (measure(paragraph.substring(from, mid), style) <= width) lo = mid
                else hi = mid - 1
            }
            if (lo < paragraph.length && paragraph[lo].isLowSurrogate()) lo++
            val space = if (lo == paragraph.length) -1 else paragraph.lastIndexOf(' ', lo)
            val end = if (space > from) space else lo
            result.add(paragraph.substring(from, end))
            from = if (space > from) end + 1 else end
        }
    }
    return result
}

fun writing(
    text: String,
    center: Pt,
    style: Style = Style(),
    measure: Measure = estimateWidth,
): Item {
    val lines = text.lines()
    val width = max(1f, lines.maxOf { measure(it, style) })
    val height = style.fontSize * 1.25f * lines.size
    return Item(
        "text",
        Box.around(center, width, height),
        style = style.copy(fill = CLEAR),
        text = text,
    )
}

fun labelFor(shape: Item, text: String, measure: Measure = estimateWidth, size: Float = 20f): Item {
    val style = Style(fontSize = size, align = "center", roughness = 0)
    return fitLabel(
        writing(text, shape.rect.center, style, measure)
            .copy(
                container = shape.id,
                groups = shape.groups,
                frame = shape.frame,
            ),
        shape,
        measure,
    )
}

fun labelWidth(item: Item): Float {
    val w = item.rect.width
    return when {
        item.type == "arrow" -> max(w * .6f, 90f)
        item.type == "ellipse" -> w * .70f
        item.type == "diamond" -> w * .59f
        item.shape != null -> w * .70f
        else -> w - 16f
    }.coerceAtLeast(12f)
}

fun fitLabel(label: Item, target: Item, measure: Measure): Item {
    val lines = wrap(label.text, labelWidth(target), label.style, measure)
    val w = lines.maxOfOrNull { measure(it, label.style) }?.coerceAtLeast(1f) ?: 1f
    val h = lines.size * label.style.fontSize * 1.25f
    val center =
        if (target.type == "arrow" && target.points.size > 2) {
            target.points[target.points.size / 2]
        } else target.rect.center
    return label.copy(
        rect = Box.around(center, w, h),
        frame = target.frame,
        groups = target.groups,
        angle = if (target.type == "arrow") 0f else target.angle,
        extra =
            label.extra.updated("text" to lines.joinToString("\n"), "originalText" to label.text),
    )
}

fun edgePoint(item: Item, toward: Pt): Pt {
    val center = item.rect.center
    val delta = toward.rotate(center, -item.angle) - center
    if (delta.length < .001f) return center
    val x = abs(delta.x) / max(1f, item.rect.width / 2)
    val y = abs(delta.y) / max(1f, item.rect.height / 2)
    val norm =
        when (item.type) {
            "diamond" -> x + y
            "ellipse" -> hypot(x, y)
            else -> max(x, y)
        }
    return (center + delta / norm + delta * (5f / delta.length)).rotate(center, item.angle)
}

fun connector(a: Item, b: Item, style: Style = Style(roughness = 0)): Item {
    val start = edgePoint(a, b.rect.center)
    val end = edgePoint(b, a.rect.center)
    return Item(
        "arrow",
        Box.between(start, end),
        style = style.copy(fill = CLEAR),
        start = a.id,
        end = b.id,
        points = listOf(start, end),
    )
}

/** Recompute dependents only when their anchor changes. Keep paths from imported files as drawn. */
fun rebind(old: Scene, items: List<Item>, measure: Measure): List<Item> {
    val byId = items.associateByTo(mutableMapOf()) { it.id }
    fun changed(e: Item): Boolean {
        val previous = old.byId[e.id] ?: return false
        return previous.rect != e.rect || previous.angle != e.angle || previous.deleted != e.deleted
    }
    for (item in items) {
        if (item.deleted || item.type != "arrow" || item.points.size < 2) continue
        val a = byId[item.start]
        val b = byId[item.end]
        if (a?.let(::changed) != true && b?.let(::changed) != true) continue
        val points = item.points.toMutableList()
        if (a != null && !a.deleted)
            points[0] =
                edgePoint(a, if (points.size == 2 && b != null) b.rect.center else points[1])
        if (b != null && !b.deleted)
            points[points.lastIndex] =
                edgePoint(
                    b,
                    if (points.size == 2 && a != null) a.rect.center
                    else points[points.lastIndex - 1],
                )
        byId[item.id] =
            item.copy(
                rect = Box.enclosing(points),
                points = points,
                start = a?.takeUnless { it.deleted }?.id,
                end = b?.takeUnless { it.deleted }?.id,
            )
    }
    for (item in items) {
        if (item.deleted || item.container == null) continue
        val parent = byId[item.container] ?: continue
        val prev = old.byId[item.id]
        byId[item.id] =
            when {
                parent.deleted -> item.copy(deleted = true)
                changed(parent) ||
                    prev?.text != item.text ||
                    prev.style != item.style ||
                    parent.groups != item.groups ||
                    parent.frame != item.frame -> fitLabel(item, parent, measure)
                else -> item
            }
    }
    return items.map { byId.getValue(it.id) }
}

fun Scene.expandSelection(ids: Set<String>, groups: Boolean = true): Set<String> {
    val selectedGroups =
        if (groups) ids.mapNotNullTo(hashSetOf()) { byId[it]?.groups?.lastOrNull() } else emptySet()
    val out = ids.toMutableSet()
    for (item in visible) {
        if (item.groups.any { it in selectedGroups } || item.frame in ids) out += item.id
    }
    for (item in visible) if (item.container in out) out += item.id
    return out
}

fun copyItems(items: List<Item>, delta: Pt = Pt.Zero): List<Item> {
    val ids = items.associate { it.id to newId() }
    val groups = mutableMapOf<String, String>()
    return items.map { e ->
        e.move(delta)
            .copy(
                id = ids.getValue(e.id),
                groups = e.groups.map { groups.getOrPut(it, ::newId) },
                frame = ids[e.frame],
                container = ids[e.container],
                start = ids[e.start],
                end = ids[e.end],
                stamp = Stamp(),
                seed = nonce(),
                index = null,
            )
    }
}
