package com.dyldraw.ui

import android.graphics.Paint
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.focusable
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.*
import androidx.core.graphics.withSave
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import kotlin.math.*

@OptIn(ExperimentalComposeUiApi::class)
@Composable
fun BoardCanvas(workspace: Workspace, separated: Boolean, modifier: Modifier = Modifier) {
    val headerHeight = boardTitleHeight()
    val e = workspace.editor
    val dark = LocalDark.current
    val density = LocalDensity.current.density
    val touch = remember(e, density) { Touch(e, density) }
    val renderer = remember(e) { Renderer(e.art) }
    val accent = colors.tertiary.toArgb()
    val surface = colors.surface.toArgb()
    val text = colors.onSurface.toArgb()
    val boardName = e.board.meta.name
    val focus = remember { FocusRequester() }
    LaunchedEffect(e.board.meta.id, e.panel, e.prompt, e.thread, e.confirm) {
        if (e.panel == null && e.prompt == null && e.thread == null && e.confirm == null)
            focus.requestFocus()
    }
    Canvas(
        modifier
            .focusRequester(focus)
            .onSizeChanged {
                val viewport = Pt(it.width / density, it.height / density)
                e.resized(viewport, drawingArea(viewport.x, viewport.y, separated, headerHeight))
            }
            .semantics {
                contentDescription = "Drawing canvas, $boardName"
                stateDescription = "${e.tool.title}, ${e.scene.visible.size} elements"
                customActions =
                    listOf(
                        CustomAccessibilityAction("Zoom in") {
                            e.zoom(1.25f)
                            true
                        },
                        CustomAccessibilityAction("Zoom out") {
                            e.zoom(.8f)
                            true
                        },
                        CustomAccessibilityAction("Show everything") {
                            e.fit()
                            true
                        },
                        CustomAccessibilityAction("Select everything") {
                            e.select(e.scene.visible.ids())
                            true
                        },
                    )
            }
            .onFocusChanged { if (!it.isFocused) e.panHeld = false }
            .onKeyEvent { event ->
                if (event.key == Key.Spacebar && e.presenting == null && e.panel == null) {
                    e.panHeld = event.type == KeyEventType.KeyDown
                    true
                } else false
            }
            .focusable()
            .pointerInteropFilter(onTouchEvent = touch::handle)
            .pointerInput(e, density) {
                awaitPointerEventScope {
                    while (true) {
                        val event = awaitPointerEvent()
                        val point = event.changes.firstOrNull() ?: continue
                        if (event.type == PointerEventType.Scroll) {
                            val delta = point.scrollDelta
                            val screen = Pt(point.position.x / density, point.position.y / density)
                            if (
                                event.keyboardModifiers.isCtrlPressed ||
                                    event.keyboardModifiers.isMetaPressed
                            ) {
                                e.zoom(exp(-delta.y * .14f), screen)
                            } else
                                e.camera =
                                    e.camera.copy(
                                        center =
                                            e.camera.center +
                                                Pt(delta.x, delta.y) * (40f / e.camera.zoom)
                                    )
                            point.consume()
                        }
                    }
                }
            }
    ) {
        val c = drawContext.canvas.nativeCanvas
        val camera = e.camera
        val viewport = Pt(size.width / density, size.height / density)
        val area = camera.view(viewport)
        val scene = e.gesture.preview ?: e.scene
        val slide = scene.byId[e.presenting]
        c.withSave {
            scale(density, density)
            withSave {
                scale(camera.zoom, camera.zoom)
                translate(-area.left, -area.top)
                renderer.paper(this, e.board.meta, dark, area, camera.zoom)
                if (slide != null) clipRect(slide.rect.toRect())
                renderer.draw(
                    this,
                    scene,
                    area,
                    dark,
                    workspace.images,
                    slide != null,
                    e.board.meta.background,
                )
            }
            fun at(p: Pt) = camera.screen(p, viewport)
            if (slide == null) {
                val b =
                    scene.visible.filter { it.id in e.selection && it.container == null }.bounds()
                val outline = b?.let { Box.between(at(it.start), at(it.end)) }
                if (outline != null && e.tool == Tool.Select && !e.readOnly) {
                    val selected = scene.byId[e.single?.id]
                    if (selected?.isConnector == true && !selected.locked) {
                        val line =
                            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                                color = accent
                                strokeWidth = 1.8f
                                style = Paint.Style.STROKE
                            }
                        val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = surface }
                        for (handle in selected.pointHandles(camera.zoom)) {
                            val p = at(handle.point)
                            val radius = if (handle.insert) 8f else 6f
                            drawCircle(p.x, p.y, radius, fill)
                            drawCircle(p.x, p.y, radius, line)
                            if (handle.insert) {
                                drawLine(p.x - 4f, p.y, p.x + 4f, p.y, line)
                                drawLine(p.x, p.y - 4f, p.x, p.y + 4f, line)
                            }
                        }
                    } else selection(outline, accent, surface, handles = e.single?.cell == null)
                }
                e.gesture.marquee?.let {
                    val r = Box.between(at(it.start), at(it.end)).toRect()
                    drawRect(
                        r,
                        Paint().apply {
                            color = accent
                            alpha = 35
                        },
                    )
                    drawRect(
                        r,
                        Paint().apply {
                            style = Paint.Style.STROKE
                            color = accent
                            strokeWidth = 1.5f
                        },
                    )
                }
                if (e.showComments)
                    for (root in scene.threads()) {
                        val point = at(scene.pin(root))
                        val author = root.comment?.obj("author")
                        val owner = author?.string("id") == e.defaultAuthor.id
                        val initial =
                            if (owner) "Y"
                            else
                                author?.string("name")?.take(1)?.uppercase().orEmpty().ifEmpty {
                                    "?"
                                }
                        marker(point, initial, accent, surface, renderer)
                    }
                val ballot = scene.latestBallot()?.ballot
                if (ballot != null) {
                    val votes = scene.votes(if (ballot.bool("isOpen")) e.defaultAuthor.id else null)
                    val counts = votes.groupingBy { it.vote?.string("on") }.eachCount()
                    for ((id, count) in counts) scene.byId[id]?.let {
                        marker(at(it.bounds.at(1f, 0f)), count.toString(), text, surface, renderer)
                    }
                }
            }
            workspace.sharing.peers.forEach {
                collaborator(it, scene, camera, viewport, workspace.art)
            }
            if (e.gesture.laser.isNotEmpty()) {
                val trail = e.gesture.laser
                val paint =
                    Paint(Paint.ANTI_ALIAS_FLAG).apply {
                        color = 0xffe03131.toInt()
                        strokeCap = Paint.Cap.ROUND
                    }
                for (i in 1..trail.lastIndex) {
                    val a = at(trail[i - 1])
                    val b = at(trail[i])
                    paint.alpha = 255 * i / trail.size
                    paint.strokeWidth = i * 5f / trail.size
                    drawLine(a.x, a.y, b.x, b.y, paint)
                }
                val point = at(trail.last())
                drawCircle(point.x, point.y, 5f, paint)
            }
        }
    }
}

private fun android.graphics.Canvas.selection(b: Box, ink: Int, surface: Int, handles: Boolean) {
    val pen =
        Paint(Paint.ANTI_ALIAS_FLAG).apply {
            color = ink
            style = Paint.Style.STROKE
            strokeWidth = 1.5f
        }
    drawRoundRect(b.toRect(), 3f, 3f, pen)
    if (!handles) return
    drawLine(b.center.x, b.top, b.center.x, b.top - 32, pen)
    val fill = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = surface }
    for (p in b.corners + Pt(b.center.x, b.top - 32)) {
        drawCircle(p.x, p.y, 5.5f, fill)
        drawCircle(p.x, p.y, 5.5f, pen)
    }
}

private fun android.graphics.Canvas.marker(
    p: Pt,
    value: String,
    bg: Int,
    ink: Int,
    renderer: Renderer,
) {
    val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply { color = ink }
    drawCircle(p.x, p.y, 16f, paint)
    paint.color = bg
    drawCircle(p.x, p.y, 14f, paint)
    paint.color = ink
    paint.textAlign = Paint.Align.CENTER
    paint.typeface = renderer.art.face(700)
    paint.textSize = 15f
    drawText(value, p.x, p.y - (paint.ascent() + paint.descent()) / 2f, paint)
}
