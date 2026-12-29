package com.dyldraw.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.editor.Artwork
import com.dyldraw.editor.Tool

private val light =
    lightColorScheme(
        primary = Color(0xff223d59),
        onPrimary = Color.White,
        secondary = Color(0xff1f6f9d),
        tertiary = Color(0xff2784b8),
        primaryContainer = Color(0xffffcb3d),
        onPrimaryContainer = Color(0xff1f2d3d),
        background = Color.White,
        onBackground = Color(0xff182433),
        surface = Color.White,
        onSurface = Color(0xff182433),
        onSurfaceVariant = Color(0xff4c586a),
        surfaceContainer = Color(0xffedf3f8),
        surfaceContainerHigh = Color(0xffe3ebf4),
        outline = Color(0xff8290a4),
        outlineVariant = Color(0xffd5e0eb),
        error = Color(0xffc93a35),
    )
private val night =
    darkColorScheme(
        primary = Color(0xff8fb2d9),
        onPrimary = Color(0xff121b26),
        secondary = Color(0xff6cc3ec),
        tertiary = Color(0xff6cc3ec),
        primaryContainer = Color(0xffffc52e),
        onPrimaryContainer = Color(0xff1a2230),
        background = Color(0xff121212),
        onBackground = Color(0xffe6eef7),
        surface = Color(0xff121b26),
        onSurface = Color(0xffe6eef7),
        onSurfaceVariant = Color(0xffd5dde7),
        surfaceContainer = Color(0xff1b2633),
        surfaceContainerHigh = Color(0xff223143),
        outline = Color(0xff677588),
        outlineVariant = Color(0xff263545),
        error = Color(0xffffa8a5),
    )

val colors: ColorScheme
    @Composable get() = MaterialTheme.colorScheme
val type: Typography
    @Composable get() = MaterialTheme.typography
val LocalDark = staticCompositionLocalOf { false }
val control = RoundedCornerShape(8.dp)
val island = RoundedCornerShape(14.dp)
val card = RoundedCornerShape(10.dp)
val dialogShape = RoundedCornerShape(16.dp)

@Composable
fun DyldrawTheme(art: Artwork, dark: Boolean, content: @Composable () -> Unit) {
    val text =
        remember(art) {
            fun style(weight: Int, size: Int, height: Int, tracking: Float = 0f) =
                TextStyle(
                    fontFamily = FontFamily(art.face(weight)),
                    fontSize = size.sp,
                    lineHeight = height.sp,
                    letterSpacing = tracking.em,
                )
            Typography(
                headlineLarge = style(700, 40, 44, -.015f),
                headlineMedium = style(700, 32, 36, -.015f),
                headlineSmall = style(700, 28, 33, -.01f),
                titleLarge = style(700, 22, 27, -.005f),
                titleMedium = style(700, 17, 22),
                titleSmall = style(600, 16, 21),
                labelLarge = style(600, 15, 20),
                labelMedium = style(600, 14, 18),
                labelSmall = style(600, 12, 17),
                bodyLarge = style(400, 16, 23),
                bodyMedium = style(400, 15, 21),
                bodySmall = style(400, 13, 18),
            )
        }
    CompositionLocalProvider(LocalDark provides dark) {
        MaterialTheme(
            colorScheme = if (dark) night else light,
            typography = text,
            content = content,
        )
    }
}

@Composable
fun Glyph(
    @DrawableRes id: Int,
    modifier: Modifier = Modifier,
    description: String? = null,
    tint: Color = LocalContentColor.current,
) {
    Icon(painterResource(id), description, modifier.size(21.dp), tint = tint)
}

fun Modifier.press(
    label: String? = null,
    active: Boolean? = null,
    enabled: Boolean = true,
    shape: Shape = control,
    click: () -> Unit,
) = composed {
    var focus by remember { mutableStateOf(false) }
    clip(shape)
        .then(if (focus) Modifier.border(2.dp, colors.tertiary, shape) else Modifier)
        .onFocusChanged { focus = it.isFocused }
        .semantics {
            if (label != null) contentDescription = label
            if (active != null) selected = active
        }
        .clickable(enabled = enabled, role = Role.Button, onClick = click)
}

@Composable
fun KeyButton(
    @DrawableRes icon: Int,
    name: String,
    modifier: Modifier = Modifier,
    active: Boolean? = null,
    enabled: Boolean = true,
    danger: Boolean = false,
    click: () -> Unit,
) {
    val bg = if (active == true) colors.primaryContainer else Color.Transparent
    val ink =
        when {
            !enabled -> colors.onSurface.copy(alpha = .32f)
            active == true -> colors.onPrimaryContainer
            danger -> colors.error
            else -> colors.onSurface
        }
    Box(
        modifier.size(48.dp).press(name, active, enabled, click = click),
        contentAlignment = Alignment.Center,
    ) {
        Box(
            Modifier.size(40.dp)
                .background(bg, control)
                .then(if (active == true) Modifier.border(1.5.dp, ink, control) else Modifier),
            contentAlignment = Alignment.Center,
        ) {
            Glyph(icon, tint = ink)
        }
    }
}

@Composable
fun Island(
    modifier: Modifier = Modifier,
    soft: Boolean = false,
    content: @Composable RowScope.() -> Unit,
) {
    Surface(
        modifier,
        shape = island,
        color = if (soft) colors.surfaceContainerHigh else colors.surface,
        border = if (soft) null else BorderStroke(1.dp, colors.outlineVariant),
        shadowElevation = if (soft) 0.dp else 2.dp,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically, content = content)
    }
}

@Composable
fun Action(
    text: String,
    modifier: Modifier = Modifier,
    icon: Int? = null,
    primary: Boolean = false,
    danger: Boolean = false,
    enabled: Boolean = true,
    onClick: () -> Unit,
) {
    val ink =
        when {
            danger -> colors.error
            primary -> colors.onPrimary
            else -> colors.onSurface
        }
    Button(
        onClick,
        modifier.heightIn(min = 46.dp),
        enabled = enabled,
        shape = control,
        colors =
            ButtonDefaults.buttonColors(
                containerColor = if (primary) colors.primary else colors.surface,
                contentColor = ink,
            ),
        border =
            if (primary) null
            else BorderStroke(1.dp, if (danger) colors.error else colors.outlineVariant),
        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
    ) {
        if (icon != null) {
            Glyph(icon, modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = type.labelLarge)
    }
}

@Composable
fun Option(
    @DrawableRes icon: Int,
    name: String,
    modifier: Modifier = Modifier,
    hint: String? = null,
    active: Boolean? = null,
    danger: Boolean = false,
    enabled: Boolean = true,
    click: () -> Unit,
) {
    val ink =
        when {
            !enabled -> colors.onSurfaceVariant.copy(alpha = .46f)
            danger -> colors.error
            else -> colors.onSurface
        }
    Row(
        modifier
            .fillMaxWidth()
            .heightIn(min = 48.dp)
            .then(
                if (active == true) Modifier.background(colors.surfaceContainer, control)
                else Modifier
            )
            .press(active = active, enabled = enabled, click = click)
            .padding(horizontal = 12.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(14.dp),
    ) {
        Glyph(icon, tint = ink)
        Text(name, Modifier.weight(1f), style = type.titleSmall, color = ink)
        if (hint != null)
            Text(
                hint,
                style = type.bodySmall,
                color = colors.onSurfaceVariant,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        if (active == true) Glyph(I.lucide_ic_check, tint = colors.primary)
    }
}

@Composable
fun Hint(text: String, modifier: Modifier = Modifier) {
    Text(text, modifier, style = type.bodyMedium, color = colors.onSurfaceVariant)
}

@Composable
fun Section(text: String, modifier: Modifier = Modifier) {
    Text(
        text,
        modifier.padding(top = 12.dp, bottom = 6.dp).semantics { heading() },
        style = type.titleMedium,
        color = colors.onSurface,
    )
}

@Composable
fun Field(
    value: String,
    change: (String) -> Unit,
    hint: String,
    modifier: Modifier = Modifier,
    lines: Int = 1,
) {
    OutlinedTextField(
        value,
        change,
        modifier.fillMaxWidth(),
        placeholder = { Text(hint) },
        singleLine = lines == 1,
        minLines = lines,
        maxLines = if (lines == 1) 1 else 10,
        shape = control,
        textStyle = type.bodyLarge,
    )
}

@Composable
fun Choices(
    values: List<String>,
    chosen: Int,
    modifier: Modifier = Modifier,
    choose: (Int) -> Unit,
) {
    Row(modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
        values.forEachIndexed { i, name ->
            val selected = i == chosen
            Box(
                Modifier.weight(1f)
                    .heightIn(min = 46.dp)
                    .background(if (selected) colors.primaryContainer else colors.surface, control)
                    .border(
                        if (selected) 1.5.dp else 1.dp,
                        if (selected) colors.onPrimaryContainer else colors.outlineVariant,
                        control,
                    )
                    .press(active = selected) { choose(i) }
                    .padding(6.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(
                    name,
                    style = type.labelMedium,
                    color = if (selected) colors.onPrimaryContainer else colors.onSurface,
                )
            }
        }
    }
}

val Tool.icon: Int
    get() =
        when (this) {
            Tool.Pen -> I.lucide_ic_pencil
            Tool.Select -> I.lucide_ic_mouse_pointer_2
            Tool.Hand -> I.lucide_ic_hand
            Tool.Eraser -> I.lucide_ic_eraser
            Tool.Rectangle -> I.lucide_ic_square
            Tool.Diamond -> I.lucide_ic_diamond
            Tool.Ellipse -> I.lucide_ic_circle
            Tool.Arrow -> I.lucide_ic_arrow_up_right
            Tool.Line -> I.lucide_ic_minus
            Tool.Text -> I.lucide_ic_type
            Tool.Note -> I.lucide_ic_sticky_note
            Tool.Comment -> I.lucide_ic_message_square_text
            Tool.Frame -> I.lucide_ic_frame
            Tool.Laser -> I.lucide_ic_scan
        }
