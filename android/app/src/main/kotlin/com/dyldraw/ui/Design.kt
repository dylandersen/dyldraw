package com.dyldraw.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.shape.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.*
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.editor.Tool

@Composable
fun Glyph(
    @DrawableRes id: Int,
    modifier: Modifier = Modifier,
    description: String? = null,
    tint: Color = LocalContentColor.current,
) {
    Icon(painterResource(id), description, modifier.size(24.dp), tint = tint)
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
        .then(if (focus) Modifier.border(2.dp, colors.secondary, shape) else Modifier)
        .onFocusChanged { focus = it.isFocused }
        .semantics {
            if (label != null) contentDescription = label
            if (active != null) selected = active
        }
        .clickable(enabled = enabled, role = Role.Button, onClick = click)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun BoardName(name: String, style: TextStyle, lines: Int = 1) {
    var clipped by remember(name) { mutableStateOf(false) }
    val label: @Composable () -> Unit = {
        Text(
            name,
            style = style,
            maxLines = lines,
            overflow = TextOverflow.Ellipsis,
            onTextLayout = { clipped = it.hasVisualOverflow },
        )
    }
    if (clipped) {
        TooltipBox(
            positionProvider =
                TooltipDefaults.rememberTooltipPositionProvider(TooltipAnchorPosition.Below),
            state = rememberTooltipState(),
            tooltip = {
                PlainTooltip(maxWidth = 320.dp) { Text(name, style = type.labelLargeEmphasized) }
            },
            content = label,
        )
    } else label()
}

@Composable
fun KeyButton(
    @DrawableRes icon: Int,
    name: String,
    modifier: Modifier = Modifier,
    active: Boolean? = null,
    enabled: Boolean = true,
    danger: Boolean = false,
    container: Color = Color.Transparent,
    ink: Color = if (danger) colors.error else LocalContentColor.current,
    tool: Boolean = false,
    click: () -> Unit,
) {
    val target =
        modifier.size(48.dp).semantics {
            contentDescription = name
            if (tool) role = Role.RadioButton
            if (active != null) selected = active
        }
    if (active == null) {
        IconButton(
            onClick = click,
            shapes = IconButtonDefaults.shapes(),
            modifier = target,
            enabled = enabled,
            colors =
                IconButtonDefaults.iconButtonColors(
                    containerColor = container,
                    contentColor = ink,
                    disabledContentColor = ink.copy(alpha = .38f),
                ),
        ) {
            Glyph(icon)
        }
    } else {
        FilledIconToggleButton(
            checked = active,
            onCheckedChange = { click() },
            shapes = IconButtonDefaults.toggleableShapes(),
            modifier = target,
            enabled = enabled,
            colors =
                IconButtonDefaults.filledIconToggleButtonColors(
                    containerColor = container,
                    contentColor = ink,
                    checkedContainerColor =
                        if (tool) colors.primaryContainer else colors.secondaryContainer,
                    checkedContentColor =
                        if (tool) colors.onPrimaryContainer else colors.onSecondaryContainer,
                ),
        ) {
            Glyph(icon)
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
        shape = CircleShape,
        color = if (soft) colors.surfaceContainer else colors.surfaceContainerHigh,
        contentColor = colors.onSurface,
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
    Button(
        onClick = onClick,
        shapes = ButtonDefaults.shapes(),
        modifier = modifier.heightIn(min = 48.dp),
        enabled = enabled,
        colors =
            ButtonDefaults.buttonColors(
                containerColor =
                    when {
                        danger -> colors.errorContainer
                        primary -> colors.primary
                        else -> colors.secondaryContainer
                    },
                contentColor =
                    when {
                        danger -> colors.onErrorContainer
                        primary -> colors.onPrimary
                        else -> colors.onSecondaryContainer
                    },
            ),
        contentPadding = PaddingValues(horizontal = 16.dp, vertical = 12.dp),
    ) {
        if (icon != null) {
            Glyph(icon, modifier = Modifier.size(20.dp))
            Spacer(Modifier.width(8.dp))
        }
        Text(text, style = type.labelLargeEmphasized, textAlign = TextAlign.Center)
    }
}

@Composable
fun ActionPair(content: @Composable FlowRowScope.() -> Unit) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        FlowRow(
            Modifier.fillMaxWidth(),
            maxItemsInEachRow =
                if (maxWidth < 300.dp || LocalDensity.current.fontScale > 1.2f) 1 else 2,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp),
            content = content,
        )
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
            danger -> colors.error
            active == true -> colors.onSecondaryContainer
            else -> colors.onSurface
        }
    ListItem(
        onClick = click,
        modifier =
            modifier.fillMaxWidth().heightIn(min = 48.dp).semantics {
                if (active != null) selected = active
            },
        enabled = enabled,
        leadingContent = { Glyph(icon) },
        supportingContent =
            hint?.let { { Text(it, maxLines = 2, overflow = TextOverflow.Ellipsis) } },
        trailingContent =
            if (active == true) {
                { Glyph(I.lucide_ic_check) }
            } else null,
        colors =
            ListItemDefaults.colors(
                containerColor =
                    if (active == true) colors.secondaryContainer else Color.Transparent,
                contentColor = ink,
                leadingContentColor =
                    if (danger || active == true) ink else colors.onSurfaceVariant,
            ),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Text(name, style = if (active == true) type.titleMediumEmphasized else type.titleMedium)
    }
}

@Composable
fun Setting(
    @DrawableRes icon: Int,
    name: String,
    active: Boolean,
    toggle: () -> Unit,
) {
    ListItem(
        checked = active,
        onCheckedChange = { toggle() },
        leadingContent = { Glyph(icon) },
        trailingContent = {
            Switch(
                checked = active,
                onCheckedChange = null,
                thumbContent =
                    if (active) {
                        { Glyph(I.lucide_ic_check, Modifier.size(SwitchDefaults.IconSize)) }
                    } else null,
            )
        },
        colors =
            ListItemDefaults.colors(
                containerColor = Color.Transparent,
                selectedContainerColor = Color.Transparent,
                selectedContentColor = colors.onSurface,
                selectedLeadingContentColor = colors.secondary,
            ),
        contentPadding = PaddingValues(horizontal = 8.dp, vertical = 8.dp),
    ) {
        Text(name, style = type.titleMedium)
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
        modifier.padding(top = 20.dp, bottom = 8.dp).semantics { heading() },
        style = type.titleLargeEmphasized,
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
        label = { Text(hint) },
        singleLine = lines == 1,
        minLines = lines,
        maxLines = if (lines == 1) 1 else 10,
        shape = card,
        textStyle = type.bodyLarge,
    )
}

@Composable
fun SearchField(
    value: String,
    change: (String) -> Unit,
    hint: String,
    modifier: Modifier = Modifier,
) {
    var focused by remember { mutableStateOf(false) }
    TextField(
        value,
        change,
        modifier
            .fillMaxWidth()
            .semantics { contentDescription = hint }
            .onFocusChanged { focused = it.isFocused }
            .then(if (focused) Modifier.border(2.dp, colors.secondary, CircleShape) else Modifier),
        placeholder = { Text(hint, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        singleLine = true,
        leadingIcon = { Glyph(I.lucide_ic_search) },
        trailingIcon =
            if (value.isNotEmpty()) {
                { KeyButton(I.lucide_ic_x, "Clear search") { change("") } }
            } else null,
        shape = CircleShape,
        colors =
            TextFieldDefaults.colors(
                focusedContainerColor = colors.surfaceContainerHighest,
                unfocusedContainerColor = colors.surfaceContainerHigh,
                focusedIndicatorColor = Color.Transparent,
                unfocusedIndicatorColor = Color.Transparent,
            ),
    )
}

@Composable
fun ConnectedChoice(
    name: String,
    index: Int,
    count: Int,
    checked: Boolean,
    modifier: Modifier = Modifier,
    choose: () -> Unit,
) {
    ToggleButton(
        checked = checked,
        onCheckedChange = { choose() },
        modifier =
            modifier.sizeIn(minWidth = 48.dp, minHeight = 48.dp).semantics {
                selected = checked
                role = Role.RadioButton
            },
        shapes =
            when (index) {
                0 -> ButtonGroupDefaults.connectedLeadingButtonShapes()
                count - 1 -> ButtonGroupDefaults.connectedTrailingButtonShapes()
                else -> ButtonGroupDefaults.connectedMiddleButtonShapes()
            },
        colors =
            ToggleButtonDefaults.colors(
                containerColor = colors.surfaceContainerHigh,
                contentColor = colors.onSurfaceVariant,
                checkedContainerColor = colors.primary,
                checkedContentColor = colors.onPrimary,
            ),
        contentPadding = PaddingValues(horizontal = 6.dp, vertical = 10.dp),
    ) {
        Text(
            name,
            style = if (checked) type.labelLargeEmphasized else type.labelLarge,
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
fun Choices(
    values: List<String>,
    chosen: Int,
    modifier: Modifier = Modifier,
    choose: (Int) -> Unit,
) {
    val measurer = rememberTextMeasurer()
    val label = type.labelLargeEmphasized
    val widest =
        remember(measurer, values, label) {
            values.maxOf { measurer.measure(it, style = label, softWrap = false).size.width }
        }
    val gap = ButtonGroupDefaults.ConnectedSpaceBetween
    val minWidth =
        with(LocalDensity.current) { (widest.toDp() + 16.dp).coerceAtLeast(48.dp) } * values.size +
            gap * (values.size - 1)
    BoxWithConstraints(modifier.fillMaxWidth().selectableGroup()) {
        // Keep words and tap targets intact on a folded screen or with large text.
        if (maxWidth < minWidth) {
            Column(verticalArrangement = Arrangement.spacedBy(ListItemDefaults.SegmentedGap)) {
                values.forEachIndexed { i, name ->
                    val checked = i == chosen
                    SegmentedListItem(
                        selected = checked,
                        onClick = { choose(i) },
                        shapes = ListItemDefaults.segmentedShapes(i, values.size),
                        modifier =
                            Modifier.fillMaxWidth().heightIn(min = 48.dp).semantics {
                                selected = checked
                            },
                        colors =
                            ListItemDefaults.segmentedColors(
                                containerColor = colors.surfaceContainer,
                                contentColor = colors.onSurface,
                                selectedContainerColor = colors.secondaryContainer,
                                selectedContentColor = colors.onSecondaryContainer,
                            ),
                        trailingContent =
                            if (checked) {
                                { Glyph(I.lucide_ic_check) }
                            } else null,
                    ) {
                        Text(name, style = if (checked) label else type.labelLarge)
                    }
                }
            }
        } else {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(gap)) {
                values.forEachIndexed { i, name ->
                    ConnectedChoice(name, i, values.size, i == chosen, Modifier.weight(1f)) {
                        choose(i)
                    }
                }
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
