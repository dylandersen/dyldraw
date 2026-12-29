package com.dyldraw

import android.app.Application
import android.util.Base64
import androidx.test.core.app.ApplicationProvider
import com.dyldraw.cloud.*
import com.dyldraw.model.*
import com.dyldraw.storage.Revision
import com.dyldraw.storage.newPicture
import com.google.firebase.firestore.Source
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.tasks.await
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

/** Connects only to the demo project selected by -Pdyldraw.emulators=true. */
class AccountSyncTest {
    @Test
    fun twoIndependentClientsSyncOfflineEditsImagesAndHistory() {
        assumeTrue(BuildConfig.EMULATORS)
        runBlocking {
            withTimeout(60_000) {
                val app = ApplicationProvider.getApplicationContext<Application>()
                val phone = Services.demo(app, newId())
                val tablet = Services.demo(app, newId())
                val email = "${newId()}@example.test"
                val password = newId()
                phone.email(email, password, create = true, name = "On phone")
                tablet.email(email, password, create = false, name = "")
                val uid = phone.auth.currentUser!!.uid
                assertEquals(uid, tablet.auth.currentUser!!.uid)
                val a = CloudStore(phone, uid)
                val b = CloudStore(tablet, uid)
                val pixels =
                    Base64.decode(
                        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/w8AAgMBApP+XQAAAABJRU5ErkJggg==",
                        Base64.DEFAULT,
                    )
                val photo = newPicture(pixels, "image/png")
                val box = Box(0f, 0f, 40f, 30f)
                val image = Item("image", box, fileId = photo.id)
                val shape = Item("rectangle", box, id = "from the web / ?#!❤️")
                val text = Item("text", box, text = "long label ".repeat(6000))
                val meta = Meta(name = "Branches", autoNamed = false, count = 3)
                val scene = Scene(ordered(listOf(image, shape, text)), mapOf(photo.id to photo))
                val first = a.sync(Board(meta, scene), Acknowledged())
                assertEquals(meta, b.watchBoards().first()[meta.id])
                val onTablet = b.readBoard(meta.id)
                assertEquals(photo.dataUrl, onTablet.scene.files[photo.id]?.dataUrl)
                assertEquals(text.text, onTablet.scene.byId[text.id]?.text)
                val ref =
                    tablet.db.document("users/$uid/boards/${meta.id}/elements/${docId(text.id)}")
                assertNotNull(ref.get(Source.SERVER).await().getBlob("z"))

                // Tablet still has its original copy while the phone deletes a shape.
                val edited =
                    first.copy(
                        meta = meta.copy(name = "In the forest"),
                        scene =
                            History()
                                .edit(
                                    first.scene,
                                    first.scene.items.filterNot { it.id == shape.id },
                                ),
                    )
                val onPhone = a.sync(edited, Acknowledged.of(first))
                val pinned =
                    onTablet.copy(
                        meta = meta.copy(pinned = true),
                        scene =
                            History()
                                .edit(onTablet.scene, onTablet.scene.items + Item("ellipse", box)),
                    )
                val result = b.sync(pinned, Acknowledged.of(onTablet))
                assertTrue(result.meta.pinned)
                assertEquals("In the forest", result.meta.name)
                assertTrue(result.scene.byId.getValue(shape.id).deleted)
                assertEquals(3, result.scene.visible.size)
                val records = a.watchElements(meta.id).first()
                val back = a.sync(onPhone, Acknowledged.of(onPhone), records)
                assertEquals(result.scene.visible.ids(), back.scene.visible.ids())

                val revision = Revision(now(), "Sketch", 3)
                a.saveRevision(first, revision)
                assertEquals(revision, b.history(meta.id).single())
                assertEquals(scene.visible.ids(), b.version(back, revision.at).scene.visible.ids())
                a.writeLibrary(mapOf(shape.id to listOf(shape)))
                assertEquals(shape.id, b.watchLibrary().first()[shape.id]?.single()?.id)
                b.writeLibrary(mapOf(shape.id to null))
                assertTrue(a.watchLibrary().first().isEmpty())

                val trashed = result.copy(meta = result.meta.copy(trashedAt = now()))
                b.sync(trashed, Acknowledged.of(result))
                b.delete(meta.id)
                assertTrue(a.watchBoards().first().isEmpty())
                val stale = runCatching { a.sync(back, Acknowledged.of(back)) }.exceptionOrNull()
                assertTrue(stale is RemovedBoard)
                tablet.auth.signOut()
                phone.auth.signOut()
            }
        }
    }
}
