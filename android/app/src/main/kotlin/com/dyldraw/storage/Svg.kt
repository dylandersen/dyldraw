package com.dyldraw.storage

import com.dyldraw.model.*
import java.util.Base64

private fun xml(value: String) =
    value
        .replace("&", "&amp;")
        .replace("<", "&lt;")
        .replace(">", "&gt;")
        .replace("\"", "&quot;")
        .replace("'", "&apos;")

private val hex = Regex("#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})")

private fun String.ink() = if (matches(hex)) this else "none"

fun boardSvg(
    board: Board,
    catalog: Catalog,
    editable: Boolean = true,
    transparent: Boolean = false,
): String {
    val area = board.scene.visible.bounds()?.expand(24f) ?: Box(0f, 0f, 1024f, 768f)
    return buildString {
        append(
            """<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="${area.left} ${area.top} ${area.width} ${area.height}" width="${area.width}" height="${area.height}">"""
        )
        append("<!-- svg-source:excalidraw -->")
        if (editable)
            append(Embedded.svgMetadata(SceneCodec.encode(board, includeHidden = false).toString()))
        if (!transparent)
            append(
                """<rect x="${area.left}" y="${area.top}" width="${area.width}" height="${area.height}" fill="${board.meta.background.ink()}"/>"""
            )
        val clips =
            board.scene.slides
                .mapIndexed { i, frame ->
                    appendClip("frame$i", frame.rect)
                    frame.id to "frame$i"
                }
                .toMap()
        for ((index, e) in board.scene.visible.withIndex()) {
            val s = e.style
            val r = e.rect
            val degrees = Math.toDegrees(e.angle.toDouble())
            val dash =
                when (s.dash) {
                    "dotted" -> "0.1 ${s.width*3}"
                    "dashed" -> "9 7"
                    else -> "none"
                }
            val clip = clips[e.frame]
            if (clip != null) append("""<g clip-path="url(#$clip)">""")
            val fill =
                when {
                    e.isFrame -> "none"
                    s.fillStyle == "solid" ||
                        s.fill.ink() == "none" ||
                        (e.isPath && !e.extra.bool("polygon")) -> s.fill.ink()
                    else -> hatch(index, e)
                }
            append(
                """<g transform="rotate($degrees ${r.center.x} ${r.center.y})" opacity="${s.opacity / 100f}" stroke="${s.stroke.ink()}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="$dash" fill="$fill">"""
            )
            when {
                e.type == "text" -> {
                    if (board.scene.byId[e.container]?.type == "arrow") {
                        val pad = r.expand(4f)
                        append(
                            """<rect x="${pad.left}" y="${pad.top}" width="${pad.width}" height="${pad.height}" stroke="none" fill="${board.meta.background.ink()}"/>"""
                        )
                    }
                    val lines =
                        (if (e.extra.string("originalText") == e.text)
                                e.extra.string("text", e.text)
                            else e.text)
                            .lines()
                    val anchor =
                        when (s.align) {
                            "center" -> "middle"
                            "right" -> "end"
                            else -> "start"
                        }
                    val x =
                        when (s.align) {
                            "center" -> r.center.x
                            "right" -> r.right
                            else -> r.left
                        }
                    val lineHeight = s.fontSize * e.extra.float("lineHeight", 1.25f)
                    for ((i, line) in lines.withIndex()) {
                        val y = r.top + s.fontSize + i * lineHeight
                        append(
                            """<text x="$x" y="$y" text-anchor="$anchor" font-size="${s.fontSize}" font-family="Cabinet Grotesk, sans-serif" fill="${s.stroke.ink()}" stroke="none" xml:space="preserve">${xml(line)}</text>"""
                        )
                    }
                }
                e.type == "image" -> {
                    val img = board.scene.files[e.fileId]
                    if (
                        img != null &&
                            img.mime in
                                setOf(
                                    "image/jpeg",
                                    "image/png",
                                    "image/webp",
                                    "image/svg+xml",
                                    "image/gif",
                                )
                    ) {
                        val flatten = !editable && e.sourceCrop != fullImage
                        val mime = if (flatten) "image/png" else img.mime
                        val bytes = if (flatten) img.croppedPng(e.sourceCrop) else img.bytes()
                        val url = "data:$mime;base64," + Base64.getEncoder().encodeToString(bytes)
                        val crop = if (flatten) fullImage else e.sourceCrop
                        val w = r.width / crop.width
                        val h = r.height / crop.height
                        val x = r.left - crop.left * w
                        val y = r.top - crop.top * h
                        val sx = if (e.flipX) -1 else 1
                        val sy = if (e.flipY) -1 else 1
                        appendClip("photo$index", r)
                        append(
                            """<g clip-path="url(#photo$index)" transform="translate(${r.center.x} ${r.center.y}) scale($sx $sy) translate(${-r.center.x} ${-r.center.y})">"""
                        )
                        append(
                            """<image x="$x" y="$y" width="$w" height="$h" xlink:href="$url" preserveAspectRatio="none"/></g>"""
                        )
                    }
                }
                e.type == "freedraw" -> {
                    if (e.points.isNotEmpty()) {
                        append("""<path stroke="none" fill="${s.stroke.ink()}" d="""")
                        e.tracePen(
                            dot = { p, radius ->
                                append(
                                    "M${p.x-radius} ${p.y} a$radius $radius 0 1 0 ${radius*2} 0 a$radius $radius 0 1 0 ${-radius*2} 0"
                                )
                            },
                            move = { append("M${it.x} ${it.y}") },
                            curve = { p, end -> append(" Q${p.x} ${p.y} ${end.x} ${end.y}") },
                        )
                        append(""" Z"/>""")
                    }
                }
                e.isPath -> {
                    val inside = if (e.extra.bool("polygon")) fill else "none"
                    append("""<path d="${e.strokePath()}" fill="$inside"/>""")
                    for (tip in e.arrowTips()) {
                        val angle = Math.toDegrees(tip.angle.toDouble())
                        val tipFill = if (tip.filled) s.stroke.ink() else "none"
                        append(
                            """<path d="${tip.path()}" transform="translate(${tip.origin.x} ${tip.origin.y}) rotate($angle)" stroke-dasharray="none" fill="$tipFill"/>"""
                        )
                    }
                }
                else -> {
                    val shape = e.outline(catalog)
                    append(
                        """<g transform="translate(${r.left} ${r.top}) scale(${shape.sx} ${shape.sy})"><path d="${shape.d}"/>"""
                    )
                    if (shape.details.isNotBlank())
                        append("""<path d="${shape.details}" fill="none"/>""")
                    append("</g>")
                }
            }
            append("</g>")
            if (clip != null) append("</g>")
        }
        append("</svg>")
    }
}

private fun StringBuilder.appendClip(id: String, box: Box) {
    append(
        """<defs><clipPath id="$id"><rect x="${box.left}" y="${box.top}" width="${box.width}" height="${box.height}"/></clipPath></defs>"""
    )
}

private fun StringBuilder.hatch(index: Int, e: Item): String {
    val step = e.hatchGap
    val cross = if (e.style.fillStyle == "cross-hatch") " M0 0 L$step $step" else ""
    append(
        """<defs><pattern id="hatch$index" patternUnits="userSpaceOnUse" width="$step" height="$step"><path d="M0 $step L$step 0$cross" fill="none" stroke="${e.style.fill.ink()}" stroke-width="${e.style.width.coerceAtLeast(1f)}" stroke-linecap="round"/></pattern></defs>"""
    )
    return "url(#hatch$index)"
}
