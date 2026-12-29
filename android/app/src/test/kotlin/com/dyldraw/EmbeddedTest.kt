package com.dyldraw

import com.dyldraw.model.*
import com.dyldraw.storage.*
import java.io.File
import org.junit.Assert.*
import org.junit.Test

class EmbeddedTest {
    private val fixtures = File("../../packages/excalidraw/tests/fixtures")
    private val catalog = Catalog(parseObject(File("src/main/assets/catalog.json").readText()))

    @Test
    fun readsLegacyAndCurrentWebsiteImages() {
        for (name in listOf("test_embedded_v1", "smiley_embedded_v2")) {
            val png = Embedded.readPng(fixtures.resolve("$name.png").readBytes())
            val svg = Embedded.readSvg(fixtures.resolve("$name.svg").readText())
            for (payload in listOf(png, svg)) {
                val board = SceneCodec.decode(parseObject(requireNotNull(payload)))
                assertTrue(board.scene.visible.isNotEmpty())
            }
        }
    }

    @Test
    fun embeddedImagesKeepUnicodeAndExcludeComments() {
        val text = writing("東京 ✏️\nL'été & fun <3", Pt.Zero)
        val board =
            Board(
                scene =
                    Scene(listOf(text, hiddenItem(json("comment" to json("text" to "private")))))
            )
        val svg = boardSvg(board, catalog)
        assertTrue("fun &lt;3" in svg)
        val data = Embedded.readSvg(svg)!!
        assertFalse("private" in data)
        val png = Embedded.embedPng(fixtures.resolve("smiley.png").readBytes(), data)
        assertEquals(
            text.text,
            SceneCodec.decode(parseObject(Embedded.readPng(png)!!)).scene.visible.single().text,
        )
        assertNull(Embedded.readSvg(boardSvg(board, catalog, editable = false)))
    }

    @Test
    fun allTemplatesBuildWithFreshIdsAndValidBindings() {
        assertEquals(15, catalog.templates.size)
        assertEquals(21, catalog.shapes.size)
        for (template in catalog.templates) {
            val items = template.build()
            assertTrue(items.isNotEmpty())
            assertEquals(items.size, items.ids().size)
            assertTrue(items.ids().intersect(template.build().ids()).isEmpty())
            for (item in items) {
                listOfNotNull(item.start, item.end, item.container).forEach {
                    assertTrue(it in items.ids())
                }
            }
            // Inspect geometry only. Base64 scene metadata can contain the letters NaN by chance.
            val svg = boardSvg(Board(scene = Scene(items)), catalog, editable = false)
            assertFalse(template.name, svg.contains("NaN") || svg.contains("Infinity"))
        }
    }
}
