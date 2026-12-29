package com.dyldraw.ui

import android.view.KeyEvent as K
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.*
import androidx.compose.ui.unit.dp
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.storage.Documents
import com.dyldraw.storage.Export
import com.dyldraw.storage.Format

private val tools =
    mapOf(
        K.KEYCODE_V to Tool.Select,
        K.KEYCODE_H to Tool.Hand,
        K.KEYCODE_R to Tool.Rectangle,
        K.KEYCODE_D to Tool.Diamond,
        K.KEYCODE_O to Tool.Ellipse,
        K.KEYCODE_A to Tool.Arrow,
        K.KEYCODE_L to Tool.Line,
        K.KEYCODE_P to Tool.Pen,
        K.KEYCODE_T to Tool.Text,
        K.KEYCODE_E to Tool.Eraser,
        K.KEYCODE_N to Tool.Note,
        K.KEYCODE_C to Tool.Comment,
        K.KEYCODE_F to Tool.Frame,
    )

internal val Tool.shortcut: String?
    get() =
        tools.entries
            .firstOrNull { it.value == this }
            ?.let {
                K.keyCodeToString(it.key).removePrefix("KEYCODE_")
            }

private data class Command(
    val name: String,
    val icon: Int,
    val shortcut: String = "",
    val run: () -> Unit,
)

private fun commands(ws: Workspace, docs: Documents): List<Command> = buildList {
    val e = ws.editor
    add(Command("Find anything", I.lucide_ic_search, "Ctrl + /") { e.panel = Panel.Commands })
    add(Command("New board", I.lucide_ic_plus, "Ctrl + N") { ws.create() })
    add(Command("All boards", I.lucide_ic_layout_grid, "Ctrl + O") { e.panel = Panel.Boards })
    add(Command("Open file", I.lucide_ic_folder_open, "Ctrl + Shift + O", docs::openFile))
    add(
        Command("Export board", I.lucide_ic_download, "Ctrl + Shift + E") {
            docs.export(Export(e.snapshot(), Format.Drawing))
        }
    )
    add(
        Command("Export all boards", I.lucide_ic_file_archive) {
            docs.export(Export(e.snapshot(), Format.All))
        }
    )
    if (e.scene.slides.isNotEmpty())
        add(
            Command("Export slides as images", I.lucide_ic_gallery_horizontal) {
                docs.export(Export(e.snapshot(), Format.Slides))
            }
        )
    add(Command("Print or save as PDF", I.lucide_ic_printer, "Ctrl + P") { docs.print() })
    add(Command("Undo", I.lucide_ic_undo_2, "Ctrl + Z", e::undo))
    add(Command("Redo", I.lucide_ic_redo_2, "Ctrl + Shift + Z", e::redo))
    add(
        Command("Select all", I.lucide_ic_square_dashed, "Ctrl + A") {
            e.select(e.scene.visible.filterNot { it.locked }.ids())
        }
    )
    add(Command("Copy", I.lucide_ic_copy, "Ctrl + C") { docs.clipboard.copy() })
    add(Command("Copy style", I.lucide_ic_pipette, "Ctrl + Alt + C", e::copyStyle))
    add(Command("Paste style", I.lucide_ic_paintbrush, "Ctrl + Alt + V", e::pasteStyle))
    val single = e.single
    if (single != null) {
        add(
            Command(
                if (single.link == null) "Add a link" else "Edit link",
                I.lucide_ic_link,
                "Ctrl + K",
                e::editLink,
            )
        )
        single.link?.let { url ->
            add(Command("Open link", I.lucide_ic_external_link) { e.openLink(url) })
        }
        if (single.type == "image") {
            add(Command("Crop image", I.lucide_ic_crop, run = e::cropImage))
            add(
                Command("Flip horizontally", I.lucide_ic_flip_horizontal) {
                    e.changeSelection { it.flip(true) }
                }
            )
            add(
                Command("Flip vertically", I.lucide_ic_flip_vertical) {
                    e.changeSelection { it.flip(false) }
                }
            )
        }
        if (single.isConnector) {
            add(
                Command("Swap ends", I.lucide_ic_arrow_left_right) {
                    e.changeSelection { it.swapHeads() }
                }
            )
        }
        if (single.cell != null) {
            for (row in listOf(true, false)) for (add in listOf(true, false)) {
                val name = if (row) "row" else "column"
                add(
                    Command(if (add) "Add a $name" else "Remove $name", I.lucide_ic_table) {
                        e.changeTable(single, row, add)
                    }
                )
            }
        }
    }
    add(Command("Cut", I.lucide_ic_scissors, "Ctrl + X") { docs.clipboard.copy(cut = true) })
    add(Command("Paste", I.lucide_ic_clipboard, "Ctrl + V", docs.clipboard::paste))
    add(Command("Paste as sticky notes", I.lucide_ic_sticky_note, run = docs.clipboard::pasteNotes))
    add(Command("Table from the clipboard", I.lucide_ic_table, run = docs.clipboard::pasteTable))
    add(
        Command("Copy all text", I.lucide_ic_copy) {
            docs.clipboard.copyText(e.textItems().joinToString("\n\n") { it.text })
        }
    )
    add(
        Command("Count words", I.lucide_ic_text_search) {
            val words =
                e.textItems().sumOf { item ->
                    item.text.split(Regex("\\s+")).count { it.isNotBlank() }
                }
            ws.say(if (words == 1) "1 word" else "$words words")
        }
    )
    add(Command("Duplicate", I.lucide_ic_copy_plus, "Ctrl + D", e::duplicate))
    add(Command("Delete selection", I.lucide_ic_trash_2, "Delete") { e.delete() })
    add(Command("Shapes, stamps and more", I.lucide_ic_plus, "/") { e.panel = Panel.Add })
    add(Command("Find and replace", I.lucide_ic_replace, "Ctrl + F") { e.panel = Panel.Find })
    add(Command("Present", I.lucide_ic_presentation, "Alt + P") { e.present() })
    add(Command("Tidy up", I.lucide_ic_grid_2x2, "Alt + T") { e.arrange(Arrange.Tidy) })
    add(
        Command("Tidy diagram", I.lucide_ic_workflow, "Alt + Shift + T") {
            e.arrange(Arrange.Diagram)
        }
    )
    add(Command("Show everything", I.lucide_ic_scan, "Shift + 1") { e.fit() })
    add(Command("Add an image", I.lucide_ic_image, "9", docs::openImage))
    for (tool in tools.values) add(
        Command(tool.title, tool.icon, tool.shortcut.orEmpty()) {
            if (tool == Tool.Note) e.sticky(e.camera.center) else e.pick(tool)
        }
    )
    for (action in TextChange.entries) add(
        Command(action.title, action.icon) { e.formatText(action) }
    )
    for (look in Look.entries) add(Command(look.title, I.lucide_ic_palette) { e.applyLook(look) })
    for ((emoji, name) in stamps) add(Command("$emoji $name", I.lucide_ic_stamp) { e.stamp(emoji) })
    add(Command("Today's date", I.lucide_ic_calendar, run = e::insertDate))
    add(Command("Split into sticky notes", I.lucide_ic_sticky_note, run = e::splitNotes))
    add(Command("Color each one differently", I.lucide_ic_paint_bucket, run = e::colorEach))
    add(Command("Swap line and fill colors", I.lucide_ic_arrow_right_left, run = e::swapColors))
    add(Command("Neat lines", I.lucide_ic_pen_line) { e.restyle { it.copy(roughness = 0) } })
    add(Command("Hand-drawn lines", I.lucide_ic_pencil) { e.restyle { it.copy(roughness = 2) } })
    add(Command("Table, 3 by 3", I.lucide_ic_table) { e.insert(table(3, 3)) })
    add(Command("Table, 5 by 4", I.lucide_ic_table) { e.insert(table(5, 4)) })
    add(
        Command("Show or hide the map", I.lucide_ic_map, "Alt + M") {
            e.showMap = !e.showMap
            ws.preferences()
        }
    )
    add(
        Command("Show or hide comments", I.lucide_ic_message_square) {
            e.showComments = !e.showComments
        }
    )
    add(Command("Hide tools", I.lucide_ic_expand, "Alt + Z") { e.zen = !e.zen })
    add(Command("Next frame", I.lucide_ic_chevron_right) { e.stepSlide(1) })
    add(Command("Previous frame", I.lucide_ic_chevron_left) { e.stepSlide(-1) })
    add(Command("Rename board", I.lucide_ic_pencil, run = ws::rename))
    val meta = e.board.meta
    add(
        Command(if (meta.pinned) "Unpin board" else "Pin board", I.lucide_ic_pin) {
            e.setMeta(meta.copy(pinned = !meta.pinned))
        }
    )
    add(Command("Move board to trash", I.lucide_ic_trash_2, run = ws::trash))
    if (ws.accounts.profile != null)
        add(
            Command("Copy link to this board", I.lucide_ic_link) {
                if (docs.copyLink("https://dyldraw.com/#board=${meta.id}"))
                    ws.say("Board link copied")
                else ws.say("Couldn’t copy this board link.")
            }
        )
    add(Command("Duplicate board", I.lucide_ic_copy, run = ws::duplicate))
    add(Command("Version history", I.lucide_ic_history) { ws.showHistory() })
    add(Command("Add slide", I.lucide_ic_frame, run = e::addSlide))
    for (p in
        listOf(
            Panel.Diagram,
            Panel.Settings,
            Panel.Arrange,
            Panel.Style,
            Panel.Slides,
            Panel.Library,
            Panel.Workshop,
            Panel.Comments,
            Panel.Table,
            Panel.Share,
            Panel.Trash,
            Panel.Help,
            Panel.Account,
            Panel.Templates,
        )) {
        add(Command(p.title, I.lucide_ic_panel_right) { e.panel = p })
    }
    for (entry in ws.entries.filter { it.meta.trashedAt == null }.take(100)) {
        add(Command("Go to ${entry.meta.name}", I.lucide_ic_layout_grid) { ws.open(entry.meta.id) })
    }
    for (template in e.art.catalog.templates) add(
        Command(template.name, I.lucide_ic_layout_template) { ws.useTemplate(template) }
    )
    for (spec in e.art.catalog.shapes) add(
        Command(spec.name, I.lucide_ic_shapes) {
            e.insert(listOf(spec.create(e.camera.center, e.style)))
        }
    )
    for (action in Arrange.entries.filter { it !in setOf(Arrange.Tidy, Arrange.Diagram) }) {
        val key =
            when (action) {
                Arrange.Forward -> "Ctrl + ]"
                Arrange.Backward -> "Ctrl + ["
                Arrange.Front -> "Ctrl + Shift + ]"
                Arrange.Back -> "Ctrl + Shift + ["
                Arrange.Group -> "Ctrl + G"
                Arrange.Ungroup -> "Ctrl + Shift + G"
                else -> ""
            }
        add(Command(action.label, I.lucide_ic_layers, key) { e.arrange(action) })
    }
    add(
        Command("Select everything like this", I.lucide_ic_square_dashed) {
            val sample = e.selected.firstOrNull()
            if (sample != null)
                e.select(
                    e.scene.visible
                        .filter {
                            !it.locked &&
                                it.type == sample.type &&
                                it.shape == sample.shape &&
                                it.container == null
                        }
                        .ids()
                )
        }
    )
    add(
        Command("Select all text", I.lucide_ic_type) {
            e.select(e.scene.visible.filter { it.type == "text" }.ids())
        }
    )
    add(
        Command("Invert selection", I.lucide_ic_square_dashed) {
            e.select(e.scene.visible.ids() - e.selection)
        }
    )
    add(
        Command("Select all lines and arrows", I.lucide_ic_arrow_up_right) {
            e.select(e.scene.visible.filter { it.type == "line" || it.type == "arrow" }.ids())
        }
    )
    add(
        Command("Select the same fill color", I.lucide_ic_paint_bucket) {
            e.select(e.scene.visible.filter { it.style.fill == e.currentStyle.fill }.ids())
        }
    )
    add(
        Command("Select the same line color", I.lucide_ic_pencil) {
            e.select(e.scene.visible.filter { it.style.stroke == e.currentStyle.stroke }.ids())
        }
    )
    for ((i, name) in listOf("Plain", "Dots", "Grid", "Lines").withIndex()) add(
        Command("$name background", I.lucide_ic_grid_3x3) {
            e.setMeta(e.board.meta.copy(pattern = patterns[i]))
        }
    )
}

fun handleKey(ws: Workspace, docs: Documents, event: KeyEvent): Boolean {
    val e = ws.editor
    if (
        event.type != KeyEventType.KeyDown ||
            !ws.ready ||
            ws.busy ||
            e.prompt != null ||
            e.thread != null ||
            e.confirm != null
    )
        return false
    val k = event.nativeKeyEvent.keyCode
    if (e.cropping != null) {
        if (k != K.KEYCODE_ESCAPE) return false
        e.cropping = null
        return true
    }
    if (k == K.KEYCODE_ESCAPE) {
        when {
            e.panel != null -> e.panel = null
            e.presenting != null -> e.exitSlides()
            e.zen -> e.zen = false
            else -> {
                e.clearSelection()
                e.pick(Tool.Select)
            }
        }
        return true
    }
    if (e.panel != null) return false
    if (e.presenting != null) {
        when (k) {
            K.KEYCODE_DPAD_LEFT,
            K.KEYCODE_PAGE_UP -> e.stepSlide(-1)
            K.KEYCODE_DPAD_RIGHT,
            K.KEYCODE_PAGE_DOWN,
            K.KEYCODE_SPACE -> e.stepSlide(1)
            else -> return false
        }
        return true
    }
    val cmd = event.isCtrlPressed || event.isMetaPressed
    when {
        cmd && k == K.KEYCODE_S -> {
            ws.flush()
            ws.say("Changes are kept automatically.")
        }
        event.isAltPressed && k == K.KEYCODE_N -> ws.create()
        cmd && k == K.KEYCODE_Y -> e.redo()
        cmd && k == K.KEYCODE_EQUALS -> e.zoom(1.25f)
        cmd && k == K.KEYCODE_MINUS -> e.zoom(.8f)
        cmd && k == K.KEYCODE_0 -> e.camera = e.camera.copy(zoom = 1f)
        k == K.KEYCODE_DEL || k == K.KEYCODE_FORWARD_DEL -> e.delete()
        k == K.KEYCODE_TAB && e.single?.cell != null ->
            e.advanceCell(requireNotNull(e.single).id, event.isShiftPressed, write = false)
        k == K.KEYCODE_ENTER -> e.single?.let { e.textAt(it.rect.center, it) } ?: return false
        k == K.KEYCODE_SLASH && event.isShiftPressed -> e.panel = Panel.Help
        k in K.KEYCODE_DPAD_UP..K.KEYCODE_DPAD_RIGHT -> {
            val delta =
                when (k) {
                    K.KEYCODE_DPAD_LEFT -> Pt(-1f, 0f)
                    K.KEYCODE_DPAD_RIGHT -> Pt(1f, 0f)
                    K.KEYCODE_DPAD_DOWN -> Pt(0f, 1f)
                    else -> Pt(0f, -1f)
                } * if (event.isShiftPressed) 10f else 1f
            if (e.selection.isEmpty())
                e.camera = e.camera.copy(center = e.camera.center + delta * (24f / e.camera.zoom))
            else {
                if (e.single?.cell != null) e.select(e.selection)
                e.changeSelection { it.move(delta) }
            }
        }
        !cmd && !event.isAltPressed && !event.isShiftPressed && k in K.KEYCODE_0..K.KEYCODE_8 -> {
            e.pick(
                listOf(
                    Tool.Eraser,
                    Tool.Select,
                    Tool.Rectangle,
                    Tool.Diamond,
                    Tool.Ellipse,
                    Tool.Arrow,
                    Tool.Line,
                    Tool.Pen,
                    Tool.Text,
                )[k - K.KEYCODE_0]
            )
        }
        else -> {
            val key =
                when (k) {
                    K.KEYCODE_SLASH -> "/"
                    K.KEYCODE_LEFT_BRACKET -> "["
                    K.KEYCODE_RIGHT_BRACKET -> "]"
                    else -> K.keyCodeToString(k).removePrefix("KEYCODE_")
                }
            val shortcut =
                (if (cmd) "Ctrl + " else "") +
                    (if (event.isAltPressed) "Alt + " else "") +
                    (if (event.isShiftPressed) "Shift + " else "") +
                    key
            val command = commands(ws, docs).firstOrNull { it.shortcut == shortcut } ?: return false
            command.run()
        }
    }
    return true
}

@Composable
fun CommandPanel(ws: Workspace, docs: Documents, help: Boolean) {
    var query by rememberSaveable { mutableStateOf("") }
    val focus = remember { FocusRequester() }
    val state = rememberLazyListState()
    val matches =
        commands(ws, docs).filter {
            (!help || it.shortcut.isNotEmpty()) &&
                (it.name.contains(query.trim(), true) ||
                    it.shortcut.isNotEmpty() && it.shortcut.contains(query.trim(), true))
        }
    var chosen by remember(query) { mutableIntStateOf(0) }
    fun run(entry: Command) {
        ws.editor.panel = null
        entry.run()
    }
    LaunchedEffect(help) { if (!help) focus.requestFocus() }
    LaunchedEffect(chosen, query) {
        if (matches.isNotEmpty() && state.layoutInfo.visibleItemsInfo.none { it.index == chosen }) {
            state.scrollToItem(chosen.coerceAtMost(matches.lastIndex))
        }
    }
    Column(Modifier.fillMaxSize().padding(horizontal = 16.dp)) {
        SearchField(
            query,
            { query = it },
            "Search tools, boards and actions",
            Modifier.padding(vertical = 12.dp).focusRequester(focus).onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown || matches.isEmpty())
                    return@onPreviewKeyEvent false
                when (event.key) {
                    Key.DirectionDown -> chosen = (chosen + 1) % matches.size
                    Key.DirectionUp -> chosen = (chosen - 1 + matches.size) % matches.size
                    Key.Enter,
                    Key.NumPadEnter -> run(matches[chosen.coerceAtMost(matches.lastIndex)])
                    else -> return@onPreviewKeyEvent false
                }
                true
            },
        )
        if (matches.isEmpty()) Hint("No matches. Try another word.")
        LazyColumn(
            Modifier.weight(1f).fillMaxWidth(),
            state = state,
            contentPadding = PaddingValues(bottom = 16.dp),
        ) {
            itemsIndexed(matches) { i, entry ->
                val selected = i == chosen && (!help || query.isNotEmpty())
                Option(
                    entry.icon,
                    entry.name,
                    active = if (selected) true else null,
                    hint = entry.shortcut.takeIf { it.isNotEmpty() },
                ) {
                    run(entry)
                }
            }
        }
    }
}

@Composable
fun FindPanel(ws: Workspace, docs: Documents) {
    val e = ws.editor
    var query by rememberSaveable { mutableStateOf("") }
    var replacement by rememberSaveable { mutableStateOf("") }
    val text = e.scene.visible.filter { it.type == "text" }
    val hits = text.filter { query.isNotBlank() && it.text.contains(query, true) }
    Field(query, { query = it }, "Find text")
    Spacer(Modifier.height(8.dp))
    Field(replacement, { replacement = it }, "Replace with")
    Spacer(Modifier.height(12.dp))
    Action("Replace all", Modifier.fillMaxWidth(), primary = true, enabled = hits.isNotEmpty()) {
        val count = e.rewriteText(hits) { it.replace(query, replacement, ignoreCase = true) }
        ws.say(if (count == 1) "Changed 1 text box" else "Changed $count text boxes")
    }
    for (item in hits) Option(I.lucide_ic_text_search, item.text.take(65)) {
        e.select(setOf(item.container ?: item.id))
        e.fit(item.rect)
        e.panel = null
    }
    if (query.isNotBlank() && hits.isEmpty()) Hint("No matching text on this board.")
    val all = text.joinToString("\n\n") { it.text }
    val words = all.split(Regex("\\s+")).count { it.isNotBlank() }
    Section(if (words == 1) "1 word" else "$words words")
    Option(I.lucide_ic_copy, "Copy all text", enabled = all.isNotEmpty()) {
        docs.clipboard.copyText(all)
    }
    Option(I.lucide_ic_sticky_note, "Paste as sticky notes") {
        docs.clipboard.pasteNotes()
    }
}
