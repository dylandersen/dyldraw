package com.dyldraw.ui

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.model.Box as Bounds
import kotlin.math.*

@Composable
fun BoxScope.Controls(
    ws: Workspace,
    width: Float,
    height: Float,
    separated: Boolean,
    openImage: () -> Unit,
) {
    val e = ws.editor
    val edge = if (width < 600 || height < 480) 12.dp else 16.dp
    val overlay = Modifier.padding(edge)
    if (e.presenting != null) {
        Island(overlay.align(Alignment.BottomCenter)) {
            KeyButton(I.lucide_ic_chevron_left, "Previous slide") { e.stepSlide(-1) }
            Text(
                "${e.scene.slides.indexOfFirst { it.id == e.presenting } + 1} / ${e.scene.slides.size}",
                Modifier.padding(horizontal = 12.dp),
                style = type.titleSmall,
            )
            KeyButton(I.lucide_ic_chevron_right, "Next slide") { e.stepSlide(1) }
            KeyButton(I.lucide_ic_x, "End presentation") { e.exitSlides() }
        }
        return
    }
    if (e.zen) {
        Island(overlay.align(Alignment.BottomEnd)) {
            KeyButton(I.lucide_ic_minimize, "Show tools") { e.zen = false }
        }
        return
    }
    val expanded = width >= 1160 && height >= 480 && !separated
    val medium = width >= 600 && height >= 480
    val compact = !medium
    val top = e.selection.isEmpty() || width >= 520 || separated
    val edit = !e.readOnly && !separated
    val isEmpty = e.scene.visible.isEmpty()
    val topControlsWidth = if (expanded) min(730f, width - 480f) else 0f
    val selected = e.single
    if (
        !e.readOnly &&
            e.tool == Tool.Select &&
            selected != null &&
            selected.canBind &&
            selected.cell == null &&
            !selected.locked &&
            !e.gesture.down &&
            selected.rect.width * e.camera.zoom > 64f &&
            selected.rect.height * e.camera.zoom > 44f
    ) {
        ConnectButtons(e, selected, width, height)
    }
    if (top) {
        Row(
            overlay.align(Alignment.TopStart).fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Island(soft = true) {
                KeyButton(I.lucide_ic_menu, "Board menu") { e.panel = Panel.Menu }
            }
            Box(Modifier.weight(1f)) {
                val maxTitle = if (expanded) ((width - topControlsWidth) / 2 - 80).dp else 320.dp
                Island(Modifier.widthIn(max = maxTitle)) {
                    KeyButton(I.lucide_ic_layout_grid, "All boards") { e.panel = Panel.Boards }
                    Box(
                        Modifier.weight(1f, false)
                            .heightIn(min = 48.dp)
                            .press("Rename board") { ws.rename() }
                            .padding(end = 12.dp),
                        contentAlignment = Alignment.CenterStart,
                    ) {
                        Text(
                            e.board.meta.name,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            style = type.titleMedium,
                        )
                    }
                }
            }
            val account = ws.accounts.services != null
            if (account && width >= 330f)
                Island(soft = true) {
                    KeyButton(ws.accountIcon, ws.accountLabel) { e.panel = Panel.Account }
                }
            if (width >= 300f)
                Island {
                    val sharing = ws.sharing
                    KeyButton(
                        if (sharing.invitation != null || sharing.peers.isNotEmpty())
                            I.lucide_ic_users_round
                        else I.lucide_ic_share_2,
                        "Share",
                        active = sharing.invitation != null,
                    ) {
                        e.panel = Panel.Share
                    }
                }
            if (!account || width >= 460f || e.readOnly)
                Island(soft = true) {
                    KeyButton(
                        if (e.readOnly) I.lucide_ic_pencil else I.lucide_ic_message_square_text,
                        if (e.readOnly) "Edit board" else "Comments",
                        active = e.panel == Panel.Comments,
                    ) {
                        if (e.readOnly) e.readOnly = false
                        else e.panel = if (e.panel == Panel.Comments) null else Panel.Comments
                    }
                }
        }
    } else {
        Island(overlay.align(Alignment.TopCenter)) {
            SelectionButtons(e)
        }
    }
    if (!top && height < 360) return
    if (top && e.selection.isNotEmpty() && !separated && !e.readOnly) {
        Island(Modifier.align(Alignment.TopCenter).padding(top = edge + 61.dp)) {
            SelectionButtons(e)
        }
    }
    if (expanded && edit)
        Toolbar(e, topControlsWidth, openImage, overlay.align(Alignment.TopCenter))
    if (edit && !expanded) {
        Toolbar(e, width - edge.value * 2, openImage, overlay.align(Alignment.BottomCenter))
    }
    val controlsBottom = edge + if (edit && !expanded) 68.dp else 0.dp
    if (separated) {
        if (!isEmpty && height >= 245f) {
            Island(overlay.align(Alignment.BottomStart), soft = true) {
                if (width >= 340f) KeyButton(I.lucide_ic_minus, "Zoom out") { e.zoom(.8f) }
                KeyButton(I.lucide_ic_scan, "Show everything") { e.fit() }
                if (width >= 340f) KeyButton(I.lucide_ic_plus, "Zoom in") { e.zoom(1.25f) }
            }
        }
        return
    }
    if (e.showMap && !isEmpty && height > 460) {
        val items = e.scene.visible
        Island(
            Modifier.align(Alignment.BottomEnd).padding(end = edge, bottom = controlsBottom + 58.dp)
        ) {
            MiniDrawing(ws.art, items, Modifier.size(142.dp, 90.dp).padding(6.dp), navigate = e)
        }
    }
    if (compact && height < 385) {
        Island(Modifier.align(Alignment.CenterEnd).padding(end = edge)) {
            KeyButton(I.lucide_ic_sliders_horizontal, "Style") { e.panel = Panel.Style }
        }
        return
    }
    Row(
        Modifier.align(Alignment.BottomCenter)
            .padding(start = edge, end = edge, bottom = controlsBottom)
            .fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Island(soft = true) {
            if (width >= 525f) KeyButton(I.lucide_ic_minus, "Zoom out") { e.zoom(.8f) }
            Box(
                Modifier.widthIn(min = 66.dp)
                    .height(48.dp)
                    .press("Zoom to fit") {
                        if (
                            abs(e.camera.zoom - 1) > .001f &&
                                e.scene.visible.bounds()?.let { it in e.view } == true
                        ) {
                            e.camera = e.camera.copy(zoom = 1f)
                        } else e.fit()
                    }
                    .padding(horizontal = 11.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text("${(e.camera.zoom * 100).roundToInt()}%", style = type.labelLarge)
            }
            if (width >= 525f) KeyButton(I.lucide_ic_plus, "Zoom in") { e.zoom(1.25f) }
        }
        if (edit && width >= 550) UndoBar(e)
        Spacer(Modifier.weight(1f))
        if (edit && width >= 285f) {
            Island {
                val stroke = e.currentStyle.stroke
                Row(
                    Modifier.height(48.dp)
                        .press("Style") { e.panel = Panel.Style }
                        .padding(horizontal = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    androidx.compose.foundation.layout.Box(
                        Modifier.size(20.dp)
                            .background(Color(color(stroke, LocalDark.current)), CircleShape)
                            .border(1.dp, colors.outline.copy(alpha = .4f), CircleShape)
                    )
                    Glyph(I.lucide_ic_sliders_horizontal, modifier = Modifier.size(18.dp))
                }
            }
        }
        if (edit && width < 550) UndoBar(e)
        if (width >= 690f)
            Island(soft = true) {
                KeyButton(I.lucide_ic_search, "Find anything") { e.panel = Panel.Commands }
                KeyButton(I.lucide_ic_expand, "Hide tools") { e.zen = true }
            }
    }
}

@Composable
fun UndoBar(e: Editor, modifier: Modifier = Modifier) {
    Island(modifier, soft = true) {
        KeyButton(I.lucide_ic_undo_2, "Undo", enabled = e.canUndo) { e.undo() }
        KeyButton(I.lucide_ic_redo_2, "Redo", enabled = e.canRedo) { e.redo() }
    }
}

@Composable
fun Toolbar(e: Editor, width: Float, openImage: () -> Unit, modifier: Modifier = Modifier) {
    val count = floor((width - 9) / 48).toInt().coerceIn(3, 15)
    val tools = buildList {
        add(Tool.Select)
        if (count >= 9) add(Tool.Hand)
        if (count >= 6) add(Tool.Rectangle)
        if (count >= 11) add(Tool.Diamond)
        if (count >= 10) add(Tool.Ellipse)
        if (count >= 7) add(Tool.Arrow)
        if (count >= 12) add(Tool.Line)
        add(Tool.Pen)
        if (count >= 5) add(Tool.Text)
        if (count >= 8) add(Tool.Note)
        if (count >= 4) add(Tool.Eraser)
        if (count >= 13) add(Tool.Comment)
    }
        .toMutableList()
    if (e.tool !in tools) tools[tools.lastIndex] = e.tool
    Island(modifier.widthIn(max = width.coerceAtLeast(48f).dp)) {
        Row(
            Modifier.horizontalScroll(rememberScrollState()).padding(4.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (count >= 15) {
                KeyButton(
                    if (e.lockedTool) I.lucide_ic_lock else I.lucide_ic_lock_open,
                    "Keep using this tool",
                    active = e.lockedTool,
                ) {
                    e.lockedTool = !e.lockedTool
                }
            }
            tools.forEach { ToolButton(e, it) }
            if (count >= 14) KeyButton(I.lucide_ic_image, "Add an image", click = openImage)
            VerticalDivider(Modifier.height(24.dp))
            KeyButton(I.lucide_ic_plus, "Shapes, stamps and more", active = e.panel == Panel.Add) {
                e.panel = if (e.panel == Panel.Add) null else Panel.Add
            }
        }
    }
}

@Composable
fun ToolButton(e: Editor, tool: Tool) {
    KeyButton(tool.icon, tool.title, active = e.tool == tool) {
        if (e.tool == tool && tool == Tool.Select) e.multiSelect = !e.multiSelect
        else if (e.tool == tool) e.panel = Panel.Style else e.pick(tool)
    }
}

@Composable
fun SelectionButtons(e: Editor) {
    Row(Modifier.horizontalScroll(rememberScrollState())) {
        KeyButton(I.lucide_ic_x, "Deselect") { e.clearSelection() }
        val item = e.single
        item?.link?.let { url ->
            KeyButton(I.lucide_ic_external_link, "Open link") { e.openLink(url) }
        }
        if (
            item != null && (item.isShape || item.isFrame || item.type in listOf("text", "arrow"))
        ) {
            KeyButton(I.lucide_ic_text_cursor_input, "Edit text") {
                e.textAt(item.rect.center, item)
            }
        }
        if (item?.type == "image") {
            KeyButton(I.lucide_ic_crop, "Crop image", click = e::cropImage)
        }
        if (item?.cell != null) {
            KeyButton(I.lucide_ic_rows_3, "Add a row") {
                e.changeTable(item, row = true, add = true)
            }
            KeyButton(I.lucide_ic_columns_3, "Add a column") {
                e.changeTable(item, row = false, add = true)
            }
        } else KeyButton(I.lucide_ic_copy_plus, "Duplicate") { e.duplicate() }
        KeyButton(I.lucide_ic_square_dashed_mouse_pointer, "Select more", active = e.multiSelect) {
            e.multiSelect = !e.multiSelect
        }
        KeyButton(I.lucide_ic_sliders_horizontal, "Edit style") { e.panel = Panel.Style }
        KeyButton(
            I.lucide_ic_trash_2,
            if (item?.cell != null) "Clear cell" else "Delete",
            danger = true,
        ) {
            e.delete()
        }
        KeyButton(I.lucide_ic_ellipsis, "Arrange") { e.panel = Panel.Arrange }
    }
}

@Composable
private fun BoxScope.ConnectButtons(e: Editor, item: Item, width: Float, height: Float) {
    val b =
        Bounds.between(
            e.camera.screen(item.bounds.start, e.size),
            e.camera.screen(item.bounds.end, e.size),
        )
    val points =
        listOf(
            b.at(0f, .5f) - Pt(28f, 0f),
            b.at(1f, .5f) + Pt(28f, 0f),
            b.at(.5f, 0f) - Pt(0f, 70f),
            b.at(.5f, 1f) + Pt(0f, 28f),
        )
    for ((i, p) in points.withIndex()) {
        if (p.x < 24 || p.x > width - 24 || p.y < 80 || p.y > height - 78) continue
        val direction = listOf("left", "right", "above", "below")[i]
        Box(
            Modifier.offset((p.x - 24).dp, (p.y - 24).dp).size(48.dp).press(
                "Connect $direction",
                shape = CircleShape,
            ) {
                e.quickConnect(item, i)
            },
            contentAlignment = Alignment.Center,
        ) {
            Box(
                Modifier.size(26.dp)
                    .background(colors.surface, CircleShape)
                    .border(1.dp, colors.outlineVariant, CircleShape),
                contentAlignment = Alignment.Center,
            ) {
                Glyph(I.lucide_ic_plus, modifier = Modifier.size(16.dp), tint = colors.secondary)
            }
        }
    }
}
