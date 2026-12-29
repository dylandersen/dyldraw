package com.dyldraw.ui

import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import androidx.core.graphics.withSave
import com.dyldraw.cloud.Peer
import com.dyldraw.editor.*
import com.dyldraw.model.*

private val cursorColors =
    intArrayOf(
        0xffa5d8ff.toInt(),
        0xff96f2d7.toInt(),
        0xffd0bfff.toInt(),
        0xffffb3b3.toInt(),
        0xffffd8a8.toInt(),
        0xffb2f2bb.toInt(),
    )

fun Canvas.collaborator(peer: Peer, scene: Scene, camera: Camera, viewport: Pt, art: Artwork) {
    if (peer.idle) return
    val shade = cursorColors[Math.floorMod(peer.id.hashCode(), cursorColors.size)]
    val border =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            style = Paint.Style.STROKE
            strokeWidth = 2f
            color = shade
        }
    for (id in peer.selected) {
        val target = scene.byId[id]?.takeIf { it.visible } ?: continue
        val box =
            Box.between(
                camera.screen(target.bounds.start, viewport),
                camera.screen(target.bounds.end, viewport),
            )
        drawRoundRect(box.expand(4f).toRect(), 4f, 4f, border)
    }
    val at = camera.screen(peer.point ?: return, viewport)
    if (at.x !in 0f..viewport.x || at.y !in 0f..viewport.y) return
    val pen = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = shade }
    withSave {
        translate(at.x, at.y)
        if (peer.laser) {
            pen.color = 0xfff03e3e.toInt()
            pen.alpha = 70
            drawCircle(0f, 0f, 13f, pen)
            pen.alpha = 255
            drawCircle(0f, 0f, 5f, pen)
            return@withSave
        }
        if (peer.pressed) {
            pen.alpha = 120
            drawCircle(0f, 0f, 15f, pen)
            pen.alpha = 255
        }
        val arrow =
            Path().apply {
                moveTo(0f, 0f)
                lineTo(0f, 17f)
                lineTo(5f, 12f)
                lineTo(14f, 11f)
                close()
            }
        border.color = 0xff182433.toInt()
        border.strokeJoin = Paint.Join.ROUND
        drawPath(arrow, border)
        drawPath(arrow, pen)
        val name = peer.name.take(24).ifBlank { "Guest" }
        pen.typeface = art.face(600)
        pen.textSize = 13f
        val width = pen.measureText(name) + 16f
        val x = if (at.x + width + 8f < viewport.x) 8f else -width
        val y = if (at.y + 42f < viewport.y) 16f else -28f
        drawRoundRect(x, y, x + width, y + 24f, 6f, 6f, pen)
        pen.color = 0xff182433.toInt()
        drawText(name, x + 8f, y + 12f - (pen.ascent() + pen.descent()) / 2, pen)
    }
}
