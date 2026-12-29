package com.dyldraw.storage

import android.graphics.*
import android.graphics.pdf.PdfDocument
import androidx.core.graphics.createBitmap
import androidx.core.graphics.withSave
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import java.io.*
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import kotlin.math.*

enum class Format(val ext: String, val mime: String, val label: String) {
    Drawing("excalidraw", SceneCodec.MIME, "Editable drawing"),
    Png("png", "image/png", "PNG image"),
    Svg("svg", "image/svg+xml", "SVG image"),
    Pdf("pdf", "application/pdf", "PDF document"),
    Slides("zip", "application/zip", "Slides as PNG images"),
    All("zip", "application/zip", "All boards"),
    Library("excalidrawlib", "application/vnd.excalidrawlib+json", "Shape library"),
}

data class Export(
    val board: Board,
    val format: Format,
    val editable: Boolean = false,
    val transparent: Boolean = false,
    val scale: Int = 2,
) {
    val filename
        get() =
            when (format) {
                Format.All -> "Dyldraw boards.zip"
                Format.Library -> "Dyldraw.excalidrawlib"
                else -> "${safeName(board.meta.name)}.${format.ext}"
            }
}

fun safeName(value: String): String =
    value.replace(Regex("""[\\/:*?"<>|\p{Cntrl}]"""), " ").trim().take(80).ifBlank { "Untitled" }

internal class DrawExport(val job: Export, art: Artwork) {
    private val scene = job.board.scene
    private val bg = job.board.meta.background
    private val renderer = Renderer(art)
    private val images by lazy {
        val ids = scene.visible.fileIds()
        val side = pictureSide(ids.size)
        ids.associateWith { id ->
            val file = requireNotNull(scene.files[id]) { "Wait for the images to download." }
            requireNotNull(decodePicture(file, side))
        }
    }
    private val full = scene.visible.bounds()?.expand(24f) ?: Box(0f, 0f, 1024f, 768f)

    val pages = scene.slides.map { it.rect }.ifEmpty { listOf(full) }

    fun render(
        canvas: Canvas,
        box: Box,
        frame: Boolean,
        pageWidth: Int = canvas.width,
        pageHeight: Int = canvas.height,
    ) = canvas.withSave {
        if (!job.transparent || job.format == Format.Pdf) drawColor(color(bg))
        val scale =
            min(pageWidth / box.width.coerceAtLeast(1f), pageHeight / box.height.coerceAtLeast(1f))
        translate(pageWidth / 2f, pageHeight / 2f)
        scale(scale, scale)
        translate(-box.center.x, -box.center.y)
        clipRect(box.toRect())
        renderer.draw(
            this,
            scene,
            box,
            images = images,
            omitFrames = frame,
            background = bg,
            flattenCrops = job.format == Format.Pdf,
        )
    }

    fun png(output: OutputStream, slide: Item? = null) {
        val box = slide?.rect ?: full
        require(box.width > 0 && box.height > 0)
        val scale =
            minOf(
                job.scale.toFloat(),
                8192f / max(box.width, box.height),
                sqrt(10_000_000f / (box.width * box.height)),
            )
        val bitmap =
            createBitmap(
                (box.width * scale).roundToInt().coerceAtLeast(1),
                (box.height * scale).roundToInt().coerceAtLeast(1),
                Bitmap.Config.ARGB_8888,
            )
        try {
            render(Canvas(bitmap), box, slide != null)
            if (job.editable && slide == null) {
                val bytes = ByteArrayOutputStream()
                check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, bytes))
                output.write(
                    Embedded.embedPng(
                        bytes.toByteArray(),
                        SceneCodec.encode(job.board, includeHidden = false).toString(),
                    )
                )
            } else check(bitmap.compress(Bitmap.CompressFormat.PNG, 100, output))
        } finally {
            bitmap.recycle()
        }
    }

    fun pdf(output: OutputStream) {
        val pdf = PdfDocument()
        try {
            for ((i, box) in pages.withIndex()) {
                val landscape = box.width >= box.height
                val info =
                    PdfDocument.PageInfo.Builder(
                            if (landscape) 842 else 595,
                            if (landscape) 595 else 842,
                            i + 1,
                        )
                        .create()
                val page = pdf.startPage(info)
                try {
                    render(page.canvas, box, scene.slides.isNotEmpty())
                } finally {
                    pdf.finishPage(page)
                }
            }
            pdf.writeTo(output)
        } finally {
            pdf.close()
        }
    }
}

fun libraryDocument(library: Map<String, List<Item>>) =
    json(
        "type" to "excalidrawlib",
        "version" to 2,
        "source" to "https://dyldraw.com",
        "libraryItems" to
            library.map { (id, items) ->
                json(
                    "id" to id,
                    "status" to "unpublished",
                    "created" to now(),
                    "elements" to SceneCodec.elements(items),
                )
            },
    )

suspend fun Export.writeTo(output: OutputStream, ws: Workspace) {
    val draw = DrawExport(this, ws.art)
    when (format) {
        Format.Drawing -> output.write(SceneCodec.encode(board).toString().toByteArray())
        Format.Png -> draw.png(output)
        Format.Svg ->
            output.write(boardSvg(board, ws.art.catalog, editable, transparent).toByteArray())
        Format.Pdf -> draw.pdf(output)
        Format.Library -> output.write(libraryDocument(ws.library).toString().toByteArray())
        Format.Slides ->
            ZipOutputStream(output).use { zip ->
                for ((i, slide) in board.scene.slides.withIndex()) {
                    zip.putNextEntry(ZipEntry("${i+1} - ${safeName(slide.text)}.png"))
                    draw.png(zip, slide)
                    zip.closeEntry()
                }
            }
        Format.All ->
            ZipOutputStream(output).use { zip ->
                val names = mutableSetOf<String>()
                ws.forEachBoard { doc ->
                    val base = safeName(doc.meta.name)
                    var name = base
                    var number = 2
                    while (!names.add(name.lowercase())) name = "$base (${number++})"
                    zip.putNextEntry(ZipEntry("$name.excalidraw"))
                    zip.write(SceneCodec.encode(doc).toString().toByteArray())
                    zip.closeEntry()
                }
            }
    }
}
