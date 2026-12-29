package com.dyldraw.storage

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.RectF
import androidx.core.graphics.createBitmap
import com.caverock.androidsvg.SVG
import com.dyldraw.model.Picture
import java.util.Base64
import kotlin.math.max
import kotlin.math.roundToInt

const val MAX_IMAGE_BYTES = 10 * 1024 * 1024
private const val MAX_SIDE = 3072

/** Divide the bitmap budget across visible pictures. Original files stay intact for sharing. */
fun pictureSide(count: Int, heapBytes: Long = Runtime.getRuntime().maxMemory()): Int {
    val budget = (heapBytes / 6).coerceAtMost(64L * 1024 * 1024)
    return kotlin.math.sqrt(budget / 4.0 / max(1, count)).toInt().coerceIn(32, MAX_SIDE)
}

fun Picture.bytes(): ByteArray {
    require(dataUrl.startsWith("data:image/") && dataUrl.length <= 16 * 1024 * 1024)
    val prefix = dataUrl.substringBefore(',')
    val data = dataUrl.substringAfter(',')
    return if (prefix.endsWith(";base64")) Base64.getMimeDecoder().decode(data)
    else java.net.URLDecoder.decode(data.replace("+", "%2B"), "UTF-8").toByteArray()
}

fun newPicture(bytes: ByteArray, mime: String): Picture {
    require(bytes.size <= MAX_IMAGE_BYTES && mime.startsWith("image/"))
    return Picture(
        digest(bytes),
        mime,
        "data:$mime;base64,${Base64.getEncoder().encodeToString(bytes)}",
    )
}

fun decodePicture(file: Picture, maxSide: Int = MAX_SIDE): Bitmap? =
    try {
        val bytes = file.bytes()
        if (file.mime == "image/svg+xml") {
            val xml = bytes.toString(Charsets.UTF_8)
            require(!xml.contains("<!ENTITY", true) && !xml.contains("<!DOCTYPE", true))
            val svg = SVG.getFromString(xml)
            val w = svg.documentWidth.takeIf { it > 0 } ?: svg.documentViewBox?.width() ?: 512f
            val h = svg.documentHeight.takeIf { it > 0 } ?: svg.documentViewBox?.height() ?: 512f
            val scale = minOf(2f, maxSide / max(w, h).coerceAtLeast(1f))
            val width = (w * scale).roundToInt().coerceIn(1, maxSide)
            val height = (h * scale).roundToInt().coerceIn(1, maxSide)
            if (svg.documentViewBox == null) svg.setDocumentViewBox(0f, 0f, w, h)
            svg.setDocumentWidth("100%")
            svg.setDocumentHeight("100%")
            createBitmap(width, height, Bitmap.Config.ARGB_8888).also {
                svg.renderToCanvas(Canvas(it), RectF(0f, 0f, width.toFloat(), height.toFloat()))
            }
        } else {
            val options = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
            require(options.outWidth in 1..100_000 && options.outHeight in 1..100_000)
            options.inJustDecodeBounds = false
            options.inSampleSize = 1
            while (
                max(options.outWidth, options.outHeight) / options.inSampleSize > maxSide
            ) options.inSampleSize *= 2
            BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options)
        }
    } catch (_: Exception) {
        null
    }
