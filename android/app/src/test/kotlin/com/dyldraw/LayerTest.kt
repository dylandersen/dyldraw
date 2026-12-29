package com.dyldraw

import com.dyldraw.model.*
import org.junit.Assert.*
import org.junit.Test

class LayerTest {
    private val first = Item("rectangle", Box(0f, 0f, 200f, 120f))
    private val label = labelFor(first, "On top")
    private val second = first.copy(id = newId())
    private val third = first.copy(id = newId())
    private val fourth = first.copy(id = newId())
    private val pin = hiddenItem(json("comment" to json("text" to "Follow")))
    private val scene = Scene(ordered(listOf(first, label, pin, second, third, fourth)))

    @Test
    fun stepKeepsTheLabelAdjacentAndLeavesOtherLayersIntact() {
        val moved = scene.reorderLayers(setOf(first.id), forward = true, all = false)
        assertEquals(
            listOf(second.id, first.id, label.id, third.id, fourth.id),
            moved.filter { it.visible }.map { it.id },
        )
        for (id in listOf(pin.id, third.id, fourth.id)) {
            assertSame(scene.byId[id], moved.first { it.id == id })
        }
        val next = Scene(moved).reorderLayers(setOf(first.id), forward = false, all = false)
        assertEquals(scene.items, next)
    }

    @Test
    fun consecutiveAndSeparateSelectionsMoveTogetherAndCanBeUndone() {
        val selected = setOf(first.id, second.id)
        val history = History()
        val up = history.edit(scene, scene.reorderLayers(selected, true, false))
        assertEquals(
            listOf(third.id, first.id, label.id, second.id, fourth.id),
            up.visible.map { it.id },
        )
        assertEquals(scene.items.map { it.id }, history.undo(up).items.map { it.id })
        val down = Scene(scene.reorderLayers(setOf(second.id, fourth.id), false, false))
        assertEquals(
            listOf(second.id, first.id, label.id, fourth.id, third.id),
            down.visible.map { it.id },
        )
        val front = Scene(scene.reorderLayers(selected, true, true))
        assertEquals(
            listOf(third.id, fourth.id, first.id, label.id, second.id),
            front.visible.map { it.id },
        )
    }
}
