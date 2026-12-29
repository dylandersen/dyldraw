package com.dyldraw

import android.content.ClipData
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.pdf.PdfRenderer
import android.os.CancellationSignal
import android.os.ParcelFileDescriptor
import android.os.SystemClock
import android.print.PageRange
import android.print.PrintAttributes
import android.view.Gravity
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import android.widget.FrameLayout
import android.widget.TextView
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.core.graphics.createBitmap
import androidx.lifecycle.ViewModelProvider
import androidx.test.espresso.Espresso.onView
import androidx.test.espresso.action.GeneralLocation
import androidx.test.espresso.action.GeneralSwipeAction
import androidx.test.espresso.action.Press
import androidx.test.espresso.action.Swipe
import androidx.test.espresso.matcher.ViewMatchers.withText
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
    @android.annotation.SuppressLint("ClickableViewAccessibility")
    fun platformDropLandsOnTheBoardAtTheCorrectZoomAcrossAHinge() {
        val feature = ui.runOnUiThread {
            FoldingFeature(
                ui.activity,
                size = 24,
                state = State.HALF_OPENED,
                orientation = Orientation.VERTICAL,
            )
        }
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(feature)))
        ui.waitUntil(5_000) {
            canvas().fetchSemanticsNode().boundsInWindow.left >= feature.bounds.right - 1f
        }
        val view = Camera(Pt(-155f, 92f), 1.75f)
        val value = "https://dyldraw.com"
        val source = ui.runOnIdle {
            editor.camera = view
            val text = TextView(ui.activity)
            text.text = "Drag test link"
            text.setOnTouchListener { v, event ->
                if (event.action == MotionEvent.ACTION_DOWN) {
                    v.startDragAndDrop(
                        ClipData.newPlainText("Link", value),
                        View.DragShadowBuilder(v),
                        null,
                        0,
                    )
                }
                true
            }
            val params =
                FrameLayout.LayoutParams(160, 120, Gravity.START or Gravity.CENTER_VERTICAL)
            params.leftMargin = 60
            ui.activity.addContentView(text, params)
            text
        }
        val rect = canvas().fetchSemanticsNode().boundsInWindow
        val target = rect.center + Offset(rect.width * .1f, -rect.height * .12f)
        try {
            onView(withText("Drag test link"))
                .perform(
                    GeneralSwipeAction(
                        Swipe.SLOW,
                        GeneralLocation.CENTER,
                        { floatArrayOf(target.x, target.y) },
                        Press.FINGER,
                    )
                )
            ui.waitUntil(5_000) { editor.scene.visible.any { it.link == value } }
            ui.runOnIdle {
                val placed = editor.scene.visible.single()
                val expected =
                    view.center + Pt(editor.size.x * .1f, -editor.size.y * .12f) / view.zoom
                assertEquals(
                    "Drop at $expected, found ${placed.rect.center}",
                    0f,
                    (placed.rect.center - expected).length,
                    3f,
                )
                assertEquals(view, editor.camera)
            }
        } finally {
            ui.runOnUiThread { (source.parent as android.view.ViewGroup).removeView(source) }
        }
    }

    @Test
    fun keyboardPanDoesNotLeaveMarksOrChangeToolsAndRightClickSelects() {
        val box = Item("rectangle", Box.around(Pt.Zero, 200f, 120f))
        ui.runOnIdle {
            editor.add(listOf(box), selectAfter = false)
            editor.pick(Tool.Pen)
            editor.camera = Camera()
        }
        canvas().performKeyInput { keyDown(Key.Spacebar) }
        canvas().performTouchInput { swipe(center, center + Offset(87f, 46f)) }
        canvas().performKeyInput { keyUp(Key.Spacebar) }
        ui.runOnIdle {
            assertFalse(editor.panHeld)
            assertEquals(Tool.Pen, editor.tool)
            assertTrue(editor.camera.center.x < 0)
            assertEquals(1, editor.scene.visible.size)
            editor.camera = Camera()
        }
        canvas().performMouseInput {
            moveTo(center)
            press(MouseButton.Secondary)
            release(MouseButton.Secondary)
        }
        ui.runOnIdle {
            assertEquals(Panel.Arrange, editor.panel)
            assertEquals(box.id, editor.single?.id)
            assertEquals(1, editor.scene.visible.size)
        }
    }

    @Test
    fun keyboardStyleAndCommandSearchLeaveTextAndLinksIntact() {
        val first = Item("rectangle", Box(-130f, -50f, -10f, 50f), style = Style(fill = "#ffec99"))
        val last = Item("diamond", Box(10f, -50f, 130f, 50f), link = "https://dyldraw.com")
        ui.runOnIdle {
            editor.add(listOf(first, last, labelFor(last, "Reviewed")))
            editor.select(setOf(first.id))
        }
        canvas().performKeyInput {
            withKeyDown(Key.CtrlLeft) { withKeyDown(Key.AltLeft) { pressKey(Key.C) } }
        }
        ui.runOnIdle {
            assertEquals(first.style, editor.copiedStyle)
            editor.select(setOf(last.id))
        }
        canvas().performKeyInput {
            withKeyDown(Key.CtrlLeft) { withKeyDown(Key.AltLeft) { pressKey(Key.V) } }
        }
        ui.runOnIdle {
            assertEquals(first.style, editor.single?.style)
            assertEquals(last.link, editor.single?.link)
            assertEquals("Reviewed", editor.scene.label(last.id)?.text)
        }
        canvas().performKeyInput { withKeyDown(Key.CtrlLeft) { pressKey(Key.Slash) } }
        val search = ui.onNode(hasSetTextAction())
        search.assertIsFocused().performTextReplacement("Send backward")
        search.performKeyInput { pressKey(Key.Enter) }
        ui.runOnIdle {
            assertNull(editor.panel)
            assertEquals(last.id, editor.scene.visible.first().id)
            assertEquals(first.id, editor.scene.visible.last().id)
        }
    }

    @Test
    fun dragBendEditHeadsAndUndoOnCanvas() {
        val anchor = Item("rectangle", Box.around(Pt(-114f, 0f), 48f, 48f))
        val end = Item("ellipse", Box.around(Pt(114f, 0f), 48f, 48f))
        val arrow = connector(anchor, end)
        ui.runOnIdle {
            editor.camera = Camera()
            editor.add(listOf(anchor, end, arrow, labelFor(arrow, "Status")))
            editor.select(setOf(arrow.id))
        }
        canvas().performTouchInput { swipe(center, center + Offset(0f, height * .14f)) }
        ui.runOnIdle {
            val edited = editor.scene.byId.getValue(arrow.id)
            assertEquals(3, edited.points.size)
            assertTrue(edited.points[1].y > 0f)
            assertEquals(edited.points[1].y, editor.scene.label(arrow.id)!!.rect.center.y, .1f)
        }
        button("Edit style").performClick()
        button("End · Diamond").performScrollTo().performClick()
        ui.runOnIdle {
            assertEquals("diamond", editor.single?.head(false))
            editor.panel = null
        }
        button("Undo").performClick()
        ui.runOnIdle { assertEquals("arrow", editor.scene.byId.getValue(arrow.id).head(false)) }
        button("Undo").performClick()
        ui.runOnIdle { assertEquals(arrow.points, editor.scene.byId.getValue(arrow.id).points) }
    }

    @Test
    fun stylusCanDrawThroughTheWelcomeArtWhileFingerInputPans() {
        val bounds = canvas().fetchSemanticsNode().boundsInWindow
        ui.runOnIdle {
            editor.penOnly = true
            editor.pick(Tool.Pen)
            val start = SystemClock.uptimeMillis()
            val stylus =
                MotionEvent.PointerProperties().apply {
                    id = 0
                    toolType = MotionEvent.TOOL_TYPE_STYLUS
                }
            fun sample(action: Int, elapsed: Long, dx: Float, force: Float) {
                val point =
                    MotionEvent.PointerCoords().apply {
                        x = bounds.left + bounds.width * dx
                        y = bounds.top + bounds.height * .29f
                        pressure = force
                    }
                val event =
                    MotionEvent.obtain(
                        start,
                        start + elapsed,
                        action,
                        1,
                        arrayOf(stylus),
                        arrayOf(point),
                        0,
                        0,
                        1f,
                        1f,
                        0,
                        0,
                        InputDevice.SOURCE_STYLUS,
                        0,
                    )
                try {
                    ui.activity.dispatchTouchEvent(event)
                } finally {
                    event.recycle()
                }
            }
            sample(MotionEvent.ACTION_DOWN, 0L, .35f, .25f)
            sample(MotionEvent.ACTION_MOVE, 16L, .5f, .9f)
            sample(MotionEvent.ACTION_UP, 32L, .65f, .5f)
        }
        val beforePan = ui.runOnIdle {
            val line = editor.scene.visible.single()
            assertEquals("freedraw", line.type)
            assertEquals(listOf(.25f, .9f, .5f), line.pressures)
            editor.camera
        }
        canvas().performTouchInput { swipe(center, center + Offset(100f, 30f)) }
        ui.runOnIdle {
            assertNotEquals(beforePan, editor.camera)
            assertEquals(1, editor.scene.visible.size)
        }
        button("Undo").performClick()
        ui.runOnIdle { assertTrue(editor.scene.visible.isEmpty()) }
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
    fun aFittedBoardStaysBetweenTheControlsWhenTheToolbarMoves() {
        ui.runOnIdle {
            editor.add(listOf(Item("rectangle", Box(0f, 0f, 240f, 2000f))), selectAfter = false)
            editor.pick(Tool.Select)
            editor.fit()
        }
        fun assertClear() {
            val canvas = canvas().fetchSemanticsNode().boundsInWindow
            val header = button("Rename board").fetchSemanticsNode().boundsInWindow
            val draw = button("Draw").fetchSemanticsNode().boundsInWindow
            val undo = button("Undo").fetchSemanticsNode().boundsInWindow
            ui.runOnIdle {
                val box = editor.scene.visible.single().bounds
                val density = canvas.height / editor.size.y
                val start = canvas.top + editor.camera.screen(box.start, editor.size).y * density
                val end = canvas.top + editor.camera.screen(box.end, editor.size).y * density
                assertTrue(start > header.bottom)
                assertTrue(end < undo.top)
                assertTrue(draw.bottom < start || draw.top > end)
            }
        }
        assertClear()
        val full = ui.runOnIdle { editor.size }
        if (full.x >= 840 && full.y >= 480) {
            button("Style").performClick()
            ui.waitUntil(5_000) { editor.size.x < full.x }
            assertClear()
            val manual = ui.runOnIdle {
                editor.zoom(1.2f)
                editor.camera
            }
            button("Close panel").performClick()
            ui.waitUntil(5_000) { editor.size == full }
            ui.runOnIdle { assertEquals(manual, editor.camera) }
        }
    }

    @Test
    fun returningToTheOriginalFitReplacesTheIntermediateZoomOnDisk() {
        val id = editor.board.meta.id
        val disk =
            BoardStore(ui.activity.filesDir.resolve("boards"), workspace.accounts.profile?.uid)
        val fitted = ui.runOnIdle {
            editor.add(listOf(Item("rectangle", Box(0f, 0f, 240f, 2000f))), selectAfter = false)
            editor.fit(maxZoom = 1f)
            workspace.flush()
            editor.camera
        }
        ui.waitUntil(5000) { disk.exists(id) && disk.read(id).fitZoomLimit == 1f }
        ui.runOnIdle { editor.camera = editor.camera.copy(zoom = 1f) }
        ui.waitUntil(5000) { disk.read(id).let { it.fitZoomLimit == null && it.camera.zoom == 1f } }
        ui.runOnIdle { editor.fit(maxZoom = 1f) }
        ui.waitUntil(5000) { disk.read(id).let { it.fitZoomLimit == 1f && it.camera == fitted } }
        // The zoom limit by itself can change while the camera stays put.
        ui.runOnIdle { editor.fit(maxZoom = 1.5f) }
        ui.waitUntil(5000) { disk.read(id).let { it.fitZoomLimit == 1.5f && it.camera == fitted } }
    }

    @Test
    fun reopenedBoardsFitTheCurrentPaneAndRestoreManualViews() {
        val flat = ui.runOnIdle {
            editor.add(listOf(Item("rectangle", Box(0f, 0f, 2_000f, 180f))), selectAfter = false)
            editor.fit(maxZoom = 1f)
            editor.snapshot()
        }
        val width = ui.runOnIdle { editor.size.x }
        val id = flat.meta.id
        fun closeBoard() {
            ui.runOnIdle { workspace.create() }
            ui.waitUntil(8_000) { !workspace.busy && editor.board.meta.id != id }
        }
        fun reopenBoard() {
            ui.runOnIdle { workspace.open(id) }
            ui.waitUntil(8_000) { !workspace.busy && editor.board.meta.id == id }
            ui.waitForIdle()
        }
        closeBoard()
        val book = ui.runOnUiThread {
            FoldingFeature(
                ui.activity,
                size = 22,
                state = State.HALF_OPENED,
                orientation = Orientation.VERTICAL,
            )
        }
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(book)))
        ui.waitUntil(5000) { editor.size.x < width * .75f }
        reopenBoard()
        ui.runOnIdle {
            assertEquals(1f, editor.snapshot().fitZoomLimit)
            assertTrue(editor.camera.zoom < flat.camera.zoom)
            assertTrue(editor.scene.visible.single().bounds in editor.view)
        }
        closeBoard()
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(emptyList()))
        ui.waitUntil(5000) { editor.size.x == width }
        reopenBoard()
        val manual = ui.runOnIdle {
            assertEquals(flat.camera, editor.camera)
            editor.zoom(2f)
            editor.camera = editor.camera.copy(center = Pt(-100f, 343f))
            assertNull(editor.snapshot().fitZoomLimit)
            editor.camera
        }
        closeBoard()
        reopenBoard()
        ui.runOnIdle {
            assertEquals(manual, editor.camera)
            editor.fit(editor.scene.visible.single().rect)
            assertNull(editor.snapshot().fitZoomLimit)
        }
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

    private fun stripedPicture(): Picture {
        val png = ByteArrayOutputStream()
        val source = createBitmap(240, 120)
        val colors = listOf(Color.RED, Color.GREEN, Color.BLUE, Color.MAGENTA)
        for (x in 0 until source.width) for (y in 0 until source.height) source.setPixel(
            x,
            y,
            colors[x / 60],
        )
        source.compress(Bitmap.CompressFormat.PNG, 100, png)
        source.recycle()
        return newPicture(png.toByteArray(), "image/png")
    }

    @Test
    fun croppingUsesTheWholeSourceAndKeepsAnUndoStepAcrossHinges() {
        val file = stripedPicture()
        val picture = Item("image", Box.around(Pt.Zero, 240f, 120f), fileId = file.id)
        ui.runOnIdle { editor.add(listOf(picture), files = mapOf(file.id to file)) }
        ui.waitUntil(5_000) { workspace.images.containsKey(file.id) }
        button("Crop image").performClick()
        button("Crop 1:1").performClick()
        val preview = button("Crop preview")
        ui.waitUntil(5_000) {
            ui.onAllNodesWithContentDescription("Crop preview").fetchSemanticsNodes().isNotEmpty()
        }
        preview.assert(
            SemanticsMatcher.expectValue(
                androidx.compose.ui.semantics.SemanticsProperties.StateDescription,
                "120 by 120 pixels",
            )
        )
        val feature = ui.runOnUiThread {
            FoldingFeature(
                ui.activity,
                size = 24,
                state = State.HALF_OPENED,
                orientation = Orientation.VERTICAL,
            )
        }
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(listOf(feature)))
        ui.waitUntil(5_000) {
            preview.fetchSemanticsNode().boundsInWindow.left >= feature.bounds.right - 1f
        }
        assertTrue(
            ui.onNodeWithText("Apply").fetchSemanticsNode().boundsInWindow.right <=
                feature.bounds.left + 1f
        )
        preview.performTouchInput { swipe(center, center + Offset(width * .12f, 0f)) }
        ui.onNodeWithText("Apply").performClick()
        ui.runOnIdle {
            val crop = editor.single!!.sourceCrop
            assertEquals(.5f, crop.width, .001f)
            assertTrue("Crop $crop should have moved to the right", crop.left > .25f)
            assertEquals(file, editor.scene.files[file.id])
            assertEquals(120f, editor.single!!.rect.width, .01f)
        }
        folds.overrideWindowLayoutInfo(TestWindowLayoutInfo(emptyList()))
        button("Edit style").performClick()
        ui.onNodeWithText("Flip horizontally").performClick()
        ui.runOnIdle {
            assertTrue(editor.single!!.flipX)
            editor.panel = null
        }
        button("Crop image").performClick()
        button("Reset crop").performClick()
        button("Cancel crop").performClick()
        ui.runOnIdle { assertNotEquals(fullImage, editor.single!!.sourceCrop) }
        button("Undo").performClick()
        button("Undo").performClick()
        ui.runOnIdle {
            val original = editor.scene.byId.getValue(picture.id)
            assertFalse(original.flipX)
            assertEquals(picture.rect, original.rect)
            assertEquals(fullImage, original.sourceCrop)
        }
    }

    @Test
    fun croppedAndFlippedPngAndSvgRenderTheSamePixelsAndRetainTheEditableSource() {
        val file = stripedPicture()
        val picture =
            Item("image", Box.around(Pt.Zero, 240f, 120f), fileId = file.id)
                .cropped(Box(.5f, 0f, 1f, 1f), file.naturalSize())
                .flip(true)
        val board = Board(scene = Scene(listOf(picture), mapOf(file.id to file)))
        for (format in listOf(Format.Png, Format.Svg)) {
            val bytes = ByteArrayOutputStream()
            runBlocking {
                Export(board, format, editable = true, scale = 1).writeTo(bytes, workspace)
            }
            val imported =
                readDocument(bytes.toByteArray(), "Crop.${format.ext}", format.mime)
                    as Import.Drawing
            val restored = imported.board.scene.visible.single()
            assertEquals(picture.sourceCrop, restored.sourceCrop)
            assertTrue(restored.flipX)
            assertEquals(file.dataUrl, imported.board.scene.files[file.id]?.dataUrl)
            val rendered =
                requireNotNull(decodePicture(newPicture(bytes.toByteArray(), format.mime)))
            fun at(x: Float) = rendered.getPixel((x * rendered.width).toInt(), rendered.height / 2)
            assertEquals("$format at the left", Color.MAGENTA, at(.33f))
            assertEquals("$format at the right", Color.BLUE, at(.67f))
            assertEquals("$format outside the crop", Color.WHITE, at(.89f))
            rendered.recycle()
        }
    }

    @Test
    fun plainExportsOmitThePixelsOutsideTheCrop() {
        val file = stripedPicture()
        val image =
            Item("image", Box.around(Pt.Zero, 240f, 120f), fileId = file.id)
                .cropped(Box(.5f, 0f, 1f, 1f), file.naturalSize())
                .flip(true)
        val board = Board(scene = Scene(listOf(image), mapOf(file.id to file)))
        fun output(format: Format) =
            ByteArrayOutputStream()
                .also { stream ->
                    runBlocking {
                        Export(board, format, editable = false, scale = 1)
                            .writeTo(stream, workspace)
                    }
                }
                .toByteArray()
        val svg = output(Format.Svg).decodeToString()
        assertNull(Embedded.readSvg(svg))
        assertFalse(file.dataUrl in svg)
        val href = svg.substringAfter("xlink:href=\"").substringBefore('"')
        val raster = requireNotNull(decodePicture(Picture("raster", "image/png", href)))
        assertEquals(120, raster.width)
        assertEquals(120, raster.height)
        assertEquals(Color.BLUE, raster.getPixel(3, 40))
        assertEquals(Color.MAGENTA, raster.getPixel(117, 40))
        raster.recycle()
        val pdf = output(Format.Pdf).toString(Charsets.ISO_8859_1)
        assertTrue(Regex("/Width\\s+120\\b").containsMatchIn(pdf))
        assertFalse(Regex("/Width\\s+240\\b").containsMatchIn(pdf))
        val png = output(Format.Png)
        assertNull(Embedded.readPng(png))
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
