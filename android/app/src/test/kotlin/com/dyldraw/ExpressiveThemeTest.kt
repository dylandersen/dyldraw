package com.dyldraw

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.luminance
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import com.dyldraw.editor.Tool
import com.dyldraw.ui.*
import org.junit.Assert.*
import org.junit.Test

class ExpressiveThemeTest {
    @Test
    fun textAndControlsRemainLegibleInBothThemes() {
        fun check(foreground: Color, background: Color, minimum: Float = 4.5f) {
            val light = maxOf(foreground.luminance(), background.luminance())
            val dark = minOf(foreground.luminance(), background.luminance())
            val ratio = (light + .05f) / (dark + .05f)
            assertTrue("$foreground on $background has contrast $ratio", ratio >= minimum)
        }
        for (scheme in listOf(daylight, midnight)) with(scheme) {
            for (paper in
                listOf(
                    background,
                    surface,
                    surfaceContainerLow,
                    surfaceContainer,
                    surfaceContainerHigh,
                    surfaceContainerHighest,
                )) {
                check(onSurface, paper)
                check(onSurfaceVariant, paper)
            }
            for (paper in listOf(background, surface, surfaceContainerLow)) {
                check(secondary, paper)
                check(outline, paper, 3f)
                check(error, paper)
            }
            for (starter in listOf("flowchart", "kanban", "mindmap", "phone")) {
                check(onSurface, templateSurface(starter))
            }
            check(onPrimary, primary)
            check(onPrimaryContainer, primaryContainer)
            check(onSecondaryContainer, secondaryContainer)
            check(onTertiaryContainer, tertiaryContainer)
            check(onErrorContainer, errorContainer)
            check(Color.White, if (scheme === daylight) desk else surfaceContainerHighest)
        }
    }

    @Test
    fun emphasisChangesWeightWithoutReflowingTheTypeScale() {
        val t = deskTypography(FontFamily.SansSerif)
        with(t) {
            for ((base, emphasis) in
                listOf(
                    displayLarge to displayLargeEmphasized,
                    displayMedium to displayMediumEmphasized,
                    displaySmall to displaySmallEmphasized,
                    headlineLarge to headlineLargeEmphasized,
                    headlineMedium to headlineMediumEmphasized,
                    headlineSmall to headlineSmallEmphasized,
                    titleLarge to titleLargeEmphasized,
                    titleMedium to titleMediumEmphasized,
                    labelLarge to labelLargeEmphasized,
                )) {
                assertEquals(base.fontSize, emphasis.fontSize)
                assertEquals(base.lineHeight, emphasis.lineHeight)
                assertTrue((base.fontWeight ?: FontWeight.Normal) < emphasis.fontWeight!!)
                assertEquals(FontFamily.SansSerif, emphasis.fontFamily)
            }
            assertEquals(57.sp, displayLargeEmphasized.fontSize)
            assertEquals(FontWeight.Black, displayLargeEmphasized.fontWeight)
            assertEquals(16.sp, bodyLarge.fontSize)
            assertEquals(24.sp, bodyLarge.lineHeight)
        }
    }

    @Test
    fun toolbarKeepsSelectionAndTheMoreButtonAtEveryWidth() {
        for (slots in 3..15) for (tool in Tool.entries) {
            val visible = visibleTools(slots, tool)
            assertEquals(Tool.Select, visible.first())
            assertEquals(1, visible.count { it == tool })
            assertEquals(visible.toSet().size, visible.size)
            val extra = 1 + (if (slots >= 14) 1 else 0) + (if (slots >= 15) 1 else 0)
            assertEquals(slots, visible.size + extra)
        }
        assertFalse(toolsAtTop(1180f, 700f, separated = true))
        assertFalse(toolsAtTop(1180f, 355f, separated = false))
        assertTrue(toolsAtTop(1180f, 700f, separated = false))
    }
}
