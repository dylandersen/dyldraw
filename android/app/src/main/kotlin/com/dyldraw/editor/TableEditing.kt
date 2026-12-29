package com.dyldraw.editor

import com.dyldraw.model.*

private fun Editor.cells(target: Item): List<Item> {
    val group = target.groups.firstOrNull() ?: return emptyList()
    return scene.visible
        .filter { it.cell != null && it.groups.firstOrNull() == group }
        .sortedWith(compareBy<Item> { it.row }.thenBy { it.col })
}

fun Editor.selectCell(item: Item, edit: Boolean = false) {
    select(setOf(item.id), groups = false)
    reveal(listOf(item))
    if (edit) textAt(item.rect.center, item)
}

fun Editor.advanceCell(id: String, backwards: Boolean = false, write: Boolean = true) {
    val cell = scene.byId[id]?.takeIf { it.visible && it.cell != null } ?: return
    val order = cells(cell)
    val i = order.indexOfFirst { it.id == id }
    if (i == -1) return
    val following = order.getOrNull(if (backwards) i - 1 else i + 1)
    if (following != null) {
        selectCell(following, write)
    } else if (!backwards && !readOnly) {
        val added = resizeTable(scene.items, cell, row = true, add = true, measure)
        if (added === scene.items) {
            notify("A table can have up to 1,000 cells.")
            return
        }
        edit(added)
        cells(cell).firstOrNull { it.row == cell.row + 1 }?.let { selectCell(it, write) }
    }
}

fun Editor.changeTable(target: Item, row: Boolean, add: Boolean) {
    val changed = resizeTable(scene.items, target, row, add, measure)
    if (changed === scene.items) {
        notify(
            if (add) "A table can have up to 1,000 cells." else "Keep at least one row and column."
        )
        return
    }
    edit(changed)
    val all = cells(target)
    val r =
        (target.row + if (add && row) 1 else 0).coerceAtMost(all.maxOfOrNull { it.row } ?: return)
    val c = (target.col + if (add && !row) 1 else 0).coerceAtMost(all.maxOf { it.col })
    all.firstOrNull { it.row == r && it.col == c }?.let { selectCell(it) }
    panel = null
}
