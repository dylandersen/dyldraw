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
        val png = File("../../packages/excalidraw/tests/fixtures/smiley.png").readBytes()
        val photo = newPicture(png, "image/png")
        val image =
            Item("image", Box(64f, 300f, 120f, 377f), fileId = photo.id)
                .cropped(Box(.25f, 0f, .75f, 1f), Pt(56f, 77f))
                .flip(horizontal = true)
        val scene = Scene(diagram)
        val first = diagram.first { it.type == "arrow" }
        val bend = PointHandle(1, first.rect.center, insert = true)
        val path =
            scene
                .dragPoint(first, bend, bend.point + Pt(0f, 68f), 2f)
                .withHead(false, "diamond_outline")
        val edited = diagram.map { if (it == first) path else it }
        val board = Board(scene = Scene(ordered(edited + image), mapOf(photo.id to photo)))
        val serialized = SceneCodec.encode(board).toString()
        val link = SharingLink.create(room = false)
        val packed = link.pack(serialized.toByteArray())
        assertEquals(serialized, link.unpack(packed).first.decodeToString())
        if (System.getenv("DYLDRAW_INTEROP") != "true") return
        folder.mkdirs()
        val catalog = Catalog(parseObject(File("src/main/assets/catalog.json").readText()))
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
        val picture = board.scene.visible.single { it.type == "image" }
        assertTrue(picture.flipX)
        assertEquals(Box(.25f, 0f, .75f, 1f), picture.sourceCrop)
        assertArrayEquals(
            File("../../packages/excalidraw/tests/fixtures/smiley.png").readBytes(),
            board.scene.files.getValue(requireNotNull(picture.fileId)).bytes(),
        )
        assertEquals(
            "diamond_outline",
            board.scene.visible.single { it.type == "arrow" && it.points.size == 3 }.head(false),
        )
        assertEquals(
            2,
            board.scene.visible.count { it.type == "arrow" && it.start != null && it.end != null },
        )
    }
}
