package com.dyldraw

import android.app.Application
import android.util.Base64
import androidx.test.core.app.ApplicationProvider
import com.dyldraw.cloud.*
import com.dyldraw.model.*
import com.dyldraw.storage.newPicture
import com.google.firebase.firestore.Source
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.produceIn
import kotlinx.coroutines.tasks.await
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class RoomTest {
    @Test
    fun guestSessionTransfersEncryptedSceneImagesPresenceAndMultipartChanges() {
        assumeTrue(BuildConfig.EMULATORS)
        runBlocking {
            withTimeout(60_000) {
                val app = ApplicationProvider.getApplicationContext<Application>()
                val one = Services.demo(app, newId())
                val two = Services.demo(app, newId())
                val link = SharingLink.create(true)
                val invite = SharingLink.parse(link.url.substringAfter("#"))!!
                val first = Room(one, link)
                val second = Room(two, invite)
                val photo =
                    newPicture(
                        Base64.decode(
                            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApP+XQAAAABJRU5ErkJggg==",
                            Base64.DEFAULT,
                        ),
                        "image/png",
                    )
                val image = Item("image", Box(0f, 0f, 90f, 100f), fileId = photo.id)
                val scene =
                    Scene(
                        ordered(listOf(image, writing("Two devices", Pt.Zero))),
                        mapOf(photo.id to photo),
                    )
                first.save(scene)
                val imported = second.load()
                assertEquals("Two devices", imported.title())
                assertEquals(photo.dataUrl, imported.files[photo.id]?.dataUrl)
                val doc = two.db.document("scenes/${link.id}").get(Source.SERVER).await()
                assertEquals(setOf("iv", "ciphertext", "sceneVersion"), doc.data!!.keys)
                val id = first.clientId
                val me = Peer(id, "Ada", Pt(61f, 90f), true, false, listOf(image.id), image.rect)
                val started = first.join(me)
                second.join(Peer(second.clientId, "Ari"))
                val remote = second.peers().first { it.isNotEmpty() }.single()
                assertEquals(me.copy(seen = remote.seen), remote)
                val long = Item("text", image.rect, text = "a".repeat(901_000))
                second.send(listOf(long))
                val received = first.changes(started).first().single()
                assertEquals(long.text, received.text)
                val firstEdit = writing("First", Pt(200f, 130f))
                val secondEdit = writing("Second", Pt(-50f, -50f))
                coroutineScope {
                    launch { first.save(scene.copy(items = ordered(scene.items + firstEdit))) }
                    launch {
                        second.save(imported.copy(items = ordered(imported.items + secondEdit)))
                    }
                }
                assertEquals(
                    scene.visible.ids() + firstEdit.id + secondEdit.id,
                    first.load().visible.ids(),
                )
                val watching = first.peers().produceIn(this)
                val before = withTimeout(5_000) { watching.receive() }
                assertEquals(second.clientId, before.single().id)
                second.leave()
                val remaining = withTimeout(5_000) { watching.receive() }
                assertTrue(remaining.isEmpty())
                watching.cancel()
                first.leave()

                val copy = SharingLink.create(false)
                SharedFiles(one, copy).share(Board(scene = scene))
                val reopened =
                    SharedFiles(two, SharingLink.parse(copy.url.substringAfter("#"))!!).fetch()
                assertEquals("s-${copy.id}", reopened.meta.id)
                assertEquals("Two devices", reopened.scene.title())
                assertEquals(photo.dataUrl, reopened.scene.files[photo.id]?.dataUrl)
            }
        }
    }
}
