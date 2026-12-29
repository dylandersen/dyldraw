package com.dyldraw

import com.dyldraw.model.*
import com.dyldraw.storage.*
import java.io.ByteArrayOutputStream
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Test

class ImportTest {
    private fun archive(vararg entries: Pair<String, String>): ByteArray {
        val output = ByteArrayOutputStream()
        ZipOutputStream(output).use { zip ->
            for ((name, data) in entries) {
                zip.putNextEntry(ZipEntry(name))
                zip.write(data.toByteArray())
                zip.closeEntry()
            }
        }
        return output.toByteArray()
    }

    @Test
    fun archivesKeepBoardsIndependentAndUseOnlyTheFinalName() {
        val scene = Scene(note(Pt.Zero, "Start"))
        val text = SceneCodec.encode(Board(scene = scene)).toString()
        val bytes =
            archive(
                "../files/Design.excalidraw" to text,
                "Untitled.excalidraw" to text,
                ".DS_Store" to "",
            )
        val boards = mutableListOf<Board>()
        readArchive(bytes.inputStream()) { boards.add(it.board) }
        assertEquals(listOf("Design", "Untitled"), boards.map { it.meta.name })
        assertNotEquals(boards[0].meta.id, boards[1].meta.id)
        assertEquals("Start", boards[0].scene.title())
        assertThrows(IllegalArgumentException::class.java) {
            readArchive(archive("notes.txt" to "Text").inputStream()) { fail() }
        }
    }

    @Test
    fun picturesShareTheMemoryBudget() {
        val heap = 192L * 1024 * 1024
        for (count in listOf(1, 5, 20, 100, 1_000)) {
            val side = pictureSide(count, heap)
            assertTrue(side.toLong() * side * count * 4 <= heap / 6)
        }
    }
}
