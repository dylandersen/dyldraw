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

class SignedInEditorTest {
    @get:Rule val ui = createAndroidComposeRule<MainActivity>()

    @Test
    fun emailAccountIsIsolatedAndUpdatesWhileDrawing() {
        assumeTrue(BuildConfig.EMULATORS)
        val app = ApplicationProvider.getApplicationContext<Application>()
        val ws = ui.runOnUiThread { ViewModelProvider(ui.activity)[Workspace::class.java] }
        ui.waitUntil(10_000) { ws.ready && !ws.busy }
        val e = ws.editor
        ui.runOnIdle { ws.create() }
        ui.waitUntil(8_000) { !ws.busy && e.scene.items.isEmpty() }
        val login = "${newId()}@example.test"
        val password = newId()
        val previous = ui.runOnIdle {
            e.add(listOf(writing("Only on this phone", Pt.Zero)), selectAfter = false)
            e.board.meta.id
        }
        ui.onNodeWithContentDescription("Sign in").performClick()
        ui.onNodeWithText("Create account").performClick()
        val fields = ui.onAllNodes(hasSetTextAction())
        fields[0].performTextReplacement("Jules")
        fields[1].performTextReplacement(login)
        fields[2].performTextReplacement(password)
        ui.onAllNodesWithText("Create account").onLast().performScrollTo().performClick()
        ui.waitUntil(20_000) { ws.sync != null && !ws.busy && ws.ready }
        val id = ui.runOnIdle {
            assertTrue(ws.entries.none { it.meta.id == previous })
            assertTrue(ws.guestCount >= 1)
            assertEquals("Jules", e.defaultAuthor.name)
            e.add(listOf(writing("Created on Android", Pt.Zero)))
            e.board.meta.id
        }
        val peer = Services.demo(app, newId())
        val cloud = runBlocking {
            peer.email(login, password, false, "")
            CloudStore(peer, peer.auth.currentUser!!.uid)
        }
        runBlocking {
            withTimeout(20_000) { cloud.watchBoards().first { id in it } }
            val initial = cloud.readBoard(id)
            assertEquals("Created on Android", initial.scene.title())
            val remote =
                initial.copy(
                    scene =
                        History()
                            .edit(
                                initial.scene,
                                initial.scene.items + writing("Peer", Pt(200f, 0f)),
                            )
                )
            cloud.sync(remote, Acknowledged.of(initial))
        }
        ui.waitUntil(12_000) { e.scene.visible.any { it.text == "Peer" } }
        ui.runOnIdle {
            e.undo()
            assertEquals("Peer", e.scene.visible.single().text)
        }
        runBlocking {
            withTimeout(20_000) {
                cloud.watchElements(id).first { elements -> elements.count { it.visible } == 1 }
            }
        }
        ui.runOnIdle { ws.accounts.signOut() }
        ui.waitUntil(10_000) {
            ws.sync == null && ws.ready && !ws.busy && e.board.meta.id == previous
        }
        ui.runOnIdle {
            assertEquals("Only on this phone", e.scene.title())
            assertTrue(ws.entries.none { it.meta.id == id })
        }
        peer.auth.signOut()
    }
}
