package com.dyldraw

import android.app.Application
import androidx.test.core.app.ApplicationProvider
import androidx.test.platform.app.InstrumentationRegistry
import com.dyldraw.cloud.*
import com.dyldraw.model.*
import com.dyldraw.storage.Revision
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

/** Run with test-cloud-interop.sh. The web client provisions a disposable demo project fixture. */
class WebsiteContractTest {
    @Test
    fun exchangeBoardsVersionsLibraryRoomAndCopy() {
        val id = InstrumentationRegistry.getArguments().getString("dyldrawRun").orEmpty()
        assumeTrue(BuildConfig.EMULATORS && id.matches(Regex("[0-9a-f]{20}")))
        runBlocking {
            withTimeout(45_000) {
                val app = ApplicationProvider.getApplicationContext<Application>()
                val client = Services.demo(app, newId())
                client.email("$id@example.test", id, create = false, name = "")
                val cloud = CloudStore(client, client.auth.currentUser!!.uid)
                val board = cloud.readBoard(id)
                assertEquals("From the website", board.meta.name)
                assertEquals("#fff9db", board.meta.background)
                assertEquals("dots", board.meta.pattern)
                val shapeId = "web / ?#♥"
                val old = cloud.version(board, 10L)
                assertEquals("rectangle", old.scene.byId[shapeId]?.type)
                assertEquals("From the website", old.scene.byId["label"]?.text)
                assertEquals(shapeId, cloud.watchLibrary().first()["web"]?.single()?.id)

                // Even when both test devices connect, each receives and publishes its own copy.
                val key = "AAECAwQFBgcICQoLDA0ODw"
                val room = Room(client, requireNotNull(SharingLink.parse("room=$id,$key")))
                val source = room.load()
                assertEquals("From the website", source.byId["label"]?.text)
                val added = writing("New label", Pt.Zero).copy(id = "android-room")
                val roomReply = Scene(ordered(source.items.filterNot { it.id == added.id } + added))
                room.save(roomReply)
                val webCopy =
                    SharedFiles(client, requireNotNull(SharingLink.parse("json=d-$id,$key")))
                        .fetch()
                assertTrue(shapeId in webCopy.scene.visible.ids())
                val replyId = "d-${randomId()}"
                SharedFiles(client, requireNotNull(SharingLink.parse("json=$replyId,$key")))
                    .share(Board(scene = roomReply))

                val label =
                    writing("Android → website ".repeat(3000), Pt.Zero)
                        .copy(id = "android", custom = json("replyId" to replyId))
                val next =
                    History()
                        .edit(
                            board.scene,
                            board.scene.items.filterNot { it.id == shapeId || it.id == label.id } +
                                label,
                        )
                val reply =
                    cloud.sync(
                        board.copy(meta = board.meta.copy(pinned = true), scene = next),
                        Acknowledged.of(board),
                    )
                cloud.saveRevision(reply, Revision(20, "Android version", reply.scene.visible.size))
                cloud.writeLibrary(mapOf("android" to listOf(added)))
                client.auth.signOut()
            }
        }
    }
}
