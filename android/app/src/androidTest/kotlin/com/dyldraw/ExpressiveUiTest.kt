package com.dyldraw

import androidx.activity.ComponentActivity
import androidx.compose.foundation.layout.*
import androidx.compose.material3.Surface
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.compose.ui.unit.*
import androidx.lifecycle.ViewModelProvider
import com.dyldraw.editor.Tool
import com.dyldraw.model.*
import com.dyldraw.ui.*
import org.junit.Assert.*
import org.junit.Rule
import org.junit.Test

class ExpressiveUiTest {
    @get:Rule val ui = createAndroidComposeRule<ComponentActivity>()

    private fun board(): Workspace {
        val workspace = ui.runOnUiThread { ViewModelProvider(ui.activity)[Workspace::class.java] }
        ui.waitUntil(10_000) { workspace.ready && !workspace.busy }
        ui.runOnIdle { workspace.editor.pick(Tool.Pen) }
        return workspace
    }

    private fun button(label: String) = ui.onNodeWithContentDescription(label)

    @Test
    fun drawingToolsKeepFullTouchBoundsInsideNarrowPanes() {
        val ws = board()
        var width by mutableStateOf(186.dp)
        ui.setContent {
            DyldrawTheme(false) {
                Box(Modifier.width(width).testTag("pane")) {
                    Toolbar(ws.editor, {})
                }
            }
        }
        for (dp in listOf(186, 220, 280, 340, 352, 355, 384, 397, 401)) {
            ui.runOnIdle { width = dp.dp }
            val pane = ui.onNodeWithTag("pane").fetchSemanticsNode().boundsInRoot
            for (label in listOf("Select", "Draw", "Shapes, stamps and more")) {
                val control = button(label).assertIsDisplayed().assertHasClickAction()
                val bounds = control.fetchSemanticsNode().boundsInRoot
                val target = with(ui.density) { 48.dp.toPx() } - 1
                assertTrue(
                    "$dp dp clips $label to $bounds",
                    bounds.width >= target && bounds.height >= target,
                )
                assertTrue(bounds.left >= pane.left && bounds.right <= pane.right)
            }
        }
        button("Draw").assertIsSelected()
        button("Rectangle").performClick().assertIsSelected()
        ui.runOnIdle {
            width = 206.dp
            ws.editor.pick(Tool.Frame)
        }
        button("Frame").assertIsSelected().assertIsDisplayed()
        button("Shapes, stamps and more").assertIsDisplayed()
    }

    @Test
    fun shortenedNamesCanBeReadWithoutOpeningOrRenamingTheBoard() {
        var title by mutableStateOf("Monday design review with the mobile and web teams")
        var clicks = 0
        ui.setContent {
            DyldrawTheme(false) {
                Box(Modifier.width(128.dp).press("Rename board") { clicks++ }) {
                    BoardName(title, type.titleLargeEmphasized)
                }
            }
        }
        val longName = title
        ui.onNodeWithText(longName, useUnmergedTree = true).performTouchInput { longClick() }
        ui.waitUntil(3000) {
            ui.onAllNodesWithText(longName, useUnmergedTree = true).fetchSemanticsNodes().size == 2
        }
        ui.runOnIdle {
            assertEquals(0, clicks)
            title = "Notes"
        }
        ui.onNodeWithText("Notes").assertIsDisplayed()
        button("Rename board").performClick()
        ui.runOnIdle { assertEquals(1, clicks) }
    }

    @Test
    fun largeTextStacksChoicesAndPreservesSelections() {
        var scale by mutableFloatStateOf(1f)
        var index by mutableIntStateOf(1)
        var color by mutableStateOf(INK)
        ui.setContent {
            DeviceConfigurationOverride(DeviceConfigurationOverride.FontScale(scale)) {
                DyldrawTheme(dark = true) {
                    Column(Modifier.width(320.dp)) {
                        Choices(listOf("Fine", "Medium", "Bold", "Thick"), index) { index = it }
                        Swatches(inks + CLEAR, color) { color = it }
                    }
                }
            }
        }
        fun bounds(text: String) = ui.onNodeWithText(text).fetchSemanticsNode().boundsInRoot
        ui.onNodeWithText("Medium").assertIsSelected()
        assertTrue(bounds("Fine").right <= bounds("Medium").left)
        ui.runOnIdle { scale = 2f }
        assertTrue(bounds("Fine").bottom <= bounds("Medium").top)
        ui.onNodeWithText("Bold").performClick().assertIsSelected()
        ui.onNodeWithText("Medium").assertIsNotSelected()
        button("Blue").performClick().assertIsSelected()
        button("Black").assertIsNotSelected()
        ui.runOnIdle { scale = 1f }
        ui.onNodeWithText("Bold").assertIsSelected()
        button("Blue").assertIsSelected()
    }

    @Test
    fun welcomeActionsStayBetweenTheBoardNameAndDrawingTools() {
        val ws = board()
        var size by mutableStateOf(DpSize(375.dp, 720.dp))
        var scale by mutableFloatStateOf(1f)
        ui.setContent {
            DeviceConfigurationOverride(
                DeviceConfigurationOverride.ForcedSize(size) then
                    DeviceConfigurationOverride.FontScale(scale)
            ) {
                DyldrawTheme(false) {
                    Surface {
                        BoxWithConstraints(Modifier.fillMaxSize()) {
                            Welcome(ws, maxWidth.value, maxHeight.value, false)
                            Controls(ws, maxWidth.value, maxHeight.value, false) {}
                        }
                    }
                }
            }
        }
        for ((w, h, font) in
            listOf(
                Triple(375, 720, 1f),
                Triple(320, 568, 1f),
                Triple(360, 740, 2f),
                Triple(411, 840, 3.2f),
                Triple(740, 340, 1f),
                Triple(900, 680, 1f),
                Triple(1280, 720, 1f),
            )) {
            ui.runOnIdle {
                size = DpSize(w.dp, h.dp)
                scale = font
            }
            val top = button("Rename board").fetchSemanticsNode().boundsInRoot.bottom
            val bottom =
                button(if (h < 385) "Draw" else "Zoom to fit").fetchSemanticsNode().boundsInRoot.top
            val target =
                if (ws.accounts.services == null || ws.accounts.profile != null) "All boards"
                else "Sign in"
            for (label in listOf("All templates", target)) {
                val node =
                    ui.onNodeWithText(label)
                        .assertIsDisplayed()
                        .assertHasClickAction()
                        .fetchSemanticsNode()
                val bounds = node.boundsInRoot
                assertTrue(
                    "$w x $h, $font clips $label at $bounds between $top and $bottom",
                    bounds.top >= top && bounds.bottom <= bottom,
                )
                assertTrue(bounds.height >= node.size.height - 1)
            }
        }
    }
}
