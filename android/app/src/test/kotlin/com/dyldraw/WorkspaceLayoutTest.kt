package com.dyldraw

import com.dyldraw.model.Box
import com.dyldraw.ui.*
import org.junit.Assert.*
import org.junit.Test

class WorkspaceLayoutTest {
    @Test
    fun compactAndShortWindowsKeepTheFullCanvas() {
        for ((w, h) in listOf(360f to 780f, 910f to 410f, 599f to 920f)) {
            val result = workspaceLayout(w, h, null, panel = true)
            assertEquals(Posture.Compact, result.posture)
            assertEquals(Box(0f, 0f, w, h), result.canvas)
            assertNull(result.support)
        }
    }

    @Test
    fun tabletOnlyReservesPanelWidthWhileOpen() {
        assertEquals(Posture.Medium, workspaceLayout(600f, 700f, null, true).posture)
        assertNull(workspaceLayout(839f, 700f, null, true).support)
        for (width in listOf(840f, 1060f, 1440f)) {
            val empty = workspaceLayout(width, 600f, null, false)
            val open = workspaceLayout(width, 600f, null, true)
            assertEquals(Posture.Expanded, empty.posture)
            assertEquals(width, empty.canvas.width)
            val side = open.support!!
            assertEquals(side.left, open.canvas.right)
            assertEquals(width, side.right)
            assertTrue(side.width in 304f..384f)
        }
    }

    @Test
    fun foldSeparatesCanvasAndToolsIncludingZeroWidthCreases() {
        for (gap in listOf(0f, 24f)) for (panel in listOf(true, false)) {
            val book = workspaceLayout(830f, 720f, Hinge(true, 402f, 402f + gap), panel)
            assertEquals(Posture.Book, book.posture)
            assertEquals(Box(402f + gap, 0f, 830f, 720f), book.canvas)
            assertEquals(Box(0f, 0f, 402f, 720f), book.support)
            val tabletop = workspaceLayout(720f, 815f, Hinge(false, 380f, 380f + gap), panel)
            assertEquals(Posture.Tabletop, tabletop.posture)
            assertEquals(Box(0f, 0f, 720f, 380f), tabletop.canvas)
            assertEquals(Box(0f, 380f + gap, 720f, 815f), tabletop.support)
        }
    }

    @Test
    fun staleAndOutOfWindowFoldsDoNotStealSpace() {
        val flat = workspaceLayout(840f, 600f, null, true)
        assertEquals(flat, workspaceLayout(840f, 600f, Hinge(true, -12f, 0f), true))
        assertEquals(flat, workspaceLayout(840f, 600f, Hinge(false, 600f, 610f), true))
    }
}
