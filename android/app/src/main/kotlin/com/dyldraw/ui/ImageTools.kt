package com.dyldraw.ui

import android.graphics.Bitmap
import android.graphics.Paint
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import androidx.core.graphics.withSave
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.editor.Editor
import com.dyldraw.editor.toRect
import com.dyldraw.model.*
import com.dyldraw.model.Box as Bounds
import com.dyldraw.storage.naturalSize
import kotlin.math.abs
import kotlin.math.min
import kotlin.math.roundToInt
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

@Composable
internal fun ImageTools(e: Editor) {
    Section("Image")
    Option(I.lucide_ic_crop, "Crop image", click = e::cropImage)
    Option(I.lucide_ic_flip_horizontal, "Flip horizontally", active = e.single?.flipX) {
        e.changeSelection { it.flip(horizontal = true) }
    }
    Option(I.lucide_ic_flip_vertical, "Flip vertically", active = e.single?.flipY) {
        e.changeSelection { it.flip(horizontal = false) }
    }
    if (e.single?.sourceCrop != fullImage) {
        Option(I.lucide_ic_maximize, "Remove crop") {
            e.changeSelection { it.cropped(fullImage, Pt(1f, 1f)) }
        }
    }
}

private val cropSaver =
    listSaver<Bounds, Float>(
        save = { listOf(it.left, it.top, it.right, it.bottom) },
        restore = { Bounds(it[0], it[1], it[2], it[3]) },
    )

@Composable
internal fun CropScreen(ws: Workspace, item: Item, layout: WorkspaceLayout) {
    val e = ws.editor
    val file = e.scene.files[item.fileId]
    val bitmap = ws.images[item.fileId]
    val current = e.scene.byId[item.id]
    val changed = current != item || e.readOnly
    var area by
        rememberSaveable(item.id, stateSaver = cropSaver) { mutableStateOf(item.displayCrop) }
    val natural by
        produceState<Pt?>(null, file) {
            value =
                withContext(Dispatchers.IO) {
                    try {
                        file?.naturalSize()
                    } catch (_: Exception) {
                        null
                    }
                } ?: Pt.Zero
        }
    val size = natural
    val problem =
        when {
            changed ->
                "This picture changed while you were cropping it. Reopen it to use the latest version."
            file == null || size == Pt.Zero -> "This picture couldn’t be opened."
            bitmap == null && size != null -> "Waiting for the picture to load."
            else -> null
        }
    val ready = problem == null && bitmap != null && size != null
    val controls =
        @Composable {
            Row(
                Modifier.fillMaxWidth().padding(horizontal = 8.dp, vertical = 4.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                KeyButton(I.lucide_ic_x, "Cancel crop") { e.cropping = null }
                Text(
                    "Crop image",
                    style = type.titleMedium,
                    modifier = Modifier.weight(1f).padding(horizontal = 8.dp),
                )
                Action("Apply", primary = true, enabled = ready) {
                    val original = natural ?: return@Action
                    e.edit(e.scene.items.map { if (it == item) it.cropped(area, original) else it })
                    e.cropping = null
                }
            }
        }
    val presets =
        @Composable {
            if (size != null && ready) CropPresets(size, area, layout.support != null) { area = it }
        }
    val split = layout.support
    Column(Modifier.region(layout.canvas)) {
        if (split == null) controls()
        Box(
            Modifier.fillMaxWidth().weight(1f).background(colors.surfaceVariant),
            contentAlignment = Alignment.Center,
        ) {
            if (problem != null) Hint(problem, Modifier.padding(24.dp))
            else if (bitmap != null && size != null)
                CropPreview(bitmap, item, size, area) { area = it }
            else CircularProgressIndicator()
        }
        if (split == null) presets()
    }
    if (split != null)
        Surface(Modifier.region(split), color = colors.surface) {
            Column(Modifier.verticalScroll(rememberScrollState())) {
                controls()
                HorizontalDivider()
                Hint(
                    "Drag a corner or an edge to crop. Drag inside to move the crop.",
                    Modifier.padding(16.dp),
                )
                presets()
                if (ready) {
                    HorizontalDivider()
                    Column(Modifier.padding(horizontal = 16.dp)) {
                        Section("Adjust edges")
                        for ((label, grip) in grips) {
                            val amount =
                                when {
                                    grip.x < 0 -> area.left
                                    grip.x > 0 -> 1 - area.right
                                    grip.y < 0 -> area.top
                                    else -> 1 - area.bottom
                                }
                            val slider = rememberSliderState(amount, 0, 0f..1f)
                            SideEffect { slider.value = amount }
                            Text("$label · ${(amount*100).roundToInt()}%", style = type.labelMedium)
                            Slider(
                                state = slider,
                                onValueChange = {
                                    area = area.dragCrop(grip, grip * (amount - it), Pt(.01f, .01f))
                                },
                                onValueChangeFinished = {},
                                modifier =
                                    Modifier.semantics { contentDescription = "Crop from $label" },
                            )
                        }
                    }
                }
            }
        }
}

private val grips =
    listOf(
        "Left" to Pt(-1f, 0f),
        "Top" to Pt(0f, -1f),
        "Right" to Pt(1f, 0f),
        "Bottom" to Pt(0f, 1f),
    )

@Composable
private fun CropPresets(size: Pt, area: Bounds, split: Boolean, change: (Bounds) -> Unit) {
    val ratio = size.x / size.y
    val dimensions = "${(area.width*size.x).roundToInt()} × ${(area.height*size.y).roundToInt()}"
    Row(
        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(4.dp),
    ) {
        KeyButton(I.lucide_ic_rotate_ccw, "Reset crop") { change(fullImage) }
        for ((label, aspect) in
            listOf("1:1" to 1f, "4:3" to 4f / 3, "16:9" to 16f / 9, "9:16" to 9f / 16)) {
            val active = abs(area.width / area.height * ratio - aspect) < .001f
            Box(
                Modifier.heightIn(min = 48.dp)
                    .widthIn(min = 48.dp)
                    .background(if (active) colors.primaryContainer else colors.surface, control)
                    .press("Crop $label", active) {
                        val width = min(1f, aspect / ratio)
                        val height = min(1f, ratio / aspect)
                        val center =
                            Pt(
                                area.center.x.coerceIn(width / 2, 1 - width / 2),
                                area.center.y.coerceIn(height / 2, 1 - height / 2),
                            )
                        change(Bounds.around(center, width, height))
                    }
                    .padding(6.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    label,
                    style = type.labelLarge,
                    color = if (active) colors.onPrimaryContainer else colors.onSurface,
                )
            }
        }
        if (!split) Hint(dimensions, Modifier.padding(horizontal = 8.dp))
    }
    if (split) Hint(dimensions, Modifier.padding(start = 16.dp, bottom = 16.dp))
}

@Composable
private fun CropPreview(
    bitmap: Bitmap,
    item: Item,
    natural: Pt,
    area: Bounds,
    change: (Bounds) -> Unit,
) {
    val paint = remember { Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG) }
    val current by rememberUpdatedState(area)
    fun frame(w: Float, h: Float, pad: Float): Bounds {
        val p = min(pad, min(w, h) / 4f)
        return imageFrame(Pt(w - 2 * p, h - 2 * p), natural.x / natural.y).move(Pt(p, p))
    }
    Canvas(
        Modifier.fillMaxSize()
            .semantics {
                contentDescription = "Crop preview"
                stateDescription =
                    "${(area.width*natural.x).roundToInt()} by ${(area.height*natural.y).roundToInt()} pixels"
                customActions = grips.flatMap { (name, grip) ->
                    listOf(true, false).map { trim ->
                        CustomAccessibilityAction(
                            (if (trim) "Trim " else "Extend ") + name.lowercase()
                        ) {
                            val next =
                                area.dragCrop(
                                    grip,
                                    grip * (if (trim) -.025f else .025f),
                                    Pt(.01f, .01f),
                                )
                            change(next)
                            next != area
                        }
                    }
                }
            }
            .pointerInput(bitmap, natural) {
                var initial = current
                var grip: Pt? = null
                var delta = Pt.Zero
                val pad = 24.dp.toPx()
                fun edge(p: Float, a: Float, b: Float) =
                    when {
                        abs(p - a) <= pad && abs(p - a) < abs(p - b) -> -1f
                        abs(p - b) <= pad -> 1f
                        else -> 0f
                    }
                detectDragGestures(
                    onDragStart = { offset ->
                        val src = frame(size.width.toFloat(), size.height.toFloat(), pad)
                        initial = current
                        delta = Pt.Zero
                        val r = src.at(initial)
                        grip =
                            if (Pt(offset.x, offset.y) !in r.expand(pad)) null
                            else
                                Pt(edge(offset.x, r.left, r.right), edge(offset.y, r.top, r.bottom))
                    },
                    onDragCancel = { change(initial) },
                ) { event, d ->
                    val handle = grip ?: return@detectDragGestures
                    event.consume()
                    val src = frame(size.width.toFloat(), size.height.toFloat(), pad)
                    delta += Pt(d.x / src.width, d.y / src.height)
                    val minimum = Pt(min(.2f, pad * 2 / src.width), min(.2f, pad * 2 / src.height))
                    change(initial.dragCrop(handle, delta, minimum))
                }
            }
    ) {
        val src = frame(size.width, size.height, 24.dp.toPx())
        val r = src.at(area)
        drawContext.canvas.nativeCanvas.withSave {
            scale(
                if (item.flipX) -1f else 1f,
                if (item.flipY) -1f else 1f,
                src.center.x,
                src.center.y,
            )
            drawBitmap(bitmap, null, src.toRect(), paint)
        }
        for (shade in
            listOf(
                Bounds(src.left, src.top, src.right, r.top),
                Bounds(src.left, r.bottom, src.right, src.bottom),
                Bounds(src.left, r.top, r.left, r.bottom),
                Bounds(r.right, r.top, src.right, r.bottom),
            )) drawRect(
            Color.Black.copy(alpha = .58f),
            Offset(shade.left, shade.top),
            androidx.compose.ui.geometry.Size(shade.width, shade.height),
        )
        val start = Offset(r.left, r.top)
        val box = androidx.compose.ui.geometry.Size(r.width, r.height)
        drawRect(Color.Black.copy(alpha = .55f), start, box, style = Stroke(3.dp.toPx()))
        drawRect(Color.White, start, box, style = Stroke(1.dp.toPx()))
        for (i in 1..2) {
            val x = r.left + r.width * i / 3
            val y = r.top + r.height * i / 3
            drawLine(
                Color.White.copy(alpha = .65f),
                Offset(x, r.top),
                Offset(x, r.bottom),
                1.dp.toPx(),
            )
            drawLine(
                Color.White.copy(alpha = .65f),
                Offset(r.left, y),
                Offset(r.right, y),
                1.dp.toPx(),
            )
        }
        for (p in r.corners) {
            drawCircle(Color.Black.copy(alpha = .7f), 8.dp.toPx(), Offset(p.x, p.y))
            drawCircle(Color.White, 6.dp.toPx(), Offset(p.x, p.y))
        }
    }
}
