package com.dyldraw.model

import com.google.gson.JsonPrimitive
import kotlin.math.min

val fullImage = Box(0f, 0f, 1f, 1f)

private fun Item.mirrored(axis: Int): Boolean {
    val scale = extra.array("scale")
    return scale.size() == 2 && (scale[axis] as? JsonPrimitive)?.asString?.toFloatOrNull() == -1f
}

val Item.flipX
    get() = mirrored(0)
val Item.flipY
    get() = mirrored(1)

fun Item.flip(horizontal: Boolean): Item {
    if (type != "image" || locked) return this
    val x = if (flipX != horizontal) -1 else 1
    val y = if (flipY == horizontal) -1 else 1
    return copy(extra = extra.updated("scale" to listOf(x, y)))
}

/** Source fractions, independent of the subsampling used for a preview bitmap. */
val Item.sourceCrop: Box
    get() {
        val crop = extra.obj("crop") ?: return fullImage
        val w = crop.float("naturalWidth")
        val h = crop.float("naturalHeight")
        if (w <= 0f || h <= 0f) return fullImage
        val x = crop.float("x").coerceIn(0f, w)
        val y = crop.float("y").coerceIn(0f, h)
        val r = min(w, x + crop.float("width"))
        val b = min(h, y + crop.float("height"))
        if (r <= x || b <= y) return fullImage
        return Box(x / w, y / h, r / w, b / h).takeIf { it.width > 0f && it.height > 0f }
            ?: fullImage
    }

/** Converts normalized coordinates in either direction between source and displayed image. */
fun Box.mirror(x: Boolean, y: Boolean) =
    Box(
        if (x) 1f - right else left,
        if (y) 1f - bottom else top,
        if (x) 1f - left else right,
        if (y) 1f - top else bottom,
    )

val Item.displayCrop
    get() = sourceCrop.mirror(flipX, flipY)

/** Keep the same pixels at the same world locations, including rotated and mirrored pictures. */
fun Item.cropped(display: Box, natural: Pt): Item {
    if (
        type != "image" ||
            locked ||
            display !in fullImage ||
            display.width <= 0f ||
            display.height <= 0f ||
            natural.x <= 0f ||
            natural.y <= 0f
    )
        return this
    val old = displayCrop
    if (old == display && (display != fullImage || extra.obj("crop") == null)) return this
    val w = rect.width / old.width
    val h = rect.height / old.height
    val delta = display.center - old.center
    val center = (rect.center + Pt(delta.x * w, delta.y * h)).rotate(rect.center, angle)
    val next = Box.around(center, display.width * w, display.height * h)
    if (
        next.corners.any {
            !it.x.isFinite() ||
                !it.y.isFinite() ||
                kotlin.math.abs(it.x) > 100_000_000 ||
                kotlin.math.abs(it.y) > 100_000_000
        }
    )
        return this
    val src = display.mirror(flipX, flipY)
    val crop =
        if (display == fullImage) null
        else
            json(
                "x" to src.left * natural.x,
                "y" to src.top * natural.y,
                "width" to src.width * natural.x,
                "height" to src.height * natural.y,
                "naturalWidth" to natural.x,
                "naturalHeight" to natural.y,
            )
    return copy(rect = next, extra = extra.updated("crop" to crop))
}

/** Drag any corner, edge or the interior. [grip] and [delta] are normalized to the preview. */
fun Box.dragCrop(grip: Pt, delta: Pt, minimum: Pt): Box {
    if (grip == Pt.Zero)
        return move(
            Pt(
                delta.x.coerceIn(-left, 1f - right),
                delta.y.coerceIn(-top, 1f - bottom),
            )
        )
    val minX = min(width, minimum.x)
    val minY = min(height, minimum.y)
    return Box(
        if (grip.x < 0) (left + delta.x).coerceIn(0f, (right - minX).coerceAtLeast(0f)) else left,
        if (grip.y < 0) (top + delta.y).coerceIn(0f, (bottom - minY).coerceAtLeast(0f)) else top,
        if (grip.x > 0) (right + delta.x).coerceIn((left + minX).coerceAtMost(1f), 1f) else right,
        if (grip.y > 0) (bottom + delta.y).coerceIn((top + minY).coerceAtMost(1f), 1f) else bottom,
    )
}

fun imageFrame(size: Pt, aspect: Float): Box {
    val w = min(size.x, size.y * aspect)
    return Box.around(size / 2f, w, w / aspect)
}

fun Box.at(box: Box) = Box.between(at(box.left, box.top), at(box.right, box.bottom))
