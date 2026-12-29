package com.dyldraw.model

import kotlin.math.max

fun growForLabel(
    items: List<Item>,
    target: Item,
    text: String,
    style: Style,
    measure: Measure,
): List<Item> {
    if (!target.isShape) return items
    val h = wrap(text, labelWidth(target), style, measure).size * style.fontSize * 1.25f + 16f
    val height =
        h *
            when (target.type) {
                "diamond" -> 1.7f
                "ellipse" -> 1.4f
                else -> 1f
            }
    if (height <= target.rect.height) return items
    return items.map {
        if (it.id == target.id) it.copy(rect = it.rect.copy(bottom = it.rect.top + height)) else it
    }
}

val Item.row
    get() = cell?.int("row", -1) ?: -1
val Item.col
    get() = cell?.int("column", -1) ?: -1

private fun cell(row: Int, column: Int) = json("row" to row, "column" to column)

private fun Item.atSlot(r: Int, c: Int) =
    copy(custom = (custom ?: json()).updated("table" to cell(r, c)))

fun table(
    rows: Int,
    columns: Int,
    content: List<List<String>> = emptyList(),
    measure: Measure = estimateWidth,
): List<Item> {
    require(rows in 1..1000 && columns in 1..1000 && rows * columns <= 1000)
    val group = newId()
    val items = mutableListOf<Item>()
    for (r in 0 until rows) for (c in 0 until columns) {
        val item =
            Item(
                "rectangle",
                Box(c * 160f, r * 56f, c * 160f + 160f, r * 56f + 56f),
                style =
                    Style(fill = if (r == 0) "#e9ecef" else CLEAR, rounded = false, roughness = 0),
                groups = listOf(group),
                custom = json("table" to cell(r, c)),
            )
        items.add(item)
        val value = content.getOrNull(r)?.getOrNull(c)
        if (!value.isNullOrBlank()) items.add(labelFor(item, value, measure, 18f))
    }
    return fitTable(items, group, measure)
}

fun fitTable(items: List<Item>, group: String?, measure: Measure): List<Item> {
    if (group == null) return items
    val cells = items.filter {
        !it.deleted && it.groups.firstOrNull() == group && it.row in 0..999 && it.col in 0..999
    }
    if (cells.isEmpty()) return items
    val labels = items.filter { !it.deleted && it.container != null }.associateBy { it.container }
    val widths = FloatArray(cells.maxOf { it.col } + 1)
    val heights = FloatArray(cells.maxOf { it.row } + 1)
    for (item in cells) {
        widths[item.col] = max(widths[item.col], item.rect.width.coerceAtLeast(40f))
        val l = labels[item.id]
        val h =
            if (l == null) 0f
            else
                wrap(l.text, labelWidth(item), l.style, measure).size * l.style.fontSize * 1.25f +
                    16f
        heights[item.row] = max(heights[item.row], max(item.rect.height, h))
    }
    val left = cells.minOf { it.rect.left }
    val top = cells.minOf { it.rect.top }
    val xs = widths.runningFold(left, Float::plus)
    val ys = heights.runningFold(top, Float::plus)
    val placed = cells.associate { e ->
        e.id to e.copy(rect = Box(xs[e.col], ys[e.row], xs[e.col + 1], ys[e.row + 1]))
    }
    return items.map { item ->
        placed[item.id]
            ?: placed[item.container]
                ?.takeUnless { item.deleted }
                ?.let { fitLabel(item, it, measure) }
            ?: item
    }
}

fun resizeTable(
    items: List<Item>,
    target: Item,
    row: Boolean,
    add: Boolean,
    measure: Measure = estimateWidth,
): List<Item> {
    val group = target.groups.firstOrNull() ?: return items
    val cells = items.filter { !it.deleted && it.cell != null && it.groups.firstOrNull() == group }
    fun slot(item: Item) = if (row) item.row else item.col
    val index = slot(target)
    if (index < 0 || cells.isEmpty()) return items
    val count = cells.maxOf(::slot) + 1
    if (!add && count <= 1 || add && cells.size + cells.size / count > 1000) return items
    val changed = mutableMapOf<String, Item>()
    val extra = mutableListOf<Item>()
    for (e in cells) {
        val position = slot(e)
        fun shift(by: Int) = e.atSlot(e.row + (if (row) by else 0), e.col + (if (row) 0 else by))
        when {
            position > index -> changed[e.id] = shift(if (add) 1 else -1)
            position == index && add ->
                extra.add(
                    shift(1)
                        .copy(
                            id = newId(),
                            index = null,
                            stamp = Stamp(),
                            rect = if (row) e.rect.copy(bottom = e.rect.top + 56f) else e.rect,
                            style = if (row && index == 0) e.style.copy(fill = CLEAR) else e.style,
                        )
                )
            position == index -> changed[e.id] = e.copy(deleted = true)
        }
    }
    val next =
        items.map { e ->
            changed[e.id]
                ?: if (changed[e.container]?.deleted == true) e.copy(deleted = true) else e
        } + extra
    val fitted = fitTable(next, group, measure)
    if (add || index > 0) return fitted
    val first = fitted.filter { !it.deleted && it.cell != null && it.groups.firstOrNull() == group }
    val delta =
        Pt(
            cells.minOf { it.rect.left } - first.minOf { it.rect.left },
            cells.minOf { it.rect.top } - first.minOf { it.rect.top },
        )
    return fitted.map { if (it.groups.firstOrNull() == group) it.move(delta) else it }
}

/** RFC 4180-style quoted values, or a tab-separated range copied from a spreadsheet. */
fun parseTable(text: String): List<List<String>> {
    val source = text.replace("\r\n", "\n").replace('\r', '\n').trimEnd('\n')
    val delimiter = if ('\t' in source) '\t' else ','
    val rows = mutableListOf<List<String>>()
    val values = mutableListOf<String>()
    val cell = StringBuilder()
    var quoted = false
    var i = 0
    while (i <= source.length) {
        val ch = source.getOrNull(i++) ?: '\n'
        when {
            ch == '"' && quoted && source.getOrNull(i) == '"' -> {
                cell.append('"')
                i++
            }
            ch == '"' && (quoted || cell.isEmpty()) -> quoted = !quoted
            !quoted && (ch == delimiter || ch == '\n') -> {
                values.add(cell.toString())
                cell.clear()
                if (ch == '\n') {
                    rows.add(values.toList())
                    values.clear()
                }
            }
            else -> cell.append(ch)
        }
        require(rows.size <= 1000 && values.size <= 1000)
    }
    require(!quoted && rows.isNotEmpty() && rows.maxOf { it.size } * rows.size <= 1000)
    return rows
}
