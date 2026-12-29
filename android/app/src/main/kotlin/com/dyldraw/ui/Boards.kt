package com.dyldraw.ui

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.R
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.storage.*
import java.text.DateFormat
import java.util.Date

@Composable
fun MainMenu(ws: Workspace, docs: Documents) {
    val e = ws.editor
    val board = e.board.meta
    Option(ws.accountIcon, ws.accountLabel) { e.panel = Panel.Account }
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Option(I.lucide_ic_search, "Find anything", hint = "Ctrl + /") { e.panel = Panel.Commands }
    Option(I.lucide_ic_plus, "New board") { ws.create() }
    Option(I.lucide_ic_layout_grid, "All boards") { e.panel = Panel.Boards }
    Option(I.lucide_ic_layout_template, "All templates") { e.panel = Panel.Templates }
    Option(I.lucide_ic_folder_open, "Open a file", click = docs::openFile)
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Option(I.lucide_ic_pencil, "Rename board", click = ws::rename)
    Option(I.lucide_ic_copy, "Duplicate board", click = ws::duplicate)
    Option(
        if (board.pinned) I.lucide_ic_pin_off else I.lucide_ic_pin,
        if (board.pinned) "Unpin board" else "Pin board",
    ) {
        e.setMeta(board.copy(pinned = !board.pinned))
        e.panel = null
    }
    Option(I.lucide_ic_history, "Version history") { ws.showHistory() }
    Option(I.lucide_ic_share_2, "Share and export") { e.panel = Panel.Share }
    Option(I.lucide_ic_trash_2, "Move to trash", danger = true) { ws.trash() }
    HorizontalDivider(Modifier.padding(vertical = 8.dp))
    Option(I.lucide_ic_settings_2, "Canvas and theme") { e.panel = Panel.Settings }
    Option(I.lucide_ic_replace, "Find and replace") { e.panel = Panel.Find }
    Option(I.lucide_ic_layers, "Arrange") { e.panel = Panel.Arrange }
    Option(I.lucide_ic_presentation, "Slides") { e.panel = Panel.Slides }
    Option(I.lucide_ic_messages_square, "Comments") { e.panel = Panel.Comments }
    Option(I.lucide_ic_timer, "Timer and vote") { e.panel = Panel.Workshop }
    Option(I.lucide_ic_library, "Library") { e.panel = Panel.Library }
    Option(I.lucide_ic_keyboard, "Keyboard shortcuts") { e.panel = Panel.Help }
}

@Composable
fun EmptyState(image: Int, title: String, hint: String) {
    Column(
        Modifier.fillMaxWidth().padding(vertical = 28.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Image(painterResource(image), null, Modifier.height(132.dp))
        Text(title, style = type.titleLarge)
        Hint(hint)
    }
}

@Composable
fun BoardsPanel(ws: Workspace, panel: Panel, docs: Documents) {
    val e = ws.editor
    var query by rememberSaveable { mutableStateOf("") }
    val choices = listOf(Panel.Boards, Panel.Templates, Panel.Trash)
    Choices(listOf("Boards", "Templates", "Trash"), choices.indexOf(panel)) {
        e.panel = choices[it]
    }
    Spacer(Modifier.height(12.dp))
    Field(
        query,
        { query = it },
        if (panel == Panel.Templates) "Search templates" else "Search names and text",
    )
    Spacer(Modifier.height(14.dp))
    if (panel == Panel.Templates) {
        val list =
            ws.art.catalog.templates.filter {
                (it.name + " " + it.description + " " + it.keywords.joinToString(" ")).contains(
                    query.trim(),
                    true,
                )
            }
        if (list.isEmpty())
            EmptyState(R.drawable.mascot_search, "No templates found", "Try a different word.")
        list.chunked(2).forEach { row ->
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                for (item in row) TemplateButton(ws.art, item, Modifier.weight(1f)) {
                    ws.useTemplate(item)
                }
                if (row.size == 1) Spacer(Modifier.weight(1f))
            }
            Spacer(Modifier.height(10.dp))
        }
        return
    }
    val trash = panel == Panel.Trash
    if (!trash) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Action("New board", Modifier.weight(1f), I.lucide_ic_plus, primary = true) {
                ws.create()
            }
            Action(
                "Open file",
                Modifier.weight(1f),
                I.lucide_ic_folder_open,
                onClick = docs::openFile,
            )
        }
        Spacer(Modifier.height(14.dp))
    }
    if (!trash && ws.backups.isNotEmpty()) {
        Section("Local backups")
        Hint("These boards couldn't be opened. Recover a copy from an earlier version.")
        for (backup in ws.backups) {
            Option(I.lucide_ic_history, "Recover ${backup.meta.name}", hint = date(backup.at)) {
                ws.recover(backup)
            }
        }
    }
    val list =
        ws.entries.filter {
            (it.meta.trashedAt != null) == trash &&
                (it.meta.name.contains(query.trim(), true) ||
                    it.search.contains(query.trim(), true))
        }
    if (list.isEmpty()) {
        if (trash && query.isEmpty())
            EmptyState(
                R.drawable.mascot_trash,
                "The trash is empty",
                "Boards you remove appear here.",
            )
        else EmptyState(R.drawable.mascot_search, "No boards found", "Try a different word.")
    }
    for (entry in list) {
        val m = entry.meta
        val active = m.id == e.board.meta.id
        Row(
            Modifier.fillMaxWidth()
                .padding(bottom = 10.dp)
                .border(
                    if (active) 2.dp else 1.dp,
                    if (active) colors.primaryContainer else colors.outlineVariant,
                    card,
                )
                .then(
                    if (trash) Modifier
                    else Modifier.press(active = active, shape = card) { ws.open(m.id) }
                )
                .padding(10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            if (!trash)
                MiniDrawing(
                    ws.art,
                    entry.preview,
                    Modifier.size(80.dp, 58.dp)
                        .background(colors.background, control)
                        .padding(4.dp),
                )
            Column(Modifier.weight(1f)) {
                Text(
                    m.name,
                    style = type.titleSmall,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    if (active) "Current board" else date(m.trashedAt ?: m.updatedAt),
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    style = type.bodySmall,
                    color = colors.onSurfaceVariant,
                )
            }
            if (m.pinned && !trash) Glyph(I.lucide_ic_pin, Modifier.size(16.dp), "Pinned")
            if (trash) {
                KeyButton(I.lucide_ic_undo_2, "Restore ${m.name}") { ws.restore(m.id) }
                KeyButton(I.lucide_ic_trash_2, "Delete ${m.name}", danger = true) { ws.delete(m) }
            }
        }
    }
}

private fun date(millis: Long) =
    DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(Date(millis))

@Composable
fun HistoryPanel(ws: Workspace) {
    val e = ws.editor
    Action(
        "Name this version",
        Modifier.fillMaxWidth(),
        I.lucide_ic_bookmark,
        primary = true,
        enabled = e.scene.visible.isNotEmpty(),
    ) {
        e.prompt =
            Prompt("Name this version", hint = "Version name", singleLine = true) {
                ws.showHistory(it.trim())
            }
    }
    Spacer(Modifier.height(16.dp))
    if (ws.revisions.isEmpty()) Hint("Earlier versions appear here as you draw.")
    for (revision in ws.revisions) {
        Column(
            Modifier.fillMaxWidth()
                .press {
                    e.confirm =
                        Confirm(
                            "Restore this version?",
                            "You can still go back to the drawing you have now.",
                            "Restore",
                        ) {
                            ws.restoreVersion(revision.at)
                        }
                }
                .padding(vertical = 12.dp, horizontal = 8.dp)
        ) {
            Text(revision.label ?: date(revision.at), style = type.titleSmall)
            if (revision.label != null) Hint(date(revision.at))
            Hint("${revision.device} · ${revision.count} elements")
        }
        HorizontalDivider()
    }
}

@Composable
fun SlidePanel(e: Editor) {
    val list = e.scene.slides
    Hint("Each frame is a slide. Select part of your drawing to frame it.")
    Spacer(Modifier.height(12.dp))
    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Action("Add slide", Modifier.weight(1f), I.lucide_ic_frame, onClick = e::addSlide)
        Action(
            "Present",
            Modifier.weight(1f),
            I.lucide_ic_play,
            primary = true,
            enabled = list.isNotEmpty(),
        ) {
            e.present()
        }
    }
    for ((i, frame) in list.withIndex()) {
        Row(
            Modifier.fillMaxWidth()
                .padding(top = 12.dp)
                .border(1.dp, colors.outlineVariant, card)
                .press {
                    e.select(setOf(frame.id))
                    e.fit(frame.rect)
                    e.panel = null
                }
                .padding(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(Modifier.weight(1f)) {
                Text("${i+1}   ${frame.text.ifBlank { "Frame" }}", style = type.titleSmall)
                val items =
                    e.scene.visible.filter {
                        it == frame || it.frame == frame.id || it.bounds in frame.rect
                    }
                MiniDrawing(e.art, items, Modifier.fillMaxWidth().height(100.dp).padding(8.dp))
            }
            KeyButton(I.lucide_ic_pencil, "Name slide") { e.textAt(frame.rect.center, frame) }
            KeyButton(I.lucide_ic_play, "Start at slide ${i+1}") { e.present(frame.id) }
        }
    }
}

@Composable
fun LibraryPanel(ws: Workspace, docs: Documents) {
    val e = ws.editor
    Hint("Keep a selection here to use it again on any board.")
    Spacer(Modifier.height(12.dp))
    Action(
        "Add selection",
        Modifier.fillMaxWidth(),
        I.lucide_ic_plus,
        primary = true,
        enabled = e.selection.isNotEmpty() && e.selected.none { it.type == "image" },
    ) {
        ws.libraryChange(ws.library + (newId() to e.scene.visible.filter { it.id in e.selection }))
    }
    Option(I.lucide_ic_folder_open, "Open library", click = docs::openFile)
    if (ws.library.isNotEmpty())
        Option(I.lucide_ic_download, "Export library") {
            docs.export(Export(e.snapshot(), Format.Library))
        }
    for ((i, entry) in ws.library.entries.withIndex()) {
        Row(
            Modifier.fillMaxWidth().padding(vertical = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            MiniDrawing(
                ws.art,
                entry.value,
                Modifier.weight(1f)
                    .height(108.dp)
                    .border(1.dp, colors.outlineVariant, card)
                    .press("Insert library item ${i+1}") { e.insert(copyItems(entry.value)) }
                    .padding(10.dp),
            )
            KeyButton(I.lucide_ic_trash_2, "Remove item ${i+1}", danger = true) {
                e.confirm =
                    Confirm(
                        "Remove this item?",
                        "Drawings you've made with it stay on their boards.",
                        "Remove",
                    ) {
                        ws.libraryChange(ws.library - entry.key)
                    }
            }
        }
    }
}

@Composable
fun SharePanel(ws: Workspace, docs: Documents) {
    val e = ws.editor
    var format by rememberSaveable { mutableStateOf(Format.Drawing) }
    var editable by rememberSaveable { mutableStateOf(false) }
    var transparent by rememberSaveable { mutableStateOf(false) }
    var scale by rememberSaveable { mutableIntStateOf(2) }
    var selected by rememberSaveable { mutableStateOf(false) }
    fun export(): Export {
        val board = e.snapshot()
        val parts =
            if (!selected || e.selection.isEmpty()) board
            else
                board.copy(
                    scene = e.scene.copy(items = e.scene.visible.filter { it.id in e.selection })
                )
        return Export(parts, format, editable, transparent, scale)
    }
    val cropped = e.scene.visible.any { it.type == "image" && it.sourceCrop != fullImage }
    if (cropped && ws.accounts.services != null) {
        Hint(
            "Live sessions and shared board links include the original pictures, even the parts you cropped out."
        )
    }
    ShareLinks(ws, docs)
    Section("Send a copy")
    val choices = listOf(Format.Drawing, Format.Png, Format.Svg, Format.Pdf)
    Choices(listOf("Drawing", "PNG", "SVG", "PDF"), choices.indexOf(format)) {
        format = choices[it]
    }
    if (e.selection.isNotEmpty())
        Option(I.lucide_ic_square_dashed_mouse_pointer, "Selection only", active = selected) {
            selected = !selected
        }
    if (format == Format.Png || format == Format.Svg) {
        Option(I.lucide_ic_file_pen, "Include editable drawing", active = editable) {
            editable = !editable
        }
        Option(I.lucide_ic_blend, "Transparent background", active = transparent) {
            transparent = !transparent
        }
    }
    if (format == Format.Png) Stepper("Scale", scale, 1..4) { scale = it }
    val keepsSource =
        format == Format.Drawing || editable && (format == Format.Png || format == Format.Svg)
    if (
        keepsSource &&
            cropped &&
            export().board.scene.visible.any { it.type == "image" && it.sourceCrop != fullImage }
    ) {
        Spacer(Modifier.height(12.dp))
        Text(
            "The editable copy includes the parts of pictures you cropped out.",
            style = type.bodyMedium,
        )
    }
    Spacer(Modifier.height(12.dp))
    Hint(
        when (format) {
            Format.Drawing -> "Open this .excalidraw file on another device to keep drawing."
            Format.Pdf ->
                if (e.scene.slides.isEmpty()) "The whole board on one page."
                else "Each slide gets its own page."
            else ->
                if (editable) "Anyone with this image can reopen the drawing."
                else "A picture of your drawing."
        }
    )
    Spacer(Modifier.height(12.dp))
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        Action("Export", Modifier.weight(1f), I.lucide_ic_download) { docs.export(export()) }
        Action("Share", Modifier.weight(1f), I.lucide_ic_share_2, primary = true) {
            docs.send(export())
        }
    }
    if (e.scene.slides.isNotEmpty())
        Option(I.lucide_ic_gallery_horizontal, "Export slides as images") {
            docs.export(Export(e.snapshot(), Format.Slides))
        }
    Option(I.lucide_ic_printer, "Print or save as PDF") { docs.print(export().board) }
    Option(I.lucide_ic_file_archive, "Export all boards") {
        docs.export(Export(e.snapshot(), Format.All))
    }
    Section("Open a board link")
    Option(I.lucide_ic_link, "Paste a Dyldraw link") {
        e.prompt =
            Prompt(
                "Open link",
                hint = "https://dyldraw.com/…",
                singleLine = true,
                action = "Open",
                accept = ws::followLink,
            )
    }
}
