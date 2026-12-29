package com.dyldraw.cloud

import com.dyldraw.model.*
import com.google.firebase.Timestamp
import com.google.firebase.firestore.*
import com.google.gson.JsonParser
import java.io.ByteArrayOutputStream
import java.util.Date
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.tasks.await

private const val PART_BYTES = 900_000
private const val MAX_PARTS = 32
private const val MESSAGE_LIFETIME = 600_000

private fun expires() = Timestamp(Date(now() + 3_600_000))

/** The Firestore counterpart to RoomSocket, firebaseRooms and the encrypted scene snapshot. */
class Room(services: Services, val link: SharingLink) : Presence {
    init {
        require(link.room)
    }

    override val clientId = randomId()
    private val db = services.db
    private val room = db.collection("rooms").document(link.id)
    private val clients = room.collection("clients")
    private val messages = room.collection("messages")
    private val scene = db.collection("scenes").document(link.id)
    private val client = clients.document(clientId)
    private val sent = ArrayDeque<Pair<Long, DocumentReference>>()
    val files = SharedFiles(services, link)
    private var counter = 0L

    private fun read(doc: DocumentSnapshot): List<Item> {
        val data = requireNotNull(doc.getBlob("ciphertext")).toBytes()
        val iv = requireNotNull(doc.getBlob("iv")).toBytes()
        val plain = link.decrypt(Encrypted(data, iv))
        return SceneCodec.readItems(JsonParser.parseString(plain.decodeToString()).asJsonArray)
    }

    suspend fun load(): Scene =
        withContext(Dispatchers.IO) {
            val snapshot = scene.get(Source.SERVER).await()
            require(snapshot.exists()) { "No drawing in this room." }
            files.download(Scene(read(snapshot)))
        }

    suspend fun save(sceneToSave: Scene): List<Item> =
        withContext(Dispatchers.IO) {
            files.upload(sceneToSave)
            db.runTransaction { txn ->
                    val stored = txn.get(scene)
                    val previous = if (stored.exists()) read(stored) else emptyList()
                    val merged =
                        mergeItems(sceneToSave.items, previous).filter {
                            !it.deleted || it.stamp.updated > now() - 86_400_000
                        }
                    val packet = link.encrypt(SceneCodec.elements(merged).toString().toByteArray())
                    if (packet.data.size > 1_000_000) throw LargeChange()
                    txn.set(
                        scene,
                        mapOf(
                            "sceneVersion" to merged.sumOf { it.stamp.version.toLong() },
                            "iv" to Blob.fromBytes(packet.iv),
                            "ciphertext" to Blob.fromBytes(packet.data),
                        ),
                    )
                    merged
                }
                .await()
        }

    override suspend fun publish(me: Peer) {
        val signals = withContext(Dispatchers.Default) { link.signals(me, ++counter) }
        client
            .set(
                mapOf(
                    "f" to me.follows,
                    "s" to signals,
                    "t" to FieldValue.serverTimestamp(),
                    "x" to expires(),
                )
            )
            .await()
    }

    suspend fun join(me: Peer): Timestamp {
        publish(me)
        return requireNotNull(client.get(Source.SERVER).await().getTimestamp("t"))
    }

    override fun disconnect() {
        client.delete()
    }

    suspend fun leave() {
        client.delete().await()
    }

    override fun peers() =
        clients
            .confirmed()
            .map { snapshot ->
                snapshot.documents
                    .filterNot { it.id == clientId }
                    .mapNotNull { doc ->
                        // One stale client or a malformed signal shouldn't knock anyone else
                        // offline.
                        runCatching { link.readPeer(doc) }.getOrNull()
                    }
            }
            .flowOn(Dispatchers.Default)

    suspend fun send(items: List<Item>, init: Boolean = false, context: List<Item> = items) =
        withContext(Dispatchers.IO) {
            val bindings = SceneCodec.reverseBindings(context)
            val elements = items.map { SceneCodec.item(it, bindings[it.id]) }
            val json =
                json(
                    "type" to if (init) "SCENE_INIT" else "SCENE_UPDATE",
                    "payload" to json("elements" to elements),
                )
            val packet = link.encrypt(json.toString().toByteArray())
            val group = randomId()
            val count = (packet.data.size + PART_BYTES - 1) / PART_BYTES
            if (count > MAX_PARTS) throw LargeChange()
            for (i in 0 until count) {
                val part =
                    packet.data.copyOfRange(
                        i * PART_BYTES,
                        minOf(packet.data.size, (i + 1) * PART_BYTES),
                    )
                val reference =
                    messages
                        .add(
                            mapOf(
                                "c" to clientId,
                                "g" to group,
                                "p" to i,
                                "of" to count,
                                "d" to Blob.fromBytes(part),
                                "i" to Blob.fromBytes(packet.iv),
                                "t" to FieldValue.serverTimestamp(),
                                "x" to expires(),
                            )
                        )
                        .await()
                sent.addLast(now() to reference)
            }
            while (sent.isNotEmpty() && sent.first().first < now() - MESSAGE_LIFETIME) sent
                .removeFirst()
                .second
                .delete()
        }

    fun changes(since: Timestamp): Flow<List<Item>> = flow {
        val seen = mutableSetOf<String>()
        messages.whereGreaterThanOrEqualTo("t", since).confirmed().collect { snapshot ->
            val docs = snapshot.documents.filterNot { it.getString("c") == clientId }
            val groups = docs.groupBy { it.getString("g") }
            seen.retainAll(groups.keys)
            for ((id, group) in groups) {
                if (id == null || id in seen) continue
                val count = group.first().getLong("of")?.toInt() ?: continue
                if (count !in 1..MAX_PARTS || count != group.size) continue
                seen.add(id)
                val items = runCatching { decode(group) }.getOrNull() ?: continue
                emit(items)
            }
        }
    }
        .flowOn(Dispatchers.Default)

    private fun decode(group: List<DocumentSnapshot>): List<Item> {
        val output = ByteArrayOutputStream()
        val first = group.first()
        val iv = requireNotNull(first.getBlob("i"))
        for ((p, doc) in group.sortedBy { it.getLong("p") }.withIndex()) {
            require(
                doc.getLong("p") == p.toLong() &&
                    doc.getBlob("i") == iv &&
                    doc.getString("c") == first.getString("c")
            )
            val bytes = requireNotNull(doc.getBlob("d")).toBytes()
            require(bytes.size <= PART_BYTES)
            output.write(bytes)
        }
        val msg =
            parseObject(
                link.decrypt(Encrypted(output.toByteArray(), iv.toBytes())).decodeToString()
            )
        require(msg.string("type") in listOf("SCENE_INIT", "SCENE_UPDATE"))
        return SceneCodec.readItems(requireNotNull(msg.obj("payload")).array("elements"))
    }
}
