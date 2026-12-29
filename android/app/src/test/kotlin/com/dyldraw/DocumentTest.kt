package com.dyldraw

import com.dyldraw.model.*
import com.dyldraw.storage.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class DocumentTest {
    @get:Rule val root = TemporaryFolder()

    private val base = Box(0f, 0f, 150f, 100f)
    private val shape =
        Item("rectangle", base, custom = json("shape" to "cylinder", "future" to 54))
    private val label = Item("text", base, text = "Field notes\n梟", container = shape.id)
    private val arrow = Item("arrow", base, start = shape.id, points = listOf(base.end, base.start))
    private val pic = Picture("../file", "image/png", "data:image/png;base64,AAAA")
    private val image = Item("image", base, fileId = pic.id, extra = json("scale" to listOf(-1, 1)))
    private val scene = Scene(ordered(listOf(shape, label, arrow, image)), mapOf(pic.id to pic))
    private val board = Board(Meta(name = "Test", count = 4), scene, Camera(Pt(-15f, 42f), .4f))

    @Test
    fun preservesLocalPointsBoundLabelsAndUnownedFields() {
        val file = SceneCodec.encode(board)
        val items = file.array("elements")
        assertEquals(2, items.first().asJsonObject.array("boundElements").size())
        assertEquals(-150f, items[2].asJsonObject.array("points")[1].asJsonArray[0].asFloat)
        val restored = SceneCodec.decode(parseObject(file.toString())).scene
        assertEquals("Field notes", restored.title())
        assertEquals(shape.id, restored.label(shape.id)?.container)
        assertEquals(arrow.points, restored.byId[arrow.id]?.points)
        assertEquals(54, restored.byId.getValue(shape.id).custom!!.int("future", 0))
        assertEquals(-1, restored.byId.getValue(image.id).extra.array("scale")[0].asInt)
        assertEquals(scene.files, restored.files)
        assertEquals(
            parseObject(file.toString()),
            parseObject(SceneCodec.encode(Board(scene = restored)).toString()),
        )
    }

    @Test
    fun fractionalKeysStaySortedAfter62And3906Elements() {
        val items = ordered(List(4000) { shape.copy(id = it.toString()) })
        assertEquals("a0", items[0].index)
        assertEquals("b00", items[62].index)
        assertEquals("c000", items[3906].index)
        assertTrue(items.zipWithNext().all { it.first.index!! < it.second.index!! })
        assertEquals(items, ordered(items))
    }

    @Test
    fun fittingTheBoardIsLocalAndIndependentOfTheDrawing() {
        val store = BoardStore(root.root, null)
        val fitted = board.copy(fitZoomLimit = 1.5f)
        store.write(fitted)
        val restored = store.read(board.meta.id)
        assertEquals(1.5f, restored.fitZoomLimit)
        assertEquals(board.camera, restored.camera)
        assertEquals(SceneCodec.encode(board), SceneCodec.encode(fitted))
        store.write(board)
        assertNull(store.read(board.meta.id).fitZoomLimit)
    }

    @Test
    fun storeSurvivesReopenRestoresSnapshotsAndSeparatesAccounts() {
        val store = BoardStore(root.root, null)
        store.write(board)
        val revision = store.checkpoint(board.meta.id, "Before")!!
        store.select(board.meta.id)
        store.write(board.copy(scene = Scene()))
        val reopened = BoardStore(root.root, null)
        assertTrue(reopened.read(reopened.last()!!).scene.items.isEmpty())
        val old = reopened.read(board.meta.id, revision.at)
        assertEquals(board.camera, old.camera)
        assertEquals(
            parseObject(SceneCodec.encode(board).toString()),
            parseObject(SceneCodec.encode(old).toString()),
        )
        assertEquals("Before", reopened.history(board.meta.id).single().label)
        assertTrue(BoardStore(root.root, "someone").entries().isEmpty())
        assertFalse(root.root.resolve("file").exists())
    }

    @Test
    fun damagedLastBoardLeavesOriginalUntouchedAndOffersLatestHealthyBackup() {
        val store = BoardStore(root.root, null)
        val a = Board(Meta(name = "Notes", count = 2), Scene(listOf(shape, label)))
        val b = Board(Meta(name = "Still here"))
        store.write(a)
        val good = requireNotNull(store.checkpoint(a.meta.id, "Good version"))
        val damaged = requireNotNull(store.checkpoint(a.meta.id, "Damaged"))
        store.write(b)
        store.select(a.meta.id)
        val dir = root.root.resolve("guest/${digest(a.meta.id.toByteArray())}")
        dir.resolve("board.gz").writeText("interrupted")
        dir.resolve("history/${damaged.at}.gz").writeBytes(byteArrayOf())
        val result = store.openRecent()
        assertEquals(b.meta.id, result.board.meta.id)
        assertEquals(1, result.unavailable)
        assertEquals(listOf(Recovery(a.meta, good.at)), result.backups)
        assertEquals("interrupted", dir.resolve("board.gz").readText())
        assertEquals(label.text, store.read(a.meta.id, good.at).scene.label(shape.id)?.text)
        assertEquals(listOf(good), store.history(a.meta.id))
    }

    @Test
    fun guestCopiesAreIndependentAndReceiptsBelongOnlyToTheirAccount() {
        val guest = BoardStore(root.root, null)
        val a = BoardStore(root.root, "alice")
        val b = BoardStore(root.root, "bob")
        val source = Board(Meta(count = 1), Scene(listOf(shape)))
        guest.write(source)
        val copy = a.copyFrom(guest, source.meta)
        assertTrue(a.uncopied(guest).isEmpty())
        assertEquals(source.meta, b.uncopied(guest).single().meta)
        assertNotEquals(source.meta.id, copy.meta.id)
        guest.write(source.copy(meta = source.meta.copy(updatedAt = source.meta.updatedAt + 1)))
        assertEquals(1, a.uncopied(guest).size)
        guest.remove(source.meta.id)
        assertEquals(shape.id, a.read(copy.meta.id).scene.visible.single().id)
    }

    @Test
    fun cameraTransformPreservesFocusAndResizePreservesCenter() {
        val size = Pt(320f, 756f)
        val from = Pt(25f, 445f)
        val to = Pt(128f, 623f)
        val next = board.camera.transform(from, to, 2.4f, size)
        assertTrue((next.world(to, size) - board.camera.world(from, size)).length < .001f)
        assertEquals(next.center, next.world(size, size * 2f))
    }

    @Test
    fun equalVersionsResolveTheSameAsWebAndDeletesWinAgainstOlderWrites() {
        val a = shape.copy(stamp = Stamp(10, 42))
        val b = shape.copy(stamp = Stamp(10, 30), text = "other")
        assertEquals(b, mergeItems(listOf(a), listOf(b)).single())
        assertEquals(b, mergeItems(listOf(b), listOf(a)).single())
        val tombstone = a.copy(deleted = true, stamp = Stamp(11))
        assertTrue(mergeItems(listOf(tombstone), listOf(b)).single().deleted)
    }
}
