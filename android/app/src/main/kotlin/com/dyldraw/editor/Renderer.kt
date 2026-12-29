package com.dyldraw.editor

import android.content.Context
import android.graphics.*
import android.util.LruCache
import androidx.core.graphics.PathParser
import androidx.core.graphics.toColorInt
import androidx.core.graphics.withSave
import com.dyldraw.model.*
import kotlin.math.*
import kotlin.random.Random

class Artwork(context: Context) {
    val catalog =
        Catalog(
            context.assets.open("catalog.json").bufferedReader().use { parseObject(it.readText()) }
        )
    private val fonts =
        listOf(400, 500, 600, 700).associateWith { weight ->
            runCatching {
                Typeface.Builder(context.assets, "CabinetGrotesk-Variable.ttf")
                    .setFontVariationSettings("'wght' $weight")
                    .setWeight(weight)
                    .build()
            }
                .getOrNull()
                ?: Typeface.create(
                    "sans-serif",
                    if (weight >= 600) Typeface.BOLD else Typeface.NORMAL,
                )
        }

    fun face(weight: Int) = fonts.getValue(weight)

    fun font(style: Style): Typeface =
        when (style.fontFamily) {
            2 -> Typeface.SANS_SERIF
            3,
            8 -> Typeface.MONOSPACE
            1,
            5,
            6 -> Typeface.create("cursive", Typeface.NORMAL)
            else -> face(500)
        }

    private val paint = ThreadLocal.withInitial {
        Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG)
    }
    val measure: Measure = { text, style ->
        paint
            .get()!!
            .apply {
                typeface = font(style)
                textSize = style.fontSize
            }
            .measureText(text)
    }
}

fun color(value: String, dark: Boolean = false): Int {
    if (value == CLEAR || value == "none") return Color.TRANSPARENT
    val raw =
        try {
            when {
                value.startsWith('#') && value.length == 4 ->
                    ("#" + value.drop(1).flatMap { listOf(it, it) }.joinToString("")).toColorInt()
                value.startsWith('#') && value.length == 9 ->
                    ("#" + value.takeLast(2) + value.substring(1, 7)).toColorInt()
                else -> value.toColorInt()
            }
        } catch (_: IllegalArgumentException) {
            Color.rgb(30, 30, 30)
        }
    if (!dark) return raw
    if (raw == Color.WHITE) return Color.rgb(18, 18, 18)
    val hsv = FloatArray(3)
    Color.colorToHSV(raw, hsv)
    val min = minOf(Color.red(raw), Color.green(raw), Color.blue(raw)) / 255f
    val max = hsv[2]
    hsv[2] = .07f + (1f - min) * .91f
    hsv[1] = ((max - min) / max(.1f, 1f - min)).coerceAtMost(.78f)
    return Color.HSVToColor(Color.alpha(raw), hsv)
}

fun Pt.angleDegrees() = Math.toDegrees(atan2(y, x).toDouble()).toFloat()

fun Float.degrees() = Math.toDegrees(toDouble()).toFloat()

fun Box.toRect() = RectF(left, top, right, bottom)

private data class Geometry(
    val item: Item,
    val path: Path,
    val details: Path?,
    val sketch: Path?,
    val tips: List<Pair<ArrowTip, Path>> = emptyList(),
)

/** Each surface has its own caches. They are never shared with export workers. */
class Renderer(val art: Artwork) {
    private val paint = Paint()
    private val paths = LruCache<String, Geometry>(768)

    private fun brush(ink: Int, width: Float = 0f, opacity: Int = 100): Paint = paint.apply {
        reset()
        isAntiAlias = true
        isFilterBitmap = true
        color = ink
        alpha = Color.alpha(ink) * opacity / 100
        style = if (width > 0) Paint.Style.STROKE else Paint.Style.FILL
        strokeWidth = width
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }

    private fun geometry(e: Item): Geometry {
        paths.get(e.id)?.let { if (it.item === e) return it }
        val path: Path
        var details: Path? = null
        if (e.isPath) {
            path =
                if (e.type == "freedraw") penPath(e)
                else PathParser.createPathFromPathData(e.strokePath())
        } else {
            val outline = e.outline(art.catalog)
            val matrix =
                Matrix().apply {
                    setScale(outline.sx, outline.sy)
                    postTranslate(e.rect.left, e.rect.top)
                }
            path = PathParser.createPathFromPathData(outline.d).apply { transform(matrix) }
            if (outline.details.isNotEmpty())
                details =
                    PathParser.createPathFromPathData(outline.details).apply { transform(matrix) }
        }
        val sketch =
            if (e.style.roughness > 0 && !e.isFrame && e.type != "freedraw") rough(path, e)
            else null
        val tips = e.arrowTips().map { it to PathParser.createPathFromPathData(it.path()) }
        return Geometry(e, path, details, sketch, tips).also { paths.put(e.id, it) }
    }

    private fun penPath(e: Item): Path =
        Path().apply {
            val points = e.points
            if (points.isEmpty()) return@apply
            if (
                points.size == 1 ||
                    (points.size == 2 && (points.last() - points.first()).length < .2f)
            ) {
                addCircle(points[0].x, points[0].y, e.style.width * .8f, Path.Direction.CW)
                return@apply
            }
            val left = ArrayList<Pt>(points.size)
            val right = ArrayList<Pt>(points.size)
            var radius = e.style.width * .75f
            for (i in points.indices) {
                val p = points[i]
                val d = points[min(i + 1, points.lastIndex)] - points[max(0, i - 1)]
                val pressure =
                    e.pressures.getOrNull(i) ?: (.75f - d.length * .008f).coerceIn(.32f, .78f)
                radius = radius * .6f + e.style.width * (.35f + pressure * .95f) * .4f
                val n = Pt(-d.y, d.x) * (radius / max(.01f, d.length))
                left.add(p + n)
                right.add(p - n)
            }
            val outline = left + right.asReversed()
            moveTo(points.first().x, points.first().y)
            for (i in outline.indices) {
                val p = outline[i]
                val next = outline[(i + 1) % outline.size]
                quadTo(p.x, p.y, (p.x + next.x) / 2f, (p.y + next.y) / 2f)
            }
            close()
        }

    private fun rough(src: Path, e: Item): Path {
        val rand = Random(e.seed)
        val amount = e.style.roughness.coerceIn(1, 2) * .85f
        val samples = src.approximate(.45f)
        val result = Path()
        if (samples.size < 6) return result
        fun wobble() = (rand.nextFloat() - .5f) * amount * 2
        var x = samples[1]
        var y = samples[2]
        result.moveTo(x, y)
        for (i in 3 until samples.size step 3) {
            val nextX = samples[i + 1] + wobble()
            val nextY = samples[i + 2] + wobble()
            if (samples[i] == samples[i - 3]) result.moveTo(nextX, nextY)
            else
                result.quadTo(
                    (x + nextX) / 2 + 2 * wobble(),
                    (y + nextY) / 2 + 2 * wobble(),
                    nextX,
                    nextY,
                )
            x = nextX
            y = nextY
        }
        return result
    }

    fun paper(canvas: Canvas, meta: Meta, dark: Boolean, view: Box, zoom: Float) =
        with(canvas) {
            drawColor(color(meta.background, dark))
            if (meta.pattern == "none") return@with
            var step = if (meta.pattern == "lines") 30f else 20f
            while (step * zoom < 12f) step *= 2f
            while (step * zoom > 48f) step /= 2f
            val pen =
                brush(
                    if (dark) 0x38b6cce2 else 0x34223d59,
                    (if (meta.pattern == "dots") 2.2f else .65f) / zoom,
                )
            val startX = floor(view.left / step) * step
            val startY = floor(view.top / step) * step
            val nx = (view.width / step).toInt() + 2
            val ny = (view.height / step).toInt() + 2
            for (j in 0..ny) {
                val y = startY + j * step
                if (meta.pattern == "dots") {
                    for (i in 0..nx) drawPoint(startX + i * step, y, pen)
                } else drawLine(view.left, y, view.right, y, pen)
            }
            if (meta.pattern == "grid")
                for (i in 0..nx) {
                    val x = startX + i * step
                    drawLine(x, view.top, x, view.bottom, pen)
                }
        }

    fun draw(
        canvas: Canvas,
        scene: Scene,
        view: Box,
        dark: Boolean = false,
        images: Map<String, Bitmap> = emptyMap(),
        omitFrames: Boolean = false,
        background: String = "#ffffff",
    ) {
        for (item in scene.visible) {
            if (item.isFrame && omitFrames || !view.intersects(item.bounds.expand(32f))) continue
            val frame = item.frame?.let { scene.byId[it] }?.takeIf { it.visible && it.isFrame }
            canvas.withSave {
                if (frame != null) clipRect(frame.rect.toRect())
                if (item.container != null && scene.byId[item.container]?.type == "arrow") {
                    drawRect(item.rect.expand(4f).toRect(), brush(color(background, dark)))
                }
                drawItem(this, item, dark, images[item.fileId])
            }
        }
    }

    fun drawItem(canvas: Canvas, e: Item, dark: Boolean, bitmap: Bitmap? = null) = canvas.withSave {
        val b = e.rect
        val s = e.style
        rotate(e.angle.degrees(), b.center.x, b.center.y)
        val stroke = color(s.stroke, dark)
        val fill = color(s.fill, dark)
        when {
            e.type == "text" -> {
                val text =
                    if (e.extra.string("originalText") == e.text) e.extra.string("text", e.text)
                    else e.text
                val lines = text.lines()
                val p =
                    brush(stroke, opacity = s.opacity).apply {
                        typeface = art.font(s)
                        textSize = s.fontSize
                        isSubpixelText = true
                        textAlign =
                            when (s.align) {
                                "right" -> Paint.Align.RIGHT
                                "center" -> Paint.Align.CENTER
                                else -> Paint.Align.LEFT
                            }
                    }
                val x =
                    when (s.align) {
                        "right" -> b.right
                        "center" -> b.center.x
                        else -> b.left
                    }
                val line = e.extra.float("lineHeight", 1.25f) * s.fontSize
                val y = b.center.y - (lines.size - 1) * line / 2 - (p.ascent() + p.descent()) / 2
                lines.forEachIndexed { i, textLine -> drawText(textLine, x, y + line * i, p) }
            }
            e.type == "image" && bitmap != null -> {
                val scale = e.extra.array("scale")
                if (scale.size() == 2)
                    scale(scale[0].asFloat, scale[1].asFloat, b.center.x, b.center.y)
                val src =
                    e.extra.obj("crop")?.let { crop ->
                        val sx =
                            bitmap.width /
                                crop.float("naturalWidth", bitmap.width.toFloat()).coerceAtLeast(1f)
                        val sy =
                            bitmap.height /
                                crop
                                    .float("naturalHeight", bitmap.height.toFloat())
                                    .coerceAtLeast(1f)
                        val x = crop.float("x") * sx
                        val y = crop.float("y") * sy
                        Rect(
                            x.toInt(),
                            y.toInt(),
                            (x + crop.float("width") * sx).toInt(),
                            (y + crop.float("height") * sy).toInt(),
                        )
                    }
                drawBitmap(bitmap, src, b.toRect(), brush(Color.WHITE, opacity = s.opacity))
            }
            e.isFrame -> {
                val border = color("#8290a4", dark)
                drawRect(b.toRect(), brush(border, 1.5f))
                drawText(
                    e.text.ifBlank { "Frame" },
                    b.left,
                    b.top - 7f,
                    brush(border).apply {
                        typeface = art.face(600)
                        textSize = 15f
                    },
                )
            }
            e.type == "freedraw" -> drawPath(geometry(e).path, brush(stroke, opacity = s.opacity))
            else -> {
                val g = geometry(e)
                if (fill != Color.TRANSPARENT && (!e.isPath || e.extra.bool("polygon"))) {
                    if (s.fillStyle == "solid") drawPath(g.path, brush(fill, opacity = s.opacity))
                    else
                        withSave {
                            clipPath(g.path)
                            val hatch = brush(fill, max(1f, s.width), s.opacity)
                            val gap = max(max(5f, s.width * 4), (b.width + b.height) / 1800f)
                            for (i in 0..((b.width + b.height) / gap).toInt()) {
                                val x = b.left + i * gap
                                drawLine(x, b.top, x - b.height, b.bottom, hatch)
                                if (s.fillStyle == "cross-hatch")
                                    drawLine(x, b.bottom, x - b.height, b.top, hatch)
                            }
                        }
                }
                val p = brush(stroke, s.width, s.opacity)
                if (s.dash != "solid")
                    p.pathEffect =
                        DashPathEffect(
                            if (s.dash == "dotted") floatArrayOf(.1f, s.width * 3)
                            else floatArrayOf(9f, 7f),
                            0f,
                        )
                drawPath(g.path, p)
                g.details?.let { drawPath(it, p) }
                g.sketch?.let {
                    p.strokeWidth *= .65f
                    p.alpha = p.alpha * 3 / 4
                    drawPath(it, p)
                }
                for ((tip, path) in g.tips) withSave {
                    translate(tip.origin.x, tip.origin.y)
                    rotate(tip.angle.degrees())
                    drawPath(path, brush(stroke, if (tip.filled) 0f else s.width, s.opacity))
                }
                if (e.type == "image" || e.type == "embeddable" || e.type == "iframe") {
                    withSave {
                        clipRect(b.toRect())
                        drawText(
                            e.link ?: "Image",
                            b.left + 8f,
                            b.center.y,
                            brush(color(INK, dark)).apply { textSize = 16f },
                        )
                    }
                }
            }
        }
    }
}
