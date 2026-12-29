package com.dyldraw

import android.graphics.pdf.PdfRenderer
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.print.PageRange
import android.print.PrintAttributes
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.window.layout.FoldingFeature.Orientation
import androidx.window.layout.FoldingFeature.State
import androidx.window.testing.layout.FoldingFeature
import androidx.window.testing.layout.TestWindowLayoutInfo
import androidx.window.testing.layout.WindowLayoutInfoPublisherRule
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.storage.*
import java.io.ByteArrayOutputStream
import java.util.zip.ZipInputStream
import kotlinx.coroutines.runBlocking
import org.junit.Assert.*
import org.junit.Before
import org.junit.Rule
import org.junit.Test

class EditorDeviceTest {
    @get:Rule(order = 0) val folds = WindowLayoutInfoPublisherRule()
    @get:Rule(order = 1) val ui = createAndroidComposeRule<MainActivity>()
    private lateinit var workspace: Workspace
    private val editor
        get() = workspace.editor

    private fun canvas() = ui.onNode(hasContentDescription("Drawing canvas,", substring = true))

    private fun button(label: String) = ui.onNodeWithContentDescription(label)

    @Before
    fun newBoard() {
        workspace = ui.runOnUiThread { ViewModelProvider(ui.activity)[Workspace::class.java] }
        ui.waitUntil(10_000) { workspace.ready && !workspace.busy }
        ui.runOnIdle {
            if (editor.scene.items.isNotEmpty()) workspace.create()
        }
        ui.waitUntil(10_000) { !workspace.busy && editor.scene.items.isEmpty() }
        ui.waitForIdle()
    }

    @Test
    fun nativeStrokePinchAndUndo() {
        // Leave room for the starter cards on a narrow screen.
        canvas().performTouchInput {
            swipe(Offset(width * .2f, height * .29f), Offset(width * .78f, height * .45f))
        }
        ui.runOnIdle { assertEquals("freedraw", editor.scene.visible.single().type) }
        val zoom = ui.runOnIdle { editor.camera.zoom }
        canvas().performTouchInput {
            pinch(
                start0 = center - Offset(50f, 0f),
                end0 = center - Offset(95f, 0f),
                start1 = center + Offset(50f, 0f),
                end1 = center + Offset(95f, 0f),
            )
        }
        ui.runOnIdle {
            assertTrue(editor.camera.zoom > zoom * 1.5f)
            assertEquals(1, editor.scene.visible.size)
        }
        button("Undo").performClick()
        ui.runOnIdle { assertTrue(editor.scene.visible.isEmpty()) }
        button("Redo").performClick()
        ui.runOnIdle { assertEquals(1, editor.scene.visible.size) }
    }

    @Test
    fun foldingKeepsTheSameEditableDrawingAndMovesToolsOffTheHinge() {
        button("Rectangle").performClick()
        canvas().performTouchInput { swipe(center - Offset(127f, 80f), center + Offset(127f, 80f)) }
        button("Edit text").performClick()
        ui.onNode(hasSetTextAction()).performTextReplacement("Plan")
        ui.onNodeWithText("Done").performClick()
        val board = ui.runOnIdle { editor.snapshot() }
        assertEquals("Plan", board.scene.title())
        val flat = canvas().fetchSemanticsNode().boundsInWindow
        fun fold(vertical: Boolean) {
            val feature = ui.runOnUiThread {
                FoldingFeature(
                    ui.activity,
                    size = 24,
                    state = State.HALF_OPENED,
                    orientation = if (vertical) Orientation.VERTICAL else Orientation.HORIZONTAL,
                )
            }
            folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(feature)))
            ui.waitUntil(5_000) {
                val rect = canvas().fetchSemanticsNode().boundsInWindow
                if (vertical) rect.width < flat.width * .7f else rect.height < flat.height * .7f
            }
            val canvas = canvas().fetchSemanticsNode().boundsInWindow
            val tool = button("Draw").fetchSemanticsNode().boundsInWindow
            if (vertical) {
                assertTrue(canvas.left >= feature.bounds.right - 1f)
                assertTrue(tool.right <= feature.bounds.left + 1f)
            } else {
                assertTrue(canvas.bottom <= feature.bounds.top + 1f)
                assertTrue(tool.top >= feature.bounds.bottom - 1f)
            }
            ui.runOnIdle {
                assertEquals(board.scene.items, editor.scene.items)
                assertEquals(board.camera, editor.camera)
                assertTrue(editor.selection.isNotEmpty())
            }
        }
        fold(true)
        fold(false)
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(emptyList()))
        ui.waitUntil(5_000) { canvas().fetchSemanticsNode().boundsInWindow == flat }
        button("Duplicate").performClick()
        ui.runOnIdle { assertEquals(2, editor.scene.visible.count { it.type == "rectangle" }) }
        button("Undo").performClick()
        ui.runOnIdle { assertEquals(1, editor.scene.visible.count { it.type == "rectangle" }) }
    }

    @Test
    fun fittedViewsAdaptToTheHingeUntilTheUserPansOrZooms() {
        ui.runOnIdle {
            editor.add(listOf(Item("rectangle", Box(0f, 0f, 2_000f, 200f))))
            editor.fit()
        }
        val flat = ui.runOnIdle { editor.size }
        val before = ui.runOnIdle { editor.camera }
        val book = ui.runOnUiThread {
            FoldingFeature(
                ui.activity,
                size = 22,
                state = State.HALF_OPENED,
                orientation = Orientation.VERTICAL,
            )
        }
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(book)))
        ui.waitUntil(5_000) { editor.size.x < flat.x * .75f }
        val manual = ui.runOnIdle {
            assertTrue(editor.camera.zoom < before.zoom)
            assertTrue(editor.scene.visible.single().bounds in editor.view)
            editor.zoom(1.4f)
            editor.camera = editor.camera.copy(center = Pt(340f, 140f))
            editor.camera
        }
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(emptyList()))
        ui.waitUntil(5_000) { editor.size == flat }
        ui.runOnIdle { assertEquals(manual, editor.camera) }
    }

    @Test
    fun keyboardAndTouchEditingMoveAcrossCellsAndAddARow() {
        canvas().performKeyInput { pressKey(Key.R) }
        ui.runOnIdle {
            assertEquals(Tool.Rectangle, editor.tool)
            editor.insert(table(1, 2))
            editor.selectCell(editor.scene.visible.first())
        }
        canvas().performKeyInput { pressKey(Key.Enter) }
        fun field() = ui.onNode(hasSetTextAction())
        field().performTextReplacement("First")
        field().performKeyInput { pressKey(Key.Tab) }
        ui.onNodeWithText("Row 1, column 2").assertIsDisplayed()
        field().performTextReplacement("Second")
        button("Next cell").performClick()
        ui.onNodeWithText("Row 2, column 1").assertIsDisplayed()
        field().performTextReplacement("Third")
        field().performKeyInput { withKeyDown(Key.ShiftLeft) { pressKey(Key.Tab) } }
        ui.onNodeWithText("Second").assertIsDisplayed()
        ui.onNodeWithText("Done").performClick()
        ui.runOnIdle {
            val cells = editor.scene.visible.filter { it.cell != null }
            assertEquals(4, cells.size)
            assertEquals(
                listOf("First", "Second", "Third", null),
                cells.map { editor.scene.label(it.id)?.text },
            )
        }
        button("Add a column").performClick()
        ui.runOnIdle {
            assertEquals(6, editor.scene.visible.count { it.cell != null })
            assertEquals(2, editor.single?.col)
        }
        button("Undo").performClick()
        ui.runOnIdle { assertEquals(4, editor.scene.visible.count { it.cell != null }) }
    }

    @Test
    fun appRecreationAndSwitchingBoardsRestoreTheDocument() {
        ui.onNodeWithText("Flowchart").performClick()
        val first = ui.runOnIdle { editor.snapshot() }
        assertTrue(first.scene.visible.any { it.type == "arrow" })
        ui.runOnIdle { workspace.create() }
        ui.waitUntil(8_000) { !workspace.busy && editor.board.meta.id != first.meta.id }
        ui.runOnIdle { workspace.open(first.meta.id) }
        ui.waitUntil(8_000) { !workspace.busy && editor.board.meta.id == first.meta.id }
        ui.activityRule.scenario.recreate()
        ui.waitForIdle()
        canvas().assertIsDisplayed()
        ui.runOnIdle {
            val reopened = ViewModelProvider(ui.activity)[Workspace::class.java].editor.snapshot()
            assertEquals(first.meta, reopened.meta)
            assertEquals(first.scene.visible.ids(), reopened.scene.visible.ids())
            assertEquals(first.camera, reopened.camera)
        }
    }

    @Test
    fun pasteAndFormatTextLabelsWithOneUndoStep() {
        ui.runOnIdle {
            val clip = BoardClipboard(ui.activity, workspace) { fail("Unexpected image") }
            clip.pasteText("Ship\tTest\nWrite\tDraft")
            assertEquals(4, editor.scene.visible.count { it.cell != null })
            editor.formatText(TextChange.Upper)
            assertEquals(
                listOf("SHIP", "TEST", "WRITE", "DRAFT"),
                editor.textItems().map { it.text },
            )
            editor.undo()
            assertEquals(
                listOf("Ship", "Test", "Write", "Draft"),
                editor.textItems().map { it.text },
            )
            val scene = editor.scene
            clip.pasteText(scene.clipboardText())
            assertEquals(8, editor.scene.visible.count { it.cell != null })
            assertTrue(editor.selection.intersect(scene.visible.ids()).isEmpty())
        }
    }

    @Test
    fun openingAPictureAndABoardArchiveKeepsTheOriginals() {
        val source = ui.runOnIdle {
            editor.insert(note(Pt.Zero, "Start", measure = editor.measure))
            editor.snapshot()
        }
        val png = ByteArrayOutputStream()
        runBlocking { Export(source, Format.Png, scale = 1).writeTo(png, workspace) }
        val image = readDocument(png.toByteArray(), "Note.png", "image/png") as Import.Image
        ui.runOnIdle {
            workspace.importDocuments { accept ->
                accept(image)
                accept(image)
            }
        }
        ui.waitUntil(8_000) { !workspace.busy && workspace.images.isNotEmpty() }
        ui.runOnIdle {
            assertEquals(2, editor.scene.visible.count { it.type == "image" })
            assertEquals(1, editor.scene.files.size)
        }
        val archive = ByteArrayOutputStream()
        runBlocking { Export(editor.snapshot(), Format.All).writeTo(archive, workspace) }
        val originals = ui.runOnIdle {
            workspace.entries.filter { it.meta.trashedAt == null }.map { it.meta.id }
        }
        ui.runOnIdle {
            workspace.importDocuments { accept ->
                readArchive(archive.toByteArray().inputStream(), accept)
            }
        }
        ui.waitUntil(12_000) { !workspace.busy }
        ui.runOnIdle {
            val ids =
                workspace.entries.filter { it.meta.trashedAt == null }.map { it.meta.id }.toSet()
            assertEquals(originals.size * 2, ids.size)
            assertTrue(ids.containsAll(originals))
        }
    }

    @Test
    fun artworkExportsToEditablePicturesAndSlides() {
        val scene = ui.runOnIdle {
            val template = workspace.art.catalog.starters.first()
            workspace.useTemplate(template)
            editor.select(editor.scene.visible.ids())
            editor.addSlide()
            editor.clearSelection()
            editor.addSlide()
            editor.snapshot()
        }
        fun bytes(format: Format): ByteArray = runBlocking {
            val buffer = ByteArrayOutputStream()
            Export(scene, format, editable = true, scale = 1).writeTo(buffer, workspace)
            buffer.toByteArray()
        }
        for (format in listOf(Format.Drawing, Format.Svg, Format.Png)) {
            val imported =
                readDocument(bytes(format), "Board.${format.ext}", format.mime) as Import.Drawing
            assertEquals(scene.scene.visible.ids(), imported.board.scene.visible.ids())
        }
        assertTrue(bytes(Format.Pdf).take(5).toByteArray().decodeToString().startsWith("%PDF"))
        val context = workspace.getApplication<android.app.Application>()
        val attributes =
            PrintAttributes.Builder()
                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                .setResolution(PrintAttributes.Resolution("test", "Test", 300, 300))
                .setMinMargins(PrintAttributes.Margins(200, 200, 200, 200))
                .build()
        val pdf = java.io.File.createTempFile("print", ".pdf", context.cacheDir)
        try {
            val pages = arrayOf(PageRange(1, 1))
            val written =
                pdf.outputStream().use {
                    renderPrintPages(
                        context,
                        scene,
                        workspace.art,
                        attributes,
                        pages,
                        it,
                        CancellationSignal(),
                    )
                }
            assertArrayEquals(pages, written)
            PdfRenderer(ParcelFileDescriptor.open(pdf, ParcelFileDescriptor.MODE_READ_ONLY)).use {
                assertEquals(1, it.pageCount)
            }
        } finally {
            pdf.delete()
        }
        ZipInputStream(bytes(Format.Slides).inputStream()).use { input ->
            for (i in 1..2) {
                assertTrue(input.nextEntry.name.startsWith("$i - "))
                assertTrue(Embedded.isPng(input.readBytes()))
            }
            assertNull(input.nextEntry)
        }
    }
}
