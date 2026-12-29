package com.dyldraw.model

import kotlin.math.*

data class Pt(val x: Float, val y: Float) {
    operator fun plus(p: Pt) = Pt(x + p.x, y + p.y)

    operator fun minus(p: Pt) = Pt(x - p.x, y - p.y)

    operator fun times(f: Float) = Pt(x * f, y * f)

    operator fun div(f: Float) = Pt(x / f, y / f)

    val length
        get() = hypot(x, y)

    fun rotate(center: Pt, angle: Float): Pt {
        if (angle == 0f) return this
        val v = this - center
        return center + Pt(v.x * cos(angle) - v.y * sin(angle), v.x * sin(angle) + v.y * cos(angle))
    }

    fun distanceToSegment(a: Pt, b: Pt): Float {
        val v = b - a
        val t = ((x - a.x) * v.x + (y - a.y) * v.y) / max(0.00001f, v.x * v.x + v.y * v.y)
        return (this - (a + v * t.coerceIn(0f, 1f))).length
    }

    companion object {
        val Zero = Pt(0f, 0f)
    }
}

data class Box(val left: Float, val top: Float, val right: Float, val bottom: Float) {
    val width
        get() = right - left

    val height
        get() = bottom - top

    val center
        get() = Pt((left + right) / 2, (top + bottom) / 2)

    val start
        get() = Pt(left, top)

    val end
        get() = Pt(right, bottom)

    val corners
        get() = listOf(start, Pt(right, top), end, Pt(left, bottom))

    operator fun contains(p: Pt) = p.x in left..right && p.y in top..bottom

    operator fun contains(b: Box) = b.start in this && b.end in this

    fun intersects(b: Box) =
        left <= b.right && right >= b.left && top <= b.bottom && bottom >= b.top

    fun expand(d: Float) = Box(left - d, top - d, right + d, bottom + d)

    fun move(p: Pt) = Box(left + p.x, top + p.y, right + p.x, bottom + p.y)

    fun union(b: Box) =
        Box(min(left, b.left), min(top, b.top), max(right, b.right), max(bottom, b.bottom))

    fun at(u: Float, v: Float) = Pt(left + u * width, top + v * height)

    fun rotated(angle: Float) =
        if (angle == 0f) this else enclosing(corners.map { it.rotate(center, angle) })

    companion object {
        fun between(a: Pt, b: Pt) = Box(min(a.x, b.x), min(a.y, b.y), max(a.x, b.x), max(a.y, b.y))

        fun around(p: Pt, w: Float, h: Float) =
            Box(p.x - w / 2, p.y - h / 2, p.x + w / 2, p.y + h / 2)

        fun enclosing(points: List<Pt>): Box {
            if (points.isEmpty()) return around(Pt.Zero, 0f, 0f)
            return Box(
                points.minOf { it.x },
                points.minOf { it.y },
                points.maxOf { it.x },
                points.maxOf { it.y },
            )
        }
    }
}

/** Center in scene coordinates, scale in dp per drawing unit. Resizing keeps the same subject. */
data class Camera(val center: Pt = Pt.Zero, val zoom: Float = 1f) {
    fun world(screen: Pt, size: Pt) = center + (screen - size / 2f) / zoom

    fun screen(world: Pt, size: Pt) = (world - center) * zoom + size / 2f

    fun view(size: Pt) = Box.around(center, size.x / zoom, size.y / zoom)

    fun transform(oldFocus: Pt, newFocus: Pt, factor: Float, size: Pt): Camera {
        val scale = (zoom * factor).coerceIn(MIN_ZOOM, MAX_ZOOM)
        return Camera(world(oldFocus, size) - (newFocus - size / 2f) / scale, scale)
    }

    companion object {
        const val MIN_ZOOM = .02f
        const val MAX_ZOOM = 30f

        fun fit(box: Box, size: Pt, maxZoom: Float = 2f): Camera {
            val z =
                min(
                    size.x.coerceAtLeast(1f) / max(box.width, 1f),
                    size.y.coerceAtLeast(1f) / max(box.height, 1f),
                )
            return Camera(box.center, z.coerceIn(MIN_ZOOM, maxZoom))
        }
    }
}
