package com.dyldraw

import android.app.Application
import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.v2.createAndroidComposeRule
import androidx.lifecycle.ViewModelProvider
import androidx.test.core.app.ApplicationProvider
import com.dyldraw.cloud.*
import com.dyldraw.model.*
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Rule
import org.junit.Test

class LiveEditorTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    @Test
    fun hostJoinFollowAndLeaveKeepEachDrawingSeparate() {
        assumeTrue(BuildConfig.EMULATORS)
        val app = ApplicationProvider.getApplicationContext<Application>()
        val ws = ui.runOnUiThread { ViewModelProvider(ui.activity)[Workspace::class.java] }
        ui.waitUntil(10_000) { ws.ready && !ws.busy }
        val editor = ws.editor
        val sharing = ws.sharing
        fun blank() {
            ui.runOnIdle { ws.create() }
            ui.waitUntil(10_000) { !ws.busy && editor.scene.items.isEmpty() }
        }
        blank()
        val firstId = ui.runOnIdle {
            editor.add(listOf(writing("Here", Pt.Zero)), selectAfter = false)
            editor.board.meta.id
        }
        ui.onNodeWithContentDescription("Share").performClick()
        ui.onNodeWithText("Start a live session").performScrollTo().performClick()
        ui.waitUntil(15_000) { sharing.connected && sharing.invitation != null }
        ui.onNodeWithContentDescription("Show QR code").performScrollTo().performClick()
        ui.onNodeWithContentDescription("QR code for this link")
            .performScrollTo()
            .assertIsDisplayed()
        val link = ui.runOnIdle { sharing.invitation!! }
        val guest =
            Room(Services.demo(app, newId()), SharingLink.parse(link.url.substringAfter("#"))!!)
        val viewport = Box(450f, 80f, 980f, 710f)
        val since = runBlocking {
            withTimeout(15_000) {
                assertEquals("Here", guest.load().title())
                guest.join(Peer(guest.clientId, "Partner", view = viewport))
            }
        }
        ui.waitUntil(10_000) { sharing.peers.any { it.name == "Partner" } }
        ui.onNodeWithText("Partner").performScrollTo().performClick()
        ui.runOnIdle {
            assertEquals(viewport.center, editor.camera.center)
            assertEquals(guest.clientId, sharing.following)
            editor.add(listOf(writing("In both", Pt(120f, 60f))), selectAfter = false)
        }
        runBlocking {
            withTimeout(15_000) {
                guest.changes(since).first { it.any { obj -> obj.text == "In both" } }
                guest.send(listOf(writing("From guest", Pt(400f, 40f))))
            }
        }
        ui.waitUntil(10_000) { editor.scene.visible.any { it.text == "From guest" } }
        ui.onNodeWithContentDescription("Share").performClick()
        ui.onNodeWithText("Leave session").performScrollTo().performClick()
        ui.runOnIdle {
            assertNull(sharing.invitation)
            assertEquals(firstId, editor.board.meta.id)
            assertTrue(editor.scene.visible.any { it.text == "From guest" })
        }
        blank()
        val own = ui.runOnIdle {
            editor.add(listOf(writing("Personal notes", Pt.Zero)), selectAfter = false)
            ws.followLink(link.url)
            editor.board.meta.id
        }
        ui.onNodeWithText("Join").performClick()
        ui.waitUntil(15_000) {
            sharing.connected && sharing.invitation != null && editor.board.meta.id != own
        }
        ui.runOnIdle {
            assertEquals("r-${link.id}", editor.board.meta.id)
            assertTrue(editor.scene.visible.none { it.text == "Personal notes" })
            assertTrue(ws.entries.any { it.meta.id == own })
            sharing.leave()
            ws.open(own)
        }
        ui.waitUntil(8_000) { !ws.busy && editor.board.meta.id == own }
        ui.runOnIdle { assertEquals("Personal notes", editor.scene.title()) }
        runBlocking { guest.leave() }
    }
}
