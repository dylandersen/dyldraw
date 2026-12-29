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
import androidx.compose.ui.layout.Placeable
import androidx.compose.ui.layout.SubcomposeLayout
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.*
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.core.graphics.PathParser
import androidx.core.graphics.withSave
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.R
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*

private enum class WelcomePart {
    Actions,
    Question,
    Hint,
    Starters,
    CompactStarters,
    Art,
}

@Composable
internal fun Welcome(
    workspace: Workspace,
    canvasWidth: Float,
    canvasHeight: Float,
    separated: Boolean,
) {
    val area = drawingArea(canvasWidth, canvasHeight, separated, boardTitleHeight(), blank = true)
    val modifier =
        Modifier.fillMaxSize()
            .padding(
                start = area.left.dp,
                end = (canvasWidth - area.right).dp,
                top = area.top.dp,
                bottom = (canvasHeight - area.bottom).dp,
            )
    val art = workspace.art
    val first = workspace.entries.size <= 1
    val measurer = rememberTextMeasurer()
    val styles =
        listOf(
            type.displayLargeEmphasized,
            type.displayMediumEmphasized,
            type.displaySmallEmphasized,
            type.headlineLargeEmphasized,
            type.headlineMediumEmphasized,
            type.headlineSmallEmphasized,
            type.titleLargeEmphasized,
            type.titleMediumEmphasized,
        )
    val body = type.bodyLarge
    val ink = colors.onBackground
    val accent = colors.secondary
    val muted = colors.onSurfaceVariant
    // This surface also accepts strokes. Fit the optional illustration, hint and
    // starters around the actual text and controls without adding a scroll gesture.
    SubcomposeLayout(modifier) { constraints ->
        val w = constraints.maxWidth
        val h = constraints.maxHeight
        val wide = w >= 680.dp.roundToPx() && fontScale <= 1.5f
        val width = minOf(w, (if (wide) 848.dp else 448.dp).roundToPx())
        val gap = (if (h >= 550.dp.roundToPx()) 16.dp else 12.dp).roundToPx()
        val titleWidth = if (wide) width * 52 / 100 else width
        val space = 32.dp.roundToPx()
        val headline =
            styles.firstOrNull {
                measurer.measure("What are we", style = it, softWrap = false).size.width <=
                    titleWidth
            } ?: styles.last()
        fun part(slot: WelcomePart, limit: Int = width, content: @Composable () -> Unit) =
            subcompose(slot, content).single().measure(Constraints(maxWidth = limit))

        val actions =
            part(WelcomePart.Actions) { WelcomeActions(workspace) }.takeIf { it.height <= h }
        var free = h - (actions?.let { it.height + gap } ?: 0)
        val alignment = if (wide) TextAlign.Start else TextAlign.Center
        val title =
            part(WelcomePart.Question, titleWidth) {
                    Text(
                        buildAnnotatedString {
                            append("What are we\n")
                            withStyle(SpanStyle(color = accent)) { append("drawing?") }
                        },
                        modifier = Modifier.semantics { heading() },
                        style = headline,
                        textAlign = alignment,
                        color = ink,
                    )
                }
                .takeIf { it.height <= free }
        free -= title?.height ?: 0
        val captionGap = 8.dp.roundToPx()
        val hint =
            if (title == null) null
            else
                part(WelcomePart.Hint, titleWidth) {
                        Text(
                            "Draw with a finger or a pen. Pinch to zoom.",
                            style = body,
                            color = muted,
                            textAlign = alignment,
                        )
                    }
                    .takeIf { it.height + captionGap <= free }
        free -= hint?.let { it.height + captionGap } ?: 0
        val columns = if (wide) 4 else 2
        fun grid(compact: Boolean): Placeable? {
            val slot = if (compact) WelcomePart.CompactStarters else WelcomePart.Starters
            return part(slot) { StarterGrid(workspace, columns, compact) }
                .takeIf { it.height + gap <= free }
        }
        val starters =
            if (
                title != null &&
                    width >= 288.dp.roundToPx() &&
                    fontScale <= 1.3f &&
                    free > 84.dp.roundToPx() * (4 / columns)
            )
                grid(false) ?: grid(true)
            else null
        free -= starters?.let { it.height + gap } ?: 0
        val wordsHeight = (title?.height ?: 0) + (hint?.let { it.height + captionGap } ?: 0)
        val artRoom = if (wide) wordsHeight + free else free - gap
        val artWidth = if (wide) width - titleWidth - space else width
        val picture =
            if (title != null && artRoom >= 84.dp.roundToPx() && (wide || starters != null)) {
                val height = minOf(artRoom.toDp(), if (first) 168.dp else 132.dp)
                part(WelcomePart.Art, artWidth) { WelcomeArt(art, first, height) }
            } else null
        val sideBySide = wide && picture != null
        val textWidth = maxOf(title?.width ?: 0, hint?.width ?: 0)
        val heroHeight =
            if (sideBySide) maxOf(wordsHeight, picture.height)
            else wordsHeight + (picture?.let { it.height + gap } ?: 0)
        // Each gap belongs to the pair it separates. Only rendered views consume space.
        val total =
            heroHeight +
                (starters?.let { it.height + gap } ?: 0) +
                (actions?.let { it.height + if (title != null) gap else 0 } ?: 0)
        layout(w, h) {
            val top = (h - total) / 2
            val start = if (sideBySide) (w - textWidth - space - picture.width) / 2 else 0
            if (picture != null) {
                if (sideBySide)
                    picture.placeRelative(start, top + (heroHeight - picture.height) / 2)
                else picture.placeRelative((w - picture.width) / 2, top)
            }
            var y = top + (heroHeight - wordsHeight) / if (sideBySide) 2 else 1
            for (line in listOfNotNull(title, hint)) {
                val x = if (sideBySide) start + picture.width + space else (w - line.width) / 2
                line.placeRelative(x, y)
                y += line.height + captionGap
            }
            if (starters != null)
                starters.placeRelative((w - starters.width) / 2, top + heroHeight + gap)
            if (actions != null)
                actions.placeRelative((w - actions.width) / 2, top + total - actions.height)
        }
    }
}

@Composable
private fun StarterGrid(workspace: Workspace, columns: Int, compact: Boolean) {
    val art = workspace.art
    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
        for (row in art.catalog.starters.chunked(columns)) {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                for (template in row) {
                    TemplateButton(art, template, Modifier.weight(1f), compact) {
                        workspace.useTemplate(template)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3ExpressiveApi::class)
@Composable
private fun WelcomeArt(art: Artwork, first: Boolean, height: Dp) {
    if (first) {
        TwoDevices(art, Modifier.widthIn(max = height * (392f / 168f)).fillMaxWidth())
    } else {
        Box(contentAlignment = Alignment.Center) {
            Box(
                Modifier.size(height)
                    .background(colors.secondaryContainer, MaterialShapes.Cookie12Sided.toShape())
            )
            Image(painterResource(R.drawable.mascot), null, Modifier.height(height * .92f))
        }
    }
}

@Composable
private fun WelcomeActions(workspace: Workspace) {
    val signIn = workspace.accounts.services != null && workspace.accounts.profile == null
    val editor = workspace.editor
    FlowRow(
        horizontalArrangement = Arrangement.spacedBy(8.dp, Alignment.CenterHorizontally),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Action("All templates", icon = I.lucide_ic_layout_template, primary = !signIn) {
            editor.panel = Panel.Templates
        }
        Action(
            if (signIn) "Sign in" else "All boards",
            icon = if (signIn) I.lucide_ic_circle_user_round else I.lucide_ic_layout_grid,
            primary = signIn,
        ) {
            editor.panel = if (signIn) Panel.Account else Panel.Boards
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
    val color = colors.templateSurface(template.id)
    Button(
        onClick = click,
        modifier = modifier.heightIn(min = if (compact) 84.dp else 112.dp),
        shapes = ButtonDefaults.shapes(shape = island, pressedShape = control),
        colors =
            ButtonDefaults.buttonColors(containerColor = color, contentColor = colors.onSurface),
        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 8.dp),
    ) {
        Column(
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(if (compact) 4.dp else 8.dp),
        ) {
            MiniDrawing(art, items, Modifier.fillMaxWidth().height(if (compact) 40.dp else 64.dp))
            Text(
                template.name,
                style = if (compact) type.labelLargeEmphasized else type.titleMediumEmphasized,
                textAlign = TextAlign.Center,
                maxLines = 2,
                overflow = TextOverflow.Ellipsis,
            )
        }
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
