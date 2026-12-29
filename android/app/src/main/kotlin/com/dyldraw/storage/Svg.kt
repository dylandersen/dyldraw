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
        for (e in board.scene.visible) {
            val s = e.style
            val r = e.rect
            val degrees = Math.toDegrees(e.angle.toDouble())
            val dash =
                when (s.dash) {
                    "dotted" -> "0.1 6"
                    "dashed" -> "9 7"
                    else -> "none"
                }
            append(
                """<g transform="rotate($degrees ${r.center.x} ${r.center.y})" opacity="${s.opacity / 100f}" stroke="${s.stroke.ink()}" stroke-width="${s.width}" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="$dash" fill="${s.fill.ink()}">"""
            )
            when {
                e.type == "text" -> {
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
                        val url =
                            "data:${img.mime};base64," +
                                Base64.getEncoder().encodeToString(img.bytes())
                        append(
                            """<image x="${r.left}" y="${r.top}" width="${r.width}" height="${r.height}" xlink:href="$url" preserveAspectRatio="none"/>"""
                        )
                    }
                }
                e.isPath -> {
                    val width = if (e.type == "freedraw") s.width * 1.6f else s.width
                    append("""<path d="${e.strokePath()}" stroke-width="$width" fill="none"/>""")
                    for (tip in e.arrowTips()) {
                        val angle = Math.toDegrees(tip.angle.toDouble())
                        val fill = if (tip.filled) s.stroke.ink() else "none"
                        append(
                            """<path d="${tip.path()}" transform="translate(${tip.origin.x} ${tip.origin.y}) rotate($angle)" stroke-dasharray="none" fill="$fill"/>"""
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
        }
        append("</svg>")
    }
}
