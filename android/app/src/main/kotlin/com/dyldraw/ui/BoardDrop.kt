package com.dyldraw.ui

import androidx.compose.foundation.draganddrop.dragAndDropTarget
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draganddrop.*
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.layout.positionInRoot
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import com.dyldraw.Workspace
import com.dyldraw.model.Pt
import com.dyldraw.storage.Documents

/** The platform drag is relative to Compose's root, which can include a tool pane and a hinge. */
@Composable
internal fun Modifier.boardDrop(ws: Workspace, docs: Documents): Modifier {
    val e = ws.editor
    val density = LocalDensity.current.density
    var origin by remember { mutableStateOf(Offset.Zero) }
    var hover by remember { mutableStateOf<Offset?>(null) }
    val color = colors.tertiary
    val target =
        remember(ws, docs, density) {
            object : DragAndDropTarget {
                fun position(event: DragAndDropEvent): Offset {
                    val platform = event.toAndroidDragEvent()
                    return Offset(platform.x, platform.y) - origin
                }

                override fun onMoved(event: DragAndDropEvent) {
                    hover = position(event)
                }

                override fun onExited(event: DragAndDropEvent) {
                    hover = null
                }

                override fun onEnded(event: DragAndDropEvent) {
                    hover = null
                }

                override fun onDrop(event: DragAndDropEvent): Boolean {
                    hover = null
                    val p = position(event)
                    val at = e.camera.world(Pt(p.x / density, p.y / density), e.size)
                    return docs.drop(event.toAndroidDragEvent(), at)
                }
            }
        }
    return onGloballyPositioned { origin = it.positionInRoot() }
        .dragAndDropTarget(
            shouldStartDragAndDrop = { event ->
                !ws.busy &&
                    ws.ready &&
                    !e.readOnly &&
                    e.presenting == null &&
                    event.mimeTypes().any {
                        it.startsWith("image/") ||
                            it.startsWith("text/") ||
                            it.startsWith("application/")
                    }
            },
            target = target,
        )
        .drawWithContent {
            drawContent()
            val point = hover ?: return@drawWithContent
            drawRect(color, style = Stroke(4.dp.toPx()))
            drawCircle(color.copy(alpha = .15f), 22.dp.toPx(), point)
            drawCircle(color, 15.dp.toPx(), point, style = Stroke(2.dp.toPx()))
            drawCircle(color, 3.dp.toPx(), point)
        }
}
