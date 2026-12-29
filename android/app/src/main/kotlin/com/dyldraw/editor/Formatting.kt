package com.dyldraw.editor

import com.dyldraw.model.*
import java.text.DateFormat
import java.util.Date

fun Editor.textItems(selected: Boolean = false) =
    scene.visible.filter {
        it.type == "text" && (!selected || it.id in selection || it.container in selection)
    }

fun Editor.rewriteText(items: List<Item>, transform: (String) -> String): Int {
    val ids = items.ids()
    val tables = mutableSetOf<String>()
    val grow = mutableListOf<Pair<Item, Item>>()
    var count = 0
    var next =
        scene.items.map { item ->
            if (item.id !in ids || item.locked || item.type != "text" || !item.visible)
                return@map item
            val parent = scene.byId[item.container]
            if (parent?.locked == true) return@map item
            val text = transform(item.text)
            if (text == item.text) return@map item
            count++
            val label = item.copy(text = text, deleted = text.isBlank())
            when {
                parent == null ->
                    label.copy(rect = writing(text, item.rect.center, item.style, measure).rect)
                parent.cell != null -> {
                    parent.groups.firstOrNull()?.let(tables::add)
                    label
                }
                else -> {
                    grow.add(parent to label)
                    label
                }
            }
        }
    for (table in tables) next = fitTable(next, table, measure)
    for ((owner, label) in grow) next = growForLabel(next, owner, label.text, label.style, measure)
    if (count > 0) edit(next)
    return count
}

fun Editor.formatText(action: TextChange) {
    val text = textItems(selected = true)
    if (text.isEmpty()) {
        notify("Select some text first.")
        return
    }
    rewriteText(text) { action.apply(it) }
}

fun Editor.addNotes(text: String) {
    val notes = stickyNotes(text, measure)
    if (notes.isEmpty()) notify("Copy some text first.") else insert(notes)
}

fun Editor.splitNotes() {
    val text = textItems(selected = true)
    if (text.isEmpty()) notify("Select some text first.")
    else addNotes(text.joinToString("\n") { it.text })
}

fun Editor.stamp(emoji: String) {
    val anchor = selectionBox?.let { Pt(it.right, it.top) }
    val item =
        writing(
            emoji,
            anchor ?: camera.center,
            Style(fontSize = if (anchor == null) 64f else 40f),
            measure,
        )
    if (anchor != null) {
        add(listOf(item))
        panel = null
    } else insert(listOf(item))
}

fun Editor.insertDate() {
    val date = DateFormat.getDateInstance(DateFormat.FULL).format(Date())
    insert(listOf(writing(date, camera.center, style, measure)))
}

fun Editor.applyLook(look: Look) {
    if (selection.isEmpty()) {
        notify("Select some shapes first.")
        return
    }
    changeSelection(look::apply)
}

fun Editor.colorEach() {
    var i = 0
    changeSelection {
        if (!it.isShape) it else it.copy(style = it.style.copy(fill = pastels[i++ % pastels.size]))
    }
}

fun Editor.swapColors() {
    changeSelection {
        if (it.type == "text" || it.isFrame || it.type == "image") it
        else it.copy(style = it.style.copy(stroke = it.style.fill, fill = it.style.stroke))
    }
}
