package com.dyldraw.ui

import android.graphics.Paint
import android.graphics.Path
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.nativeCanvas
import androidx.compose.ui.graphics.toArgb
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.dp
import androidx.core.graphics.PathParser
import androidx.core.graphics.withSave
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.R
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*

@Composable
fun Welcome(workspace: Workspace, modifier: Modifier = Modifier) {
    val editor = workspace.editor
    val art = workspace.art
    BoxWithConstraints(modifier, contentAlignment = Alignment.Center) {
        val h = maxHeight.value / LocalDensity.current.fontScale.coerceAtLeast(1f)
        val wide = maxWidth >= 680.dp
        val phone = maxWidth < 500.dp
        val first = workspace.entries.size <= 1
        val tall = h >= if (wide) 560 else 640
        val showTemplates = h > if (wide) 420 else 480
        if (h < 264) return@BoxWithConstraints
        Column(
            Modifier.widthIn(max = if (wide) 696.dp else 416.dp)
                .fillMaxWidth()
                .padding(horizontal = 22.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(if (tall) 14.dp else 8.dp),
        ) {
            if (tall) {
                if (first)
                    TwoDevices(
                        art,
                        Modifier.widthIn(max = if (h > 740) 416.dp else 336.dp).fillMaxWidth(),
                    )
                else
                    Image(
                        painterResource(R.drawable.mascot),
                        null,
                        Modifier.height(if (phone) 92.dp else 116.dp),
                    )
            }
            Text(
                "What are we drawing?",
                textAlign = TextAlign.Center,
                style = if (phone) type.headlineMedium else type.headlineLarge,
                color = colors.onBackground,
            )
            if (h >= 390) {
                Text(
                    "Draw with a finger or a pen. Pinch to zoom.",
                    style = type.bodyLarge,
                    color = colors.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                )
            }
            if (showTemplates) {
                Spacer(Modifier.height(if (tall) 4.dp else 0.dp))
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    for (row in art.catalog.starters.chunked(if (wide) 4 else 2)) {
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            for (template in row) {
                                TemplateButton(
                                    art,
                                    template,
                                    Modifier.weight(1f),
                                    compact = !tall,
                                ) {
                                    workspace.useTemplate(template)
                                }
                            }
                        }
                    }
                }
            }
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                TextButton(onClick = { editor.panel = Panel.Templates }, shape = control) {
                    Glyph(I.lucide_ic_layout_template, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(7.dp))
                    Text("All templates", style = type.labelLarge)
                }
                val signIn =
                    workspace.accounts.services != null && workspace.accounts.profile == null
                TextButton(
                    onClick = { editor.panel = if (signIn) Panel.Account else Panel.Boards },
                    shape = control,
                ) {
                    Glyph(
                        if (signIn) I.lucide_ic_circle_user_round else I.lucide_ic_layout_grid,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.width(7.dp))
                    Text(if (signIn) "Sign in" else "All boards", style = type.labelLarge)
                }
            }
        }
    }
}

@Composable
fun TemplateButton(
    art: Artwork,
    template: Template,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
    click: () -> Unit,
) {
    val items = remember(art, template) { template.build(art.measure, preview = true) }
    Column(
        modifier
            .background(colors.surface, card)
            .border(1.dp, colors.outlineVariant, card)
            .press(shape = card, click = click)
            .padding(10.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        MiniDrawing(art, items, Modifier.fillMaxWidth().height(if (compact) 44.dp else 72.dp))
        Text(
            template.name,
            style = type.labelMedium,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
fun MiniDrawing(
    art: Artwork,
    items: List<Item>,
    modifier: Modifier = Modifier,
    navigate: Editor? = null,
) {
    val scene = remember(items) { Scene(items) }
    val frame = remember(items) { items.bounds()?.expand(6f) } ?: return
    fun overview(size: Pt): Camera =
        Camera(
            frame.center,
            minOf(size.x / frame.width, size.y / frame.height, 10f).coerceAtLeast(.000001f),
        )
    val map =
        if (navigate == null) Modifier
        else
            Modifier.semantics {
                    contentDescription = "Board map"
                    onClick("Show everything") {
                        navigate.fit()
                        true
                    }
                }
                .pointerInput(navigate, frame) {
                    awaitEachGesture {
                        val down = awaitFirstDown()
                        val sizePx = Pt(size.width.toFloat(), size.height.toFloat())
                        val fit = overview(sizePx)
                        var point = down
                        do {
                            val world = fit.world(Pt(point.position.x, point.position.y), sizePx)
                            navigate.camera = navigate.camera.copy(center = world)
                            point.consume()
                            val next =
                                awaitPointerEvent().changes.firstOrNull { it.id == down.id }
                                    ?: break
                            point = next
                        } while (point.pressed)
                    }
                }
    val renderer = remember(art) { Renderer(art) }
    val dark = LocalDark.current
    val outline = colors.primary.toArgb()
    Canvas(modifier.then(map).clipToBounds()) {
        val view = Pt(size.width, size.height)
        val fit = overview(view)
        drawContext.canvas.nativeCanvas.withSave {
            translate(size.width / 2, size.height / 2)
            scale(fit.zoom, fit.zoom)
            translate(-fit.center.x, -fit.center.y)
            renderer.draw(this, scene, frame, dark)
            if (navigate != null) {
                drawRect(
                    navigate.view.toRect(),
                    Paint().apply {
                        style = Paint.Style.STROKE
                        color = outline
                        strokeWidth = 1.5.dp.toPx() / fit.zoom
                    },
                )
            }
        }
    }
}

private data class Part(val path: Path, val width: Float, val fill: String, val stroke: String)

@Composable
private fun TwoDevices(art: Artwork, modifier: Modifier) {
    val pieces =
        remember(art) {
            art.catalog.devices.entrySet().associate { (name, list) ->
                name to
                    list.asJsonArray.map { shape ->
                        val part = shape.asJsonObject
                        Part(
                            PathParser.createPathFromPathData(part.string("d", "")),
                            part.float("strokeWidth"),
                            part.string("fill", "none"),
                            part.string("stroke", "none"),
                        )
                    }
            }
        }
    val dark = LocalDark.current
    val palette =
        mapOf(
            "var(--ink)" to colors.onSurface.toArgb(),
            "var(--screen)" to colors.background.toArgb(),
            "var(--shell)" to colors.surfaceContainerHigh.toArgb(),
            "var(--color-accent)" to colors.primaryContainer.toArgb(),
            "var(--blue)" to color(if (dark) "#1b5277" else "#a5d8ff"),
            "var(--violet)" to color(if (dark) "#4c3a86" else "#d0bfff"),
        )
    var played by rememberSaveable { mutableStateOf(false) }
    val reveal = remember { Animatable(if (played) 1f else 0f) }
    LaunchedEffect(Unit) {
        played = true
        reveal.animateTo(1f, tween(1050, delayMillis = 400, easing = LinearEasing))
    }
    Canvas(
        modifier.aspectRatio(392f / 168f).semantics {
            contentDescription =
                "Someone draws glasses on a monster on their phone. The same glasses appear on their laptop."
        }
    ) {
        val progress = reveal.value
        val phone = FastOutSlowInEasing.transform((progress * 1050f / 900f).coerceIn(0f, 1f))
        val laptop =
            FastOutSlowInEasing.transform(((progress * 1050f - 150) / 900f).coerceIn(0f, 1f))
        val paint =
            Paint(Paint.ANTI_ALIAS_FLAG).apply {
                strokeCap = Paint.Cap.ROUND
                strokeJoin = Paint.Join.ROUND
            }
        val c = drawContext.canvas.nativeCanvas
        fun draw(name: String) {
            pieces.getValue(name).forEach { part ->
                if (part.fill != "none") {
                    paint.color = palette[part.fill] ?: color(part.fill)
                    paint.style = Paint.Style.FILL
                    c.drawPath(part.path, paint)
                }
                if (part.stroke != "none") {
                    paint.style = Paint.Style.STROKE
                    paint.color = palette[part.stroke] ?: color(part.stroke)
                    paint.strokeWidth = part.width
                    c.drawPath(part.path, paint)
                }
            }
        }
        fun monster(x: Float, y: Float, scale: Float, fraction: Float) = c.withSave {
            translate(x, y)
            scale(scale, scale)
            draw("monster")
            clipRect(0f, 0f, 140f * fraction, 150f)
            draw("glasses")
        }
        c.withSave {
            val ratio = size.width / 392f
            scale(ratio, ratio)
            draw("laptop")
            monster(12f, 17f, .82f, laptop)
            withSave {
                translate(33f + 87f * laptop, 66f)
                val arrow = PathParser.createPathFromPathData("M0 0 V14 L4 9 L11 8 Z")
                paint.style = Paint.Style.STROKE
                paint.color = android.graphics.Color.WHITE
                paint.strokeWidth = 4f
                drawPath(arrow, paint)
                paint.style = Paint.Style.FILL
                paint.color = color("#ffb3b3")
                drawPath(arrow, paint)
                paint.typeface = art.face(600)
                paint.textSize = (11.dp.toPx() / ratio).coerceIn(12.5f, 16.5f)
                val w = paint.measureText("Safari on iPhone")
                drawRoundRect(8f, 15f, 22f + w, 23f + paint.textSize, 6f, 6f, paint)
                paint.color = color("#1b1b1f")
                drawText("Safari on iPhone", 15f, 18f + paint.textSize, paint)
            }
            draw("phone")
            monster(275f, 39f, .6f, phone)
            translate(289f + 64f * phone, 74f)
            rotate(-32f)
            draw("finger")
        }
    }
}
