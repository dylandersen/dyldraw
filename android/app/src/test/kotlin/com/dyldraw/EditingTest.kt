package com.dyldraw

import com.dyldraw.model.*
import org.junit.Assert.*
import org.junit.Test

class EditingTest {
    private val node = Item("rectangle", Box(30f, 40f, 180f, 110f))
    private val peer = node.copy(id = newId()).move(Pt(270f, 0f))

    @Test
    fun undoAndRedoKeepPeerChangesAndBumpVersions() {
        val history = History()
        val created = history.edit(Scene(), listOf(node))
        val moved = history.edit(created, listOf(created.visible.single().move(Pt(12f, 0f))))
        val together = moved.copy(items = moved.items + peer)
        val back = history.undo(together)
        assertEquals(node.rect, back.byId[node.id]?.rect)
        assertEquals(peer, back.byId[peer.id])
        val removed = history.undo(back)
        assertTrue(removed.byId.getValue(node.id).deleted)
        assertEquals(listOf(peer), removed.visible)
        val again = history.redo(history.redo(removed))
        assertEquals(moved.visible.single().rect, again.byId[node.id]?.rect)
        assertTrue(
            again.byId.getValue(node.id).stamp.newerThan(removed.byId.getValue(node.id).stamp)
        )
        assertFalse(history.canRedo)
    }

    @Test
    fun undoWillNotEraseASubsequentEditBySomeoneElse() {
        val history = History()
        val created = history.edit(Scene(), listOf(node))
        val local = created.visible.single()
        val remote = local.copy(link = "https://dyldraw.com", stamp = local.stamp.next())
        assertEquals(remote, history.undo(Scene(listOf(remote))).visible.single())
        assertFalse(history.canRedo)
    }

    @Test
    fun labelsAndConnectorsMoveWithShapesAndCopiesGetNewReferences() {
        val old = Scene(listOf(node, labelFor(node, "Plans"), connector(node, peer), peer))
        val delta = Pt(0f, 123f)
        val moved =
            Scene(
                rebind(
                    old,
                    old.items.map { if (it.id == node.id) it.move(delta) else it },
                    estimateWidth,
                )
            )
        assertEquals(node.rect.center + delta, moved.label(node.id)?.rect?.center)
        assertNotEquals(old.items[2].points, moved.items[2].points)
        val copies = copyItems(moved.items)
        assertTrue(moved.items.ids().intersect(copies.ids()).isEmpty())
        assertEquals(copies[0].id, copies[1].container)
        assertEquals(copies[0].id, copies[2].start)
        assertEquals(copies[3].id, copies[2].end)
    }

    @Test
    fun spreadsheetPasteKeepsQuotedCellsResizesRowsAndRemovesTheirText() {
        val values = parseTable("Task,\"Owner, team\"\r\n\"Write\nand draw\",\"Mac \"\"A\"\"\"\r\n")
        assertEquals(listOf("Task", "Owner, team"), values.first())
        assertEquals(listOf("Write\nand draw", "Mac \"A\""), values.last())
        assertEquals(listOf(listOf("a", "b", "")), parseTable("a\tb\t"))
        val original = table(2, 2, values)
        val next = resizeTable(original, original.first(), row = true, add = true)
        val cells = next.filter { it.cell != null }
        assertEquals(6, cells.size)
        for (row in cells.groupBy { it.row }.values) assertEquals(
            1,
            row.distinctBy { it.rect.height }.size,
        )
        val result = Scene(resizeTable(next, cells.last { it.row == 2 }, row = true, add = false))
        assertEquals(4, result.visible.count { it.cell != null })
        assertEquals(2, result.visible.count { it.type == "text" })
        assertThrows(IllegalArgumentException::class.java) { parseTable("\"Not finished") }
    }

    @Test
    fun outlineSupportsBranchingJoiningAndCycles() {
        val steps = "Plant\n  Water\n  Grow\nWater -> Grow: yes\nGrow -> Plant"
        val graph = parseOutline(steps)
        assertEquals(listOf("Plant", "Water", "Grow"), graph.nodes)
        assertEquals(4, graph.edges.size)
        assertEquals(Edge(1, 2, "yes"), graph.edges[2])
        val scene = Scene(diagram(steps, mindMap = false, right = true))
        assertEquals(
            4,
            scene.visible.count { it.type == "arrow" && it.start != null && it.end != null },
        )
        assertTrue(scene.visible.any { it.text == "yes" })
    }

    @Test
    fun commentsTrackTheirAnchorButStayOutsideExportsOfThePicture() {
        val author = Author("a", "Ada")
        val root = Scene(listOf(node)).message(node.rect.center, "Question", author)
        val reply = Scene(listOf(root)).message(Pt.Zero, "Reply", author, root.id)
        val moved = node.move(Pt(50f, 50f))
        val scene = Scene(listOf(moved, root, reply))
        assertEquals(moved.rect.center, scene.pin(root))
        assertEquals(listOf(root, reply), scene.messages(root.id))
        assertEquals(listOf(moved), scene.visible)
        assertEquals(
            1,
            SceneCodec.encode(Board(scene = scene), includeHidden = false).array("elements").size(),
        )
        val restored = SceneCodec.decode(SceneCodec.encode(Board(scene = scene))).scene
        assertEquals("Reply", restored.messages(root.id).last().comment?.string("text"))
        assertTrue(Scene(listOf(root.resolve(true))).threads().isEmpty())
    }
}
