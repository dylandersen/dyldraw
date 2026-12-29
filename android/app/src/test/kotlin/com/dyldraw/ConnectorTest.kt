package com.dyldraw

import com.dyldraw.model.*
import org.junit.Assert.*
import org.junit.Test

class ConnectorTest {
    private val a = Item("ellipse", Box.around(Pt.Zero, 60f, 48f))
    private val b = Item("diamond", Box.around(Pt(240f, 0f), 60f, 48f))
    private val c = Item("rectangle", Box.around(Pt(240f, 150f), 60f, 48f), angle = .4f)
    private val line = connector(a, b)
    private val label = labelFor(line, "Move me")
    private val scene = Scene(listOf(a, b, c, line, label))
    private val bend = Pt(110f, 65f)

    @Test
    fun addingAndRemovingBendsMovesTheLabelAndUndoRestoresBoth() {
        assertTrue(line.pointHandles(.2f).none { it.insert })
        val handle = line.pointHandles(1f).single { it.insert }
        val edited = scene.dragPoint(line, handle, bend, 5f)
        assertEquals(listOf(edgePoint(a, bend), bend, edgePoint(b, bend)), edited.points)
        val history = History()
        val next = history.edit(scene, scene.items.map { if (it == line) edited else it })
        assertEquals(bend, next.label(line.id)?.rect?.center)
        assertEquals(line.points, next.removeBend(edited, 1).points)
        val back = history.undo(next)
        assertEquals(line.points, back.byId[line.id]?.points)
        assertEquals(label.rect, back.label(line.id)?.rect)
        assertEquals(bend, history.redo(back).label(line.id)?.rect?.center)
    }

    @Test
    fun endpointCanAttachDetachAndReconnectWithoutStaleBindings() {
        val handle = line.pointHandles(1f).last()
        val linked = scene.dragPoint(line, handle, c.rect.center, 5f)
        assertEquals(a.id, linked.start)
        assertEquals(c.id, linked.end)
        assertEquals(edgePoint(c, a.rect.center), linked.points.last())
        val restored = SceneCodec.readItem(SceneCodec.item(linked))
        val loose = scene.dragPoint(restored, handle, bend, 5f)
        assertEquals(bend, loose.points.last())
        assertNull(loose.end)
        assertNull(SceneCodec.item(loose).obj("endBinding"))
        assertEquals(b.id, scene.dragPoint(loose, handle, b.rect.center, 5f).end)
        assertNull(scene.dragPoint(loose, handle, a.rect.center, 5f).end)
        assertEquals(
            line.copy(locked = true),
            scene.dragPoint(line.copy(locked = true), handle, bend, 5f),
        )
    }

    @Test
    fun editingRotatedLinesKeepsUntouchedEndsInPlace() {
        val item = line.copy(type = "line", angle = 1f, start = null, end = null)
        val handles = item.pointHandles(1f)
        val end = c.rect.center
        val edited = scene.dragPoint(item, handles.last(), end, 10f)
        assertEquals(listOf(handles.first().point, end), edited.points)
        assertEquals(0f, edited.angle)
        assertNull(edited.end)
        assertTrue(edited.arrowTips().isEmpty())
    }

    @Test
    fun rightAngleRoutingFollowsAnchorsAndCanBeConvertedToManualPoints() {
        val elbow = scene.route(connector(a, c), true)
        assertEquals(4, elbow.points.size)
        val moved = scene.copy(items = listOf(a, c, elbow))
        val next = rebind(moved, listOf(a, c.move(Pt(-120f, 220f)), elbow), estimateWidth).last()
        assertTrue(next.points.zipWithNext().all { (p, q) -> p.x == q.x || p.y == q.y })
        val manual = scene.dragPoint(next, next.pointHandles(1f).first { it.insert }, bend, 5f)
        assertFalse(manual.elbowed)
        assertTrue(bend in manual.points)
        assertEquals(2, scene.route(manual, false).points.size)
    }

    @Test
    fun optionalHeadsSurviveTheWireFormatAndSwappingKeepsTargetIds() {
        val arrow = line.withHead(false, null).withHead(true, "diamond_outline")
        val restored = SceneCodec.readItem(SceneCodec.item(arrow))
        assertNull(restored.head(false))
        assertEquals("diamond_outline", restored.head(true))
        val reversed = restored.swapHeads()
        assertEquals(a.id, reversed.start)
        assertEquals(b.id, reversed.end)
        assertEquals("diamond_outline", reversed.arrowTips().single().kind)
        assertEquals(0f, reversed.arrowTips().single().angle)
        assertNull(reversed.head(true))
    }
}
