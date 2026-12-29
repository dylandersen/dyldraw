package com.dyldraw.editor

import com.dyldraw.model.*
import kotlin.math.*

fun Editor.quickConnect(item: Item, side: Int) {
    val direction = listOf(Pt(-1f, 0f), Pt(1f, 0f), Pt(0f, -1f), Pt(0f, 1f))[side]
    val template =
        if (item.isShape) item else Item("rectangle", Box.around(item.rect.center, 160f, 84f))
    val step = direction * ((if (side < 2) template.rect.width else template.rect.height) + 84f)
    var next =
        template
            .copy(
                id = newId(),
                groups = emptyList(),
                index = null,
                stamp = Stamp(),
                seed = nonce(),
                custom = template.shape?.let { json("shape" to it) },
                link = null,
            )
            .move(step)
    for (i in 0..50) {
        if (scene.visible.none { it.canBind && it.rect.intersects(next.rect) }) break
        next = next.move(step)
    }
    val link = connector(item, next)
    add(listOf(next, link), selectAfter = false)
    select(setOf(next.id))
    reveal(listOf(item, next))
}

enum class Arrange(val label: String) {
    Tidy("Tidy up"),
    Row("Put in a row"),
    Column("Put in a column"),
    Connect("Connect with arrows"),
    Diagram("Tidy diagram"),
    Left("Align left"),
    Center("Align centers"),
    Right("Align right"),
    Top("Align top"),
    Middle("Align middles"),
    Bottom("Align bottom"),
    Swap("Swap places"),
    Match("Make the same size"),
    Width("Make the same width"),
    Height("Make the same height"),
    Forward("Bring forward"),
    Backward("Send backward"),
    Front("Bring to front"),
    Back("Send to back"),
    Group("Group"),
    Ungroup("Ungroup"),
    Rotate("Rotate 90° right"),
    RotateLeft("Rotate 90° left"),
    Diagonal("Rotate 45°"),
    Straight("Straighten"),
    Lock("Lock selection"),
    UnlockAll("Unlock everything"),
    LockAll("Lock everything"),
}

fun Editor.arrange(command: Arrange) {
    val list = selected.filterNot { it.locked }
    val area = list.bounds()
    val original = scene.items
    if (command == Arrange.UnlockAll || command == Arrange.LockAll) {
        edit(original.map { if (it.visible) it.copy(locked = command == Arrange.LockAll) else it })
        clearSelection()
        panel = null
        return
    }
    if (command == Arrange.Diagram) {
        val boxes =
            scene.visible.filter {
                it.canBind &&
                    !it.locked &&
                    it.cell == null &&
                    (selection.isEmpty() || it.id in selection)
            }
        val map = boxes.mapIndexed { i, e -> e.id to i }.toMap()
        val edges =
            scene.visible
                .filter { it.type == "arrow" }
                .mapNotNull { e ->
                    Edge(
                        map[e.start] ?: return@mapNotNull null,
                        map[e.end] ?: return@mapNotNull null,
                    )
                }
        if (edges.isEmpty()) {
            notify("Connect a few shapes with arrows first.")
            return
        }
        val moved = arrangeGraph(boxes, edges, true).associateBy { it.id }
        edit(original.map { moved[it.id] ?: it })
        fit()
        panel = null
        return
    }
    if (list.isEmpty() || area == null) return
    val changes = mutableMapOf<String, Item>()
    val first = list.first().rect
    when (command) {
        Arrange.Forward,
        Arrange.Backward,
        Arrange.Front,
        Arrange.Back -> {
            edit(
                scene.reorderLayers(
                    selection,
                    forward = command == Arrange.Front || command == Arrange.Forward,
                    all = command == Arrange.Front || command == Arrange.Back,
                )
            )
        }
        Arrange.Group,
        Arrange.Ungroup,
        Arrange.Lock -> {
            val id = newId()
            changeSelection {
                when (command) {
                    Arrange.Group -> it.copy(groups = it.groups + id)
                    Arrange.Ungroup -> it.copy(groups = it.groups.dropLast(1))
                    else -> it.copy(locked = true)
                }
            }
            if (command == Arrange.Lock) clearSelection()
        }
        Arrange.Connect -> {
            val nodes = list.filter { it.canBind }
            add(nodes.zipWithNext { a, b -> connector(a, b) }, selectAfter = false)
        }
        Arrange.Tidy,
        Arrange.Row,
        Arrange.Column -> {
            val cols =
                when (command) {
                    Arrange.Row -> list.size
                    Arrange.Column -> 1
                    else -> ceil(sqrt(list.size.toFloat())).toInt()
                }
            val w = list.maxOf { it.rect.width } + 40
            val h = list.maxOf { it.rect.height } + 40
            for ((i, e) in
                list
                    .sortedWith(compareBy<Item> { it.rect.top }.thenBy { it.rect.left })
                    .withIndex()) {
                val next = area.start + Pt((i % cols) * w, (i / cols) * h)
                changes[e.id] = e.move(next - e.rect.start)
            }
        }
        else ->
            for (e in list) {
                val r = e.rect
                changes[e.id] =
                    when (command) {
                        Arrange.Left -> e.move(Pt(area.left - r.left, 0f))
                        Arrange.Right -> e.move(Pt(area.right - r.right, 0f))
                        Arrange.Top -> e.move(Pt(0f, area.top - r.top))
                        Arrange.Bottom -> e.move(Pt(0f, area.bottom - r.bottom))
                        Arrange.Center -> e.move(Pt(area.center.x - r.center.x, 0f))
                        Arrange.Middle -> e.move(Pt(0f, area.center.y - r.center.y))
                        Arrange.Match,
                        Arrange.Width,
                        Arrange.Height ->
                            e.resize(
                                Box.around(
                                    r.center,
                                    if (command == Arrange.Height) r.width else first.width,
                                    if (command == Arrange.Width) r.height else first.height,
                                )
                            )
                        Arrange.Swap ->
                            list.firstOrNull { it != e }?.let { e.move(it.rect.center - r.center) }
                                ?: e
                        Arrange.Rotate -> e.copy(angle = e.angle + (PI / 2).toFloat())
                        Arrange.RotateLeft -> e.copy(angle = e.angle - (PI / 2).toFloat())
                        Arrange.Diagonal -> e.copy(angle = e.angle + (PI / 4).toFloat())
                        Arrange.Straight -> e.copy(angle = 0f)
                    }
            }
    }
    if (changes.isNotEmpty()) {
        edit(original.map { changes[it.id] ?: it })
        reveal(changes.values.toList())
    }
    panel = null
}
