package com.dyldraw

import com.dyldraw.cloud.SharingLink
import com.dyldraw.model.*
import com.dyldraw.storage.*
import java.io.File
import java.util.Base64
import org.junit.Assert.*
import org.junit.Test

/** android/test-interop.sh also runs the real website deserializer in between the two steps. */
class InteropTest {
    private val folder = File("build/interop")
    private val sample = "First -> 東京 -> Launch"

    @Test
    fun writeAndroidDrawing() {
        val diagram = diagram(sample, mindMap = false, right = true)
        val board = Board(scene = Scene(ordered(diagram)))
        val serialized = SceneCodec.encode(board).toString()
        val link = SharingLink.create(room = false)
        val packed = link.pack(serialized.toByteArray())
        assertEquals(serialized, link.unpack(packed).first.decodeToString())
        if (System.getenv("DYLDRAW_INTEROP") != "true") return
        folder.mkdirs()
        val catalog = Catalog(parseObject(File("src/main/assets/catalog.json").readText()))
        val png = File("../../packages/excalidraw/tests/fixtures/smiley.png").readBytes()
        folder.resolve("from-android.png").writeBytes(Embedded.embedPng(png, serialized))
        folder.resolve("from-android.svg").writeText(boardSvg(board, catalog))
        folder
            .resolve("from-android.json")
            .writeText(
                json(
                        "url" to link.url,
                        "packed" to Base64.getEncoder().encodeToString(packed),
                    )
                    .toString()
            )
    }

    @Test
    fun readWebsiteDrawing() {
        if (System.getenv("DYLDRAW_INTEROP") != "true") return
        val answer = parseObject(folder.resolve("from-web.json").readText())
        val link = SharingLink.parse(requireNotNull(answer.string("fragment")))!!
        val packed = Base64.getDecoder().decode(answer.string("packed"))
        val (bytes, meta) = link.unpack(packed)
        assertEquals("Dyldraw", meta?.string("name"))
        val board = SceneCodec.decode(parseObject(bytes.decodeToString()))
        assertTrue(board.scene.visible.any { it.text == "東京" })
        assertEquals(
            2,
            board.scene.visible.count { it.type == "arrow" && it.start != null && it.end != null },
        )
    }
}
