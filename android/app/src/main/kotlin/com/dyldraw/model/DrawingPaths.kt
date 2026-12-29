package com.dyldraw.model

import kotlin.math.*

/** Local vector artwork is shared by the Android canvas, shape picker and SVG exporter. */
data class Outline(val d: String, val details: String = "", val sx: Float = 1f, val sy: Float = 1f)

fun Item.outline(catalog: Catalog): Outline {
    val w = rect.width
    val h = rect.height
    val spec = catalog.outlines[shape]
    if (spec != null && shape != "pill") {
        return Outline(
            if (style.rounded) spec.rounded else spec.path,
            spec.details,
            w / spec.width,
            h / spec.height,
        )
    }
    val rx = w / 2
    val ry = h / 2
    if (type == "ellipse") return Outline("M0 $ry A$rx $ry 0 1 1 $w $ry A$rx $ry 0 1 1 0 $ry Z")
    if (type == "diamond") {
        if (!style.rounded) return Outline("M$rx 0 L$w $ry L$rx $h L0 $ry Z")
        val k = min(.24f, 16f / max(1f, hypot(rx, ry)))
        val x = k * rx
        val y = k * ry
        return Outline(
            "M${rx + x} $y L${w - x} ${ry - y} Q$w $ry ${w - x} ${ry + y} " +
                "L${rx + x} ${h - y} Q$rx $h ${rx - x} ${h - y} L$x ${ry + y} Q0 $ry $x ${ry - y} " +
                "L${rx - x} $y Q$rx 0 ${rx + x} $y Z"
        )
    }
    val r =
        when {
            shape == "pill" -> min(rx, ry)
            isFrame || !style.rounded -> 0f
            else -> min(32f, min(w, h) * .22f)
        }
    if (r == 0f) return Outline("M0 0 H$w V$h H0 Z")
    return Outline(
        "M$r 0 H${w-r} Q$w 0 $w $r V${h-r} Q$w $h ${w-r} $h H$r Q0 $h 0 ${h-r} V$r Q0 0 $r 0 Z"
    )
}

fun Item.strokePath(): String = buildString {
    if (points.isEmpty()) return@buildString
    val start = points.first()
    append("M${start.x} ${start.y}")
    if (points.size == 1) append("l.01 .01")
    for (i in 1..points.lastIndex) {
        val p = points[i]
        if ((type == "freedraw" || style.rounded) && i < points.lastIndex) {
            val before = points[i - 1]
            val after = points[i + 1]
            val r =
                if (type == "freedraw") .5f
                else min(.5f, 15f / max(.1f, max((before - p).length, (after - p).length)))
            val a = p + (before - p) * r
            val b = p + (after - p) * r
            append(" L${a.x} ${a.y} Q${p.x} ${p.y} ${b.x} ${b.y}")
        } else append(" L${p.x} ${p.y}")
    }
    if (extra.bool("polygon")) append(" Z")
}

fun Item.head(first: Boolean): String? {
    val key = if (first) "startArrowhead" else "endArrowhead"
    return if (extra.has(key)) extra.string(key)
    else if (!first && type == "arrow") "arrow" else null
}

data class ArrowTip(val origin: Pt, val angle: Float, val size: Float, val kind: String)

fun Item.arrowTips(): List<ArrowTip> {
    if (points.size < 2 || (type != "arrow" && type != "line")) return emptyList()
    return listOfNotNull(true, false).mapNotNull { first ->
        val kind = head(first) ?: return@mapNotNull null
        val p = if (first) points.first() else points.last()
        val v = p - (if (first) points[1] else points[points.lastIndex - 1])
        if (v.length < .01f) return@mapNotNull null
        ArrowTip(p, atan2(v.y, v.x), min(16f + style.width * 2, v.length * .45f), kind)
    }
}

fun ArrowTip.path(): String {
    val x = -size
    val y = size * .38f
    return when {
        kind == "bar" -> "M0 -$y V$y"
        kind == "dot" || kind.startsWith("circle") ->
            "M0 0 A$y $y 0 1 1 ${-2*y} 0 A$y $y 0 1 1 0 0 Z"
        kind.startsWith("diamond") -> "M0 0 L${x/2} $y L$x 0 L${x/2} -$y Z"
        kind.startsWith("triangle") -> "M$x -$y L0 0 L$x $y Z"
        kind == "crowfoot_one" -> "M${x*.5f} -$y V$y"
        kind == "crowfoot_one_or_many" -> "M0 -$y L${x*.7f} 0 L0 $y M$x -$y V$y"
        kind == "crowfoot_many" -> "M0 -$y L$x 0 L0 $y"
        else -> "M$x -$y L0 0 L$x $y"
    }
}

val ArrowTip.filled
    get() = kind in listOf("dot", "circle", "diamond", "triangle")

/** Shared pressure outline for interactive rendering and vector export. */
internal inline fun Item.tracePen(
    dot: (Pt, Float) -> Unit,
    move: (Pt) -> Unit,
    curve: (Pt, Pt) -> Unit,
) {
    if (points.isEmpty()) return
    if (points.size == 1 || (points.size == 2 && (points.last() - points.first()).length < .2f)) {
        dot(points.first(), style.width * .8f)
        return
    }
    val left = ArrayList<Pt>(points.size)
    val right = ArrayList<Pt>(points.size)
    var radius = style.width * .75f
    for (i in points.indices) {
        val p = points[i]
        val d = points[min(i + 1, points.lastIndex)] - points[max(0, i - 1)]
        val pressure = pressures.getOrNull(i) ?: (.75f - d.length * .008f).coerceIn(.32f, .78f)
        radius = radius * .6f + style.width * (.35f + pressure * .95f) * .4f
        val n = Pt(-d.y, d.x) * (radius / max(.01f, d.length))
        left.add(p + n)
        right.add(p - n)
    }
    val outline = left + right.asReversed()
    move(points.first())
    for (i in outline.indices) {
        val p = outline[i]
        val next = outline[(i + 1) % outline.size]
        curve(p, (p + next) / 2f)
    }
}

val Item.hatchGap
    get() = max(max(5f, style.width * 4), (rect.width + rect.height) / 1800f)
