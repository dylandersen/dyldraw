package com.dyldraw

import com.dyldraw.model.*
import com.dyldraw.storage.boardSvg
import java.io.File
import javax.xml.parsers.DocumentBuilderFactory
import org.junit.Assert.*
import org.junit.Test

class ImageEditingTest {
    private val source = Pt(1600f, 800f)
    private val image = Item("image", Box(-200f, -100f, 200f, 100f), fileId = "picture")
    private val half = Box(0f, 0f, .5f, 1f)

    @Test
    fun cropPreservesResolutionThroughFlipRotationAndReset() {
        val original = image.copy(angle = (Math.PI / 2).toFloat()).flip(horizontal = true)
        val cropped = original.cropped(half, source)
        assertEquals(Box(.5f, 0f, 1f, 1f), cropped.sourceCrop)
        assertEquals(half, cropped.displayCrop)
        assertEquals(0f, cropped.rect.center.x, .001f)
        assertEquals(-100f, cropped.rect.center.y, .001f)
        val restored = SceneCodec.readItem(SceneCodec.item(cropped))
        assertEquals(800f, restored.extra.obj("crop")?.float("x"))
        assertEquals(800f, restored.extra.obj("crop")?.float("width"))
        assertTrue(restored.flipX)
        assertFalse(restored.flipY)
        assertEquals(half, restored.displayCrop)
        val reset = restored.cropped(fullImage, source)
        assertNull(reset.extra.obj("crop"))
        assertEquals(0f, reset.rect.center.length, .001f)
        assertEquals(original.rect.width, reset.rect.width)
        assertEquals(original.fileId, reset.fileId)
    }

    @Test
    fun multipleCropsUseTheOriginalCoordinateSpaceAndCanBeExpanded() {
        val small = Box(.25f, .25f, .5f, .75f)
        val result = image.cropped(half, source).cropped(small, source)
        assertEquals(Box(-100f, -50f, 0f, 50f), result.rect)
        assertEquals(small, result.sourceCrop)
        assertEquals(image.rect, result.cropped(fullImage, source).rect)
        assertEquals(result.flip(true).flip(false).sourceCrop, result.sourceCrop)
        assertEquals(result.rect, result.flip(false).flip(true).rect)
    }

    @Test
    fun edgesCannotCrossAndTheCropCannotEscapeThePicture() {
        val minimum = Pt(.125f, .125f)
        val moved = half.dragCrop(Pt.Zero, Pt(1f, -1f), minimum)
        assertEquals(Box(.5f, 0f, 1f, 1f), moved)
        val resized = moved.dragCrop(Pt(1f, -1f), Pt(-2f, 2f), minimum)
        assertEquals(Box(.5f, .875f, .625f, 1f), resized)
        assertEquals(image, image.cropped(Box(-1f, -1f, 0f, 0f), source))
        val invalid =
            image.copy(extra = json("crop" to json("width" to -3), "scale" to listOf(null, true)))
        assertFalse(invalid.flipX)
        assertFalse(invalid.flipY)
        assertEquals(fullImage, invalid.sourceCrop)
    }

    @Test
    fun svgExportsPressureHatchingAndClipsAlongsideTheUnmodifiedBitmap() {
        val assets = Catalog(parseObject(File("src/main/assets/catalog.json").readText()))
        val file = Picture("picture", "image/png", "data:image/png;base64,AAEC")
        val photo = image.cropped(half, source).flip(true)
        val points = listOf(Pt.Zero, Pt(12f, 21f), Pt(56f, 42f))
        val pen =
            Item(
                "freedraw",
                Box.enclosing(points),
                points = points,
                pressures = listOf(.1f, .7f, .9f),
            )
        val frame = Item("frame", image.rect)
        val shape =
            Item(
                "rectangle",
                image.rect,
                frame = frame.id,
                style = Style(fill = "#ffcc00", fillStyle = "cross-hatch"),
            )
        fun export(stroke: Item) =
            boardSvg(
                Board(scene = Scene(listOf(photo, stroke, frame, shape), mapOf(file.id to file))),
                assets,
                editable = true,
            )
        val svg = export(pen)
        fun inkPath(xml: String) =
            xml.substringAfter("""<path stroke="none" fill="#1e1e1e" d="""").substringBefore('"')
        assertTrue(inkPath(svg).startsWith("M"))
        assertNotEquals(inkPath(svg), inkPath(export(pen.copy(pressures = listOf(.1f, .1f, .1f)))))
        assertTrue(svg.contains("scale(-1 1)"))
        assertTrue(svg.contains("data:image/png;base64,AAEC"))
        assertTrue(svg.contains("url(#hatch3)"))
        val document =
            DocumentBuilderFactory.newInstance().newDocumentBuilder().parse(svg.byteInputStream())
        assertEquals(2, document.getElementsByTagName("clipPath").length)
        assertEquals(
            "400.0",
            document
                .getElementsByTagName("image")
                .item(0)
                .attributes
                .getNamedItem("width")
                .nodeValue,
        )
    }
}
