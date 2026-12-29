package com.dyldraw

import com.dyldraw.cloud.*
import com.dyldraw.model.*
import org.junit.Assert.*
import org.junit.Test

class SyncModelTest {
    private val item = Item("ellipse", Box(10f, 10f, 300f, 200f))
    private val board = Board(Meta(name = "Old", count = 1), Scene(ordered(listOf(item))))

    @Test
    fun headerChangesArePerFieldAndDoNotMoveTheCamera() {
        val before = Acknowledged.parse(Acknowledged.of(board).toJson())
        assertTrue(before.matches(board))
        val here =
            board.copy(
                meta = board.meta.copy(pinned = true, pattern = "dots"),
                camera = Camera(Pt(-400f, 900f), 2f),
            )
        val there = board.meta.copy(name = "Changed", autoNamed = false, background = "#ffff00")
        val result = mergeComplete(here, before, there, board.scene.items)
        assertEquals(there.copy(pinned = true, pattern = "dots"), result.meta)
        assertEquals(here.camera, result.camera)
    }

    @Test
    fun garbageCollectedTombstonesCannotResurrectOldLocalData() {
        val base = Acknowledged.of(board)
        val empty = board.meta.copy(count = 0)
        assertTrue(mergeComplete(board, base, empty, emptyList()).scene.items.isEmpty())
        val fresh = writing("Draft", Pt.Zero)
        val local = board.copy(scene = Scene(board.scene.items + fresh))
        assertEquals(listOf(fresh), mergeComplete(local, base, empty, emptyList()).scene.visible)
    }

    @Test
    fun serverUpdatesCannotReplaceWorkThatLandedDuringUpload() {
        val server = writing("Tablet", Pt(200f, 40f))
        val here = writing("Phone", Pt(30f, 80f))
        val local = board.copy(scene = Scene(board.scene.items + here))
        val output =
            mergeComplete(local, Acknowledged.of(board), board.meta, board.scene.items + server)
        assertEquals(setOf(item.id, here.id, server.id), output.scene.items.ids())
    }

    @Test
    fun firestoreIdsUseExactBrowserComponentEncoding() {
        val raw = "a b!'()*-._~+/梟"
        assertEquals("e-a%20b!'()*-._~%2B%2F%E6%A2%9F", docId(raw))
        assertEquals(raw, elementId(docId(raw)))
        assertEquals(raw, gunzip(gzip(raw)))
    }

    @Test
    fun invitationNeverExposesKeyInStoragePathAndPackingPreservesUnicode() {
        for (room in listOf(false, true)) {
            val link = SharingLink.create(room)
            val other = SharingLink.parse(link.url.substringAfter('#'))!!
            assertEquals(link.url, other.url)
            assertFalse(link.folder.contains(link.url.substringAfter(',')))
            val bytes = "Hello, 東京 🦉".toByteArray()
            val packed = link.pack(bytes, json("created" to 97))
            val (plain, meta) = other.unpack(packed)
            assertEquals(97L, meta?.long("created"))
            assertArrayEquals(bytes, plain)
            assertFalse(packed.contentEquals(link.pack(bytes)))
            assertNull(SharingLink.parse("room=outside/path,key"))
        }
    }
}
