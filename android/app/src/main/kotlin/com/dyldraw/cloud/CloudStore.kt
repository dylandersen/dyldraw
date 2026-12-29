package com.dyldraw.cloud

import com.dyldraw.model.*
import com.dyldraw.storage.*
import com.google.firebase.firestore.*
import com.google.firebase.storage.StorageMetadata
import com.google.gson.JsonObject
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.awaitClose
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.tasks.await

class RemovedBoard : Exception()

class LargeChange : Exception()

/** UI-independent adapter for excalidraw-app/workspace/cloud.ts. */
class CloudStore(val services: Services, val uid: String) {
    private val db = services.db
    private val user = db.collection("users").document(uid)
    private val boards = user.collection("boards")
    private val library = user.collection("library")

    private fun board(id: String) = boards.document(segment(id))

    private fun images(id: String) =
        services.storage.reference.child("users/$uid/files/${segment(id)}")

    fun presence(id: String) = board(id).collection("presence")

    fun watchBoards() =
        boards.confirmed().map { snapshot ->
            snapshot.documents.associate { it.id to header(it.id, it.data.orEmpty()) }
        }

    fun watchElements(id: String) =
        board(id)
            .collection("elements")
            .confirmed()
            .map { snapshot -> snapshot.documents.map(::element) }
            .flowOn(Dispatchers.Default)

    suspend fun readBoard(id: String): Board =
        withContext(Dispatchers.IO) {
            val ref = board(id)
            val data = ref.get(Source.SERVER).await().data ?: throw RemovedBoard()
            val items =
                ref.collection("elements").get(Source.SERVER).await().documents.map(::element)
            val ordered = mergeItems(emptyList(), items)
            val meta = header(id, data).copy(count = ordered.count { it.visible })
            pictures(Board(meta, Scene(ordered)))
        }

    private fun element(doc: DocumentSnapshot): Item {
        val id = elementId(doc.id)
        val stamp = doc.stamp()
        if (doc.getBoolean("x") == true) {
            return Item("rectangle", Box.around(Pt.Zero, 1f, 1f), id, stamp = stamp, deleted = true)
        }
        val data = doc.getString("d") ?: gunzip(requireNotNull(doc.getBlob("z")).toBytes())
        val item = SceneCodec.readItem(parseObject(data))
        require(item.id == id)
        return item.copy(stamp = stamp.copy(updated = item.stamp.updated))
    }

    private fun DocumentSnapshot.stamp() =
        Stamp(
            requireNotNull(getLong("v")).toInt(),
            requireNotNull(getLong("n")).toInt(),
            getTimestamp("t")?.toDate()?.time ?: 0L,
        )

    private data class Write(val item: Item, val fields: Map<String, Any>, val size: Int)

    private fun writeFor(item: Item, bindings: List<JsonObject>?): Write {
        val fields =
            mutableMapOf<String, Any>(
                "v" to item.stamp.version,
                "n" to item.stamp.nonce,
                "t" to FieldValue.serverTimestamp(),
            )
        if (item.deleted) {
            fields["x"] = true
            return Write(item, fields, 128)
        }
        val data = SceneCodec.item(item, bindings).toString()
        if (data.length > 60_000) {
            val bytes = gzip(data)
            if (bytes.size > 1_000_000) throw LargeChange()
            fields["z"] = Blob.fromBytes(bytes)
            return Write(item, fields, bytes.size)
        }
        fields["d"] = data
        return Write(item, fields, data.toByteArray().size)
    }

    /** Merge changes made while offline, then check each winning stamp again in the transaction. */
    suspend fun sync(local: Board, base: Acknowledged, received: List<Item>? = null): Board =
        withContext(Dispatchers.IO) {
            val id = local.meta.id
            val parent = board(id)
            val collection = parent.collection("elements")
            val remote = parent.get(Source.SERVER).await().data?.let { header(id, it) }
            if (remote == null && base.header != null) throw RemovedBoard()
            val items =
                received
                    ?: if (remote == null) emptyList()
                    else collection.get(Source.SERVER).await().documents.map(::element)
            val server = items.associateBy { it.id }
            var merged = mergeComplete(local, base, remote ?: local.meta, items)
            val changes =
                merged.scene.items.filter { e ->
                    server[e.id]?.stamp?.let { e.stamp.newerThan(it) } ?: true
                }
            val files =
                (changes.filter { it.visible }.fileIds() - items.filter { it.visible }.fileIds())
            for (file in files) {
                val picture = requireNotNull(local.scene.files[file])
                val meta =
                    StorageMetadata.Builder()
                        .setContentType(picture.mime)
                        .setCacheControl("private, max-age=31536000, immutable")
                        .build()
                images(file).putBytes(picture.bytes(), meta).await()
            }
            val bindings = SceneCodec.reverseBindings(merged.scene.items)
            var start = 0
            while (start < changes.size) {
                val writes = mutableListOf<Write>()
                var bytes = 0
                while (start < changes.size && writes.size < 200 && bytes < 3_000_000) {
                    val item = changes[start++]
                    val write = writeFor(item, bindings[item.id])
                    bytes += write.size
                    writes.add(write)
                }
                val peers =
                    db.runTransaction { txn ->
                            if (remote != null && !txn.get(parent).exists()) throw RemovedBoard()
                            val docs = writes.map {
                                txn.get(collection.document(docId(it.item.id)))
                            }
                            val newer = mutableListOf<Item>()
                            for ((i, write) in writes.withIndex()) {
                                val doc = docs[i]
                                if (!doc.exists() || write.item.stamp.newerThan(doc.stamp())) {
                                    txn.set(doc.reference, write.fields)
                                } else if (!write.item.stamp.matches(doc.stamp()))
                                    newer.add(element(doc))
                            }
                            newer
                        }
                        .await()
                if (peers.isNotEmpty()) {
                    merged =
                        merged.copy(
                            scene = merged.scene.copy(items = mergeItems(merged.scene.items, peers))
                        )
                }
            }
            if (remote != merged.meta || changes.isNotEmpty()) {
                val count = merged.scene.visible.size
                val confirmed =
                    db.runTransaction { txn ->
                            val latest = txn.get(parent).data?.let { header(id, it) }
                            if (latest == null && remote != null) throw RemovedBoard()
                            val next =
                                if (latest == null) merged.meta
                                else mergeHeader(local.meta, base.header, latest)
                            // Avoid replacing unrelated changes from other devices.
                            val header = next.copy(count = count)
                            val previous = latest?.fields()
                            val update =
                                header.fields().filter { (field, value) ->
                                    previous == null || previous[field] != value
                                }
                            if (update.isNotEmpty()) txn.set(parent, update, SetOptions.merge())
                            header
                        }
                        .await()
                merged = merged.copy(meta = confirmed)
            }
            pictures(merged)
        }

    private suspend fun pictures(board: Board): Board {
        val scene = board.scene
        val missing = scene.visible.fileIds() - scene.files.keys
        if (missing.isEmpty()) return board
        val files = scene.files.toMutableMap()
        for (id in missing) {
            val ref = images(id)
            val mime = ref.metadata.await().contentType ?: "image/png"
            val bytes = ref.getBytes(MAX_IMAGE_BYTES.toLong()).await()
            files[id] = newPicture(bytes, mime).copy(id = id)
        }
        return board.copy(scene = scene.copy(files = files))
    }

    suspend fun delete(id: String) {
        val ref = board(id)
        db.runTransaction { txn ->
                val current = txn.get(ref)
                if (current.exists()) {
                    check(current.getLong("trashedAt") != null) { "The board has been restored." }
                    txn.delete(ref)
                }
            }
            .await()
        user.collection("previews").document(id).delete().await()
        for (collection in listOf("presence", "versions", "elements")) {
            while (true) {
                val docs =
                    ref.collection(collection).limit(400).get(Source.SERVER).await().documents
                if (docs.isEmpty()) break
                db.runBatch { batch -> docs.forEach { batch.delete(it.reference) } }.await()
            }
        }
    }

    fun watchLibrary() =
        library
            .confirmed()
            .map { snapshot ->
                snapshot.documents
                    .mapNotNull { doc ->
                        val packed = doc.getBlob("z")?.toBytes() ?: return@mapNotNull null
                        val value = parseObject(gunzip(packed))
                        elementId(doc.id) to SceneCodec.readItems(value.array("elements"))
                    }
                    .toMap()
            }
            .flowOn(Dispatchers.Default)

    suspend fun writeLibrary(changed: Map<String, List<Item>?>) =
        withContext(Dispatchers.IO) {
            for ((id, items) in changed) {
                val data = items?.let {
                    val entry =
                        json(
                            "id" to id,
                            "created" to now(),
                            "status" to "unpublished",
                            "elements" to SceneCodec.elements(it),
                        )
                    val bytes = gzip(entry.toString())
                    if (bytes.size > 900_000) throw LargeChange()
                    Blob.fromBytes(bytes)
                }
                library
                    .document(docId(id))
                    .set(mapOf("z" to data, "t" to FieldValue.serverTimestamp()))
                    .await()
            }
        }

    suspend fun saveRevision(board: Board, revision: Revision) =
        withContext(Dispatchers.IO) {
            val data =
                gzip(
                    json(
                            "elements" to
                                SceneCodec.elements(board.scene.items.filterNot { it.deleted }),
                            "background" to board.meta.background,
                        )
                        .toString()
                )
            if (data.size > 1_000_000) throw LargeChange()
            board(board.meta.id)
                .collection("versions")
                .document(revision.at.toString())
                .set(
                    mapOf(
                        "at" to revision.at,
                        "label" to revision.label,
                        "count" to revision.count,
                        "device" to revision.device,
                        "z" to Blob.fromBytes(data),
                    )
                )
                .await()
        }

    suspend fun history(id: String): List<Revision> =
        board(id)
            .collection("versions")
            .orderBy("at", Query.Direction.DESCENDING)
            .limit(60)
            .get(Source.SERVER)
            .await()
            .documents
            .map { doc ->
                Revision(
                    requireNotNull(doc.getLong("at")),
                    doc.getString("label"),
                    doc.getLong("count")?.toInt() ?: 0,
                    doc.getString("device").orEmpty(),
                )
            }

    suspend fun version(current: Board, at: Long): Board =
        withContext(Dispatchers.IO) {
            val doc =
                board(current.meta.id)
                    .collection("versions")
                    .document(at.toString())
                    .get(Source.SERVER)
                    .await()
            val data = parseObject(gunzip(requireNotNull(doc.getBlob("z")).toBytes()))
            val scene = Scene(SceneCodec.readItems(data.array("elements")), current.scene.files)
            pictures(
                current.copy(
                    meta = current.meta.copy(background = data.string("background", "#ffffff")),
                    scene = scene,
                )
            )
        }

    suspend fun preview(id: String, data: String) {
        user
            .collection("previews")
            .document(segment(id))
            .set(mapOf("d" to data, "at" to now()))
            .await()
    }
}

fun segment(id: String) = id.also {
    require(
        it.isNotBlank() && it !in listOf(".", "..") && '/' !in it && it.toByteArray().size <= 1500
    )
}

fun Query.confirmed(): Flow<QuerySnapshot> = callbackFlow {
    val registration =
        addSnapshotListener(MetadataChanges.INCLUDE) { value, error ->
            if (error != null) close(error)
            else if (
                value != null && !value.metadata.isFromCache && !value.metadata.hasPendingWrites()
            )
                trySend(value)
        }
    awaitClose { registration.remove() }
}
    .conflate()
