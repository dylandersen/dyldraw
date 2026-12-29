package com.dyldraw.ui

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.*
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.model.Box as Bounds
import com.dyldraw.storage.Documents

internal val TextChange.icon
    get() =
        when (this) {
            TextChange.Upper -> I.lucide_ic_case_upper
            TextChange.Lower -> I.lucide_ic_case_lower
            TextChange.Title -> I.lucide_ic_case_sensitive
            TextChange.Sentence -> I.lucide_ic_pilcrow
            TextChange.Bullets -> I.lucide_ic_list
            TextChange.Numbers -> I.lucide_ic_list_ordered
        }

@Composable
fun Swatches(palette: List<String>, current: String, change: (String) -> Unit) {
    val dark = LocalDark.current
    var editing by remember { mutableStateOf(false) }
    if (editing) {
        var input by rememberSaveable { mutableStateOf(hexColor(current).orEmpty()) }
        val next = hexColor(input)
        AlertDialog(
            onDismissRequest = { editing = false },
            title = { Text("Custom color", style = type.headlineMediumEmphasized) },
            text = {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Box(
                        Modifier.size(36.dp)
                            .background(Color(color(next ?: CLEAR, dark)), CircleShape)
                            .border(1.dp, colors.outline, CircleShape)
                    )
                    Field(input, { input = it.take(12) }, "#1971c2", Modifier.weight(1f))
                }
            },
            dismissButton = { TextButton(onClick = { editing = false }) { Text("Cancel") } },
            confirmButton = {
                Action("Apply", primary = true, enabled = next != null) {
                    next?.let(change)
                    editing = false
                }
            },
        )
    }
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        val count = palette.size + 1
        val capacity = ((maxWidth + 8.dp) / 56.dp).toInt().coerceAtLeast(1)
        val rows = (count + capacity - 1) / capacity
        val columns = (count + rows - 1) / rows
        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
            for (row in 0 until rows) {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    for (col in 0 until columns) {
                        val index = row * columns + col
                        val cell = Modifier.weight(1f).height(48.dp)
                        when {
                            index < palette.size -> {
                                val shade = palette[index]
                                Swatch(shade, current.equals(shade, true), cell) { change(shade) }
                            }
                            index == palette.size -> {
                                val custom = palette.none { current.equals(it, true) }
                                Swatch(if (custom) current else null, custom, cell, custom = true) {
                                    editing = true
                                }
                            }
                            else -> Spacer(cell)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun Swatch(
    shade: String?,
    active: Boolean,
    modifier: Modifier,
    custom: Boolean = false,
    click: () -> Unit,
) {
    val clear = shade == CLEAR
    val fill =
        if (shade == null || clear) colors.surface else Color(color(shade, LocalDark.current))
    val mark = if (fill.luminance() > .179f) Color.Black else Color.White
    val name =
        if (custom) "Custom color"
        else
            when (shade) {
                INK -> "Black"
                CLEAR -> "Transparent"
                "#ffffff" -> "White"
                "#e03131" -> "Red"
                "#1971c2" -> "Blue"
                "#2f9e44" -> "Green"
                "#6741d9" -> "Violet"
                "#f08c00" -> "Orange"
                "#0c8599" -> "Teal"
                "#ffec99" -> "Yellow"
                "#a5d8ff" -> "Light blue"
                "#b2f2bb" -> "Light green"
                "#d0bfff" -> "Lavender"
                "#ffc9c9" -> "Light red"
                "#fcc2d7" -> "Pink"
                "#ffd8a8" -> "Peach"
                "#96f2d7" -> "Mint"
                else -> shade.orEmpty()
            }
    OutlinedIconToggleButton(
        checked = active,
        onCheckedChange = { click() },
        modifier =
            modifier.semantics {
                contentDescription = name
                selected = active
            },
        shapes = IconButtonDefaults.toggleableShapes(),
        colors =
            IconButtonDefaults.outlinedIconToggleButtonColors(
                containerColor = fill,
                checkedContainerColor = fill,
                contentColor = colors.onSurfaceVariant,
                checkedContentColor = mark,
            ),
        border =
            when {
                active -> BorderStroke(2.dp, colors.onSurface)
                clear || custom -> BorderStroke(1.dp, colors.outline)
                else -> BorderStroke(1.dp, colors.onSurface.copy(alpha = .16f))
            },
    ) {
        when {
            custom -> Glyph(I.lucide_ic_pipette)
            clear -> Glyph(I.lucide_ic_slash)
            active -> Glyph(I.lucide_ic_check)
        }
    }
}

@Composable
private fun Opacity(e: Editor, s: Style) {
    val opacity = key(s.opacity) { rememberSliderState(s.opacity.toFloat(), 0, 0f..100f) }
    Row(verticalAlignment = Alignment.CenterVertically) {
        Section("Opacity", Modifier.weight(1f))
        Text(
            "${opacity.value.toInt()}%",
            Modifier.padding(top = 12.dp),
            style = type.titleMediumEmphasized,
            color = colors.secondary,
        )
    }
    Slider(
        state = opacity,
        onValueChange = { opacity.value = it },
        onValueChangeFinished = { e.restyle { it.copy(opacity = opacity.value.toInt()) } },
        modifier = Modifier.semantics { contentDescription = "Opacity" },
    )
}

@Composable
fun StylePanel(e: Editor) {
    val s = e.currentStyle
    if (e.single?.type == "image") {
        ImageTools(e)
        Opacity(e, s)
        Option(I.lucide_ic_layers, "Arrange") { e.panel = Panel.Arrange }
        return
    }
    e.single?.takeIf { it.isConnector }?.let { ConnectorTools(e, it) }
    Section("Line")
    Swatches(inks + CLEAR, s.stroke) { shade -> e.restyle { it.copy(stroke = shade) } }
    Section("Fill")
    Swatches(listOf(CLEAR) + pastels, s.fill) { shade ->
        if (e.selection.isEmpty()) e.restyle { it.copy(fill = shade) }
        else
            e.changeSelection {
                if (it.type == "text") it else it.copy(style = it.style.copy(fill = shade))
            }
    }
    if (s.fill != CLEAR) {
        Choices(
            listOf("Solid", "Hatched", "Crossed"),
            listOf("solid", "hachure", "cross-hatch").indexOf(s.fillStyle),
        ) { i ->
            e.restyle { it.copy(fillStyle = listOf("solid", "hachure", "cross-hatch")[i]) }
        }
    }
    Section("Thickness")
    val widths = listOf(1f, 2f, 4f, 8f)
    Choices(listOf("Fine", "Medium", "Bold", "Thick"), widths.indexOf(s.width)) { i ->
        e.restyle { it.copy(width = widths[i]) }
    }
    Section("Stroke")
    val dashes = listOf("solid", "dashed", "dotted")
    Choices(listOf("Solid", "Dashed", "Dotted"), dashes.indexOf(s.dash)) { i ->
        e.restyle { it.copy(dash = dashes[i]) }
    }
    Spacer(Modifier.height(8.dp))
    Choices(listOf("Neat", "Sketch", "Rough"), s.roughness) { i ->
        e.restyle { it.copy(roughness = i) }
    }
    Section("Corners")
    Choices(listOf("Sharp", "Round"), if (s.rounded) 1 else 0) { i ->
        e.restyle { it.copy(rounded = i == 1) }
    }
    Opacity(e, s)
    Section("Text size")
    val sizes = listOf(16f, 20f, 28f, 36f)
    Choices(listOf("16", "20", "28", "36"), sizes.indexOf(s.fontSize)) { i ->
        e.restyle { it.copy(fontSize = sizes[i]) }
    }
    Spacer(Modifier.height(8.dp))
    val align = listOf("left", "center", "right")
    Choices(listOf("Left", "Center", "Right"), align.indexOf(s.align)) { i ->
        e.restyle { it.copy(align = align[i]) }
    }
    Spacer(Modifier.height(8.dp))
    val fonts = listOf(58, 1, 3)
    Choices(listOf("Cabinet", "Hand", "Code"), fonts.indexOf(s.fontFamily)) { i ->
        e.restyle { it.copy(fontFamily = fonts[i]) }
    }
    if (e.selection.isNotEmpty()) {
        if (e.textItems(selected = true).isNotEmpty()) {
            Section("Text")
            for (action in TextChange.entries) {
                Option(action.icon, action.title) { e.formatText(action) }
            }
            Option(I.lucide_ic_sticky_note, "Split into sticky notes", click = e::splitNotes)
        }
        Section("Looks")
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            for (look in Look.entries) {
                val sample =
                    remember(look) {
                        listOf(Item("rectangle", Bounds(0f, 0f, 55f, 36f), style = look.preset))
                    }
                Row(
                    Modifier.heightIn(min = 48.dp)
                        .background(colors.surface, card)
                        .press(look.title, shape = card) { e.applyLook(look) }
                        .padding(horizontal = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                ) {
                    MiniDrawing(e.art, sample, Modifier.size(32.dp, 25.dp))
                    Text(look.title, style = type.labelLargeEmphasized)
                }
            }
        }
        Option(I.lucide_ic_paint_bucket, "Color each one differently", click = e::colorEach)
        Option(I.lucide_ic_arrow_right_left, "Swap line and fill colors", click = e::swapColors)
        Option(I.lucide_ic_layers, "Arrange") { e.panel = Panel.Arrange }
    }
}

@Composable
fun AddPanel(e: Editor, docs: Documents) {
    val art = e.art
    val tools =
        listOf(
            Tool.Pen,
            Tool.Select,
            Tool.Hand,
            Tool.Eraser,
            Tool.Text,
            Tool.Arrow,
            Tool.Line,
            Tool.Note,
            Tool.Rectangle,
            Tool.Diamond,
            Tool.Ellipse,
            Tool.Frame,
            Tool.Comment,
            Tool.Laser,
        )
    FlowRow { for (tool in tools) ToolButton(e, tool) }
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Option(I.lucide_ic_image, "Add an image", click = docs::openImage)
    Option(I.lucide_ic_clipboard_paste, "Paste", click = docs.clipboard::paste)
    Option(I.lucide_ic_sticky_note, "Paste as sticky notes", click = docs.clipboard::pasteNotes)
    Option(I.lucide_ic_sticky_note, "Sticky note") {
        e.panel = null
        e.sticky(e.camera.center)
    }
    Option(I.lucide_ic_table, "Add a table") { e.panel = Panel.Table }
    Option(I.lucide_ic_workflow, "Diagram from text") { e.panel = Panel.Diagram }
    Option(I.lucide_ic_frame, "Add slide", click = e::addSlide)
    Option(I.lucide_ic_message_square_plus, "Place a comment") { e.pick(Tool.Comment) }
    Option(I.lucide_ic_timer, "Timer and vote") { e.panel = Panel.Workshop }
    Section("Shapes")
    FlowRow(Modifier.fillMaxWidth()) {
        for (spec in art.catalog.shapes) {
            val shape =
                remember(spec) {
                    listOf(spec.create(Pt.Zero, Style(width = 7f, roughness = 0, rounded = false)))
                }
            MiniDrawing(
                art,
                shape,
                Modifier.size(48.dp)
                    .press(spec.name) {
                        e.insert(listOf(spec.create(e.camera.center, e.style)))
                    }
                    .padding(10.dp),
            )
        }
    }
    Section("Stamps")
    FlowRow {
        for ((emoji, name) in stamps) {
            Box(
                Modifier.size(48.dp).press(name) { e.stamp(emoji) },
                contentAlignment = Alignment.Center,
            ) {
                Text(emoji, style = type.titleLarge)
            }
        }
    }
    Option(I.lucide_ic_calendar, "Today's date", click = e::insertDate)
    Option(I.lucide_ic_library, "Library") { e.panel = Panel.Library }
}

@Composable
fun DiagramPanel(e: Editor) {
    var input by rememberSaveable { mutableStateOf("") }
    var mode by rememberSaveable { mutableIntStateOf(0) }
    var direction by rememberSaveable { mutableIntStateOf(0) }
    var error by remember { mutableStateOf<String?>(null) }
    Hint("Write one step per line. Indent a line to make a branch, or connect steps with arrows.")
    Spacer(Modifier.height(12.dp))
    Field(
        input,
        {
            input = it
            error = null
        },
        "Idea -> Sketch -> Launch",
        lines = 5,
    )
    Section("Diagram")
    Choices(listOf("Flowchart", "Mind map"), mode) { mode = it }
    Section("Direction")
    Choices(listOf("Right", "Down"), direction) { direction = it }
    Spacer(Modifier.height(18.dp))
    Action("Add diagram", Modifier.fillMaxWidth(), primary = true, enabled = input.isNotBlank()) {
        try {
            val items = diagram(input, mode == 1, direction == 0, e.measure)
            if (items.isEmpty()) error = "Write at least one step." else e.insert(items)
        } catch (_: IllegalArgumentException) {
            error = "Use at most 300 steps."
        }
    }
    error?.let { Text(it, color = colors.error) }
}

@Composable
fun TablePanel(e: Editor) {
    var rows by rememberSaveable { mutableIntStateOf(3) }
    var columns by rememberSaveable { mutableIntStateOf(3) }
    var input by rememberSaveable { mutableStateOf("") }
    var error by remember { mutableStateOf(false) }
    Stepper("Rows", rows, 1..30) { rows = it }
    Stepper("Columns", columns, 1..30) { columns = it }
    Section("Or paste a table")
    Field(
        input,
        {
            input = it
            error = false
        },
        "Paste cells or comma-separated values",
        lines = 3,
    )
    Spacer(Modifier.height(16.dp))
    Action("Add table", Modifier.fillMaxWidth(), primary = true) {
        try {
            val cells = if (input.isNotBlank()) parseTable(input) else emptyList()
            e.insert(
                table(
                    if (cells.isEmpty()) rows else cells.size,
                    cells.maxOfOrNull { it.size } ?: columns,
                    cells,
                    e.measure,
                )
            )
        } catch (_: IllegalArgumentException) {
            error = true
        }
    }
    if (error) Text("Check the quotation marks and use at most 1,000 cells.", color = colors.error)
}

@Composable
fun Stepper(name: String, value: Int, range: IntRange, change: (Int) -> Unit) {
    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(name, Modifier.weight(1f), style = type.titleMediumEmphasized)
        KeyButton(I.lucide_ic_minus, "Fewer $name", enabled = value > range.first) {
            change(value - 1)
        }
        Text(value.toString(), style = type.titleLargeEmphasized)
        KeyButton(I.lucide_ic_plus, "More $name", enabled = value < range.last) {
            change(value + 1)
        }
    }
}

@Composable
fun ArrangePanel(ws: Workspace, docs: Documents) {
    val e = ws.editor
    val one = e.single
    val available = e.selected.size
    if (one?.type == "image") {
        ImageTools(e)
        HorizontalDivider()
    }
    if (one?.cell != null) {
        Section("Table")
        for (row in listOf(true, false)) for (add in listOf(true, false)) {
            val what = if (row) "row" else "column"
            Option(
                if (add) I.lucide_ic_plus else I.lucide_ic_minus,
                if (add) "Add a $what" else "Remove $what",
            ) {
                e.changeTable(one, row, add)
            }
        }
        Option(I.lucide_ic_table, "Select table") {
            e.select(setOf(one.id))
            e.panel = null
        }
        HorizontalDivider()
    }
    if (available > 0) {
        Option(I.lucide_ic_copy, "Copy") { docs.clipboard.copy() }
        Option(I.lucide_ic_scissors, "Cut") { docs.clipboard.copy(cut = true) }
        Option(I.lucide_ic_copy_plus, "Duplicate") {
            e.duplicate()
            e.panel = null
        }
        Option(
            I.lucide_ic_library,
            "Add to library",
            enabled = e.selected.none { it.type == "image" },
        ) {
            val items = e.scene.visible.filter { it.id in e.selection }
            ws.libraryChange(ws.library + (newId() to items))
            e.panel = Panel.Library
        }
        one?.link?.let { address ->
            Option(I.lucide_ic_external_link, "Open link", hint = address) {
                docs.openLink(address)
            }
        }
        if (one != null)
            Option(
                I.lucide_ic_link,
                if (one.link == null) "Add a link" else "Edit link",
                click = e::editLink,
            )
        Option(I.lucide_ic_pipette, "Copy style", click = e::copyStyle)
        Option(
            I.lucide_ic_paintbrush,
            "Paste style",
            enabled = e.copiedStyle != null,
            click = e::pasteStyle,
        )
    }
    Option(I.lucide_ic_clipboard_paste, "Paste", click = docs.clipboard::paste)
    for (command in Arrange.entries) {
        val show =
            when (command) {
                Arrange.LockAll,
                Arrange.UnlockAll,
                Arrange.Diagram -> true
                Arrange.Rotate,
                Arrange.RotateLeft,
                Arrange.Diagonal,
                Arrange.Straight,
                Arrange.Lock,
                Arrange.Forward,
                Arrange.Backward,
                Arrange.Front,
                Arrange.Back,
                Arrange.Ungroup -> available > 0
                Arrange.Swap -> available == 2
                else -> available >= 2
            }
        if (show)
            Option(
                when (command) {
                    Arrange.Group -> I.lucide_ic_group
                    Arrange.Ungroup -> I.lucide_ic_ungroup
                    Arrange.Lock,
                    Arrange.LockAll -> I.lucide_ic_lock
                    Arrange.UnlockAll -> I.lucide_ic_lock_open
                    Arrange.Forward -> I.lucide_ic_arrow_up
                    Arrange.Backward -> I.lucide_ic_arrow_down
                    Arrange.Front -> I.lucide_ic_bring_to_front
                    Arrange.Back -> I.lucide_ic_send_to_back
                    Arrange.Connect -> I.lucide_ic_arrow_right
                    Arrange.Rotate,
                    Arrange.Diagonal -> I.lucide_ic_rotate_cw
                    Arrange.RotateLeft -> I.lucide_ic_rotate_ccw
                    else -> I.lucide_ic_layout_grid
                },
                command.label,
            ) {
                e.arrange(command)
            }
    }
}

@Composable
fun SettingsPanel(ws: Workspace) {
    val e = ws.editor
    val meta = e.board.meta
    Section("Theme")
    val themes = listOf("system", "light", "dark")
    Choices(listOf("Device", "Light", "Dark"), themes.indexOf(ws.theme)) {
        ws.preferences(themes[it])
    }
    Section("Paper")
    Choices(listOf("Plain", "Dots", "Grid", "Lines"), patterns.indexOf(meta.pattern)) {
        e.setMeta(meta.copy(pattern = patterns[it]))
    }
    Spacer(Modifier.height(12.dp))
    Swatches(
        listOf("#ffffff", "#f8f9fa", "#fff9db", "#e7f5ff", "#fff0f6", "#ebfbee"),
        meta.background,
    ) {
        e.setMeta(meta.copy(background = it))
    }
    Section("Drawing")
    Setting(I.lucide_ic_pen_line, "Draw with a pen only", active = e.penOnly) {
        e.penOnly = !e.penOnly
        ws.preferences()
    }
    if (e.penOnly) Hint("Use a finger to move the canvas. A pen draws.")
    Setting(I.lucide_ic_lock, "Keep using the same tool", active = e.lockedTool) {
        e.lockedTool = !e.lockedTool
    }
    Setting(I.lucide_ic_grid_3x3, "Snap to grid", active = e.snap) {
        e.snap = !e.snap
        ws.preferences()
    }
    Setting(I.lucide_ic_map, "Show the map", active = e.showMap) {
        e.showMap = !e.showMap
        ws.preferences()
    }
    Setting(I.lucide_ic_message_square, "Show comments", active = e.showComments) {
        e.showComments = !e.showComments
    }
    Setting(I.lucide_ic_eye, "View only", active = e.readOnly) {
        e.readOnly = !e.readOnly
        e.pick(if (e.readOnly) Tool.Hand else Tool.Select)
    }
    Option(I.lucide_ic_expand, "Hide tools") {
        e.zen = true
        e.panel = null
    }
    Option(I.lucide_ic_scan, "Show everything") {
        e.fit()
        e.panel = null
    }
    Option(I.lucide_ic_trash_2, "Clear drawing", danger = true) {
        e.confirm =
            Confirm(
                "Clear the drawing?",
                "You can undo this or go back to an earlier version.",
                "Clear",
            ) {
                e.edit(e.scene.items.map { if (it.visible) it.copy(deleted = true) else it })
                e.panel = null
            }
    }
}
