package com.dyldraw.cloud

import com.dyldraw.model.*
import com.google.firebase.firestore.*
import com.google.gson.JsonObject
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.*
import kotlinx.coroutines.tasks.await

data class Peer(
    val id: String,
    val name: String,
    val point: Pt? = null,
    val pressed: Boolean = false,
    val laser: Boolean = false,
    val selected: List<String> = emptyList(),
    val view: Box? = null,
    val idle: Boolean = false,
    val follows: String? = null,
    val seen: Long = now(),
) {
    val button
        get() = if (pressed) "down" else "up"

    val tool
        get() = if (laser) "laser" else "pointer"

    val viewport
        get() = view?.let { listOf(it.left, it.top, it.right, it.bottom) }
}

interface Presence {
    val clientId: String

    fun peers(): Flow<List<Peer>>

    suspend fun publish(me: Peer)

    fun disconnect()
}

private fun List<*>.box(): Box? {
    val edge = mapNotNull { (it as? Number)?.toFloat()?.takeIf(Float::isFinite) }
    if (edge.size != 4 || edge[0] >= edge[2] || edge[1] >= edge[3]) return null
    return Box(edge[0], edge[1], edge[2], edge[3])
}

class AccountPresence(api: CloudStore, id: String) : Presence {
    override val clientId = randomId()
    private val collection = api.presence(id)
    private val client = collection.document(clientId)

    override fun peers() =
        collection
            .confirmed()
            .map { snapshot ->
                snapshot.documents
                    .filterNot { it.id == clientId }
                    .map { doc ->
                        val p = doc.get("pointer") as? Map<*, *>
                        val x = (p?.get("x") as? Number)?.toFloat()
                        val y = (p?.get("y") as? Number)?.toFloat()
                        Peer(
                            doc.id,
                            doc.getString("name").orEmpty().ifBlank {
                                doc.getString("device").orEmpty()
                            },
                            if (x != null && y != null) Pt(x, y) else null,
                            doc.getString("button") == "down",
                            p?.get("tool") == "laser",
                            (doc.get("selected") as? List<*>)?.filterIsInstance<String>().orEmpty(),
                            (doc.get("view") as? List<*>)?.box(),
                            doc.getBoolean("idle") == true,
                            seen = doc.getTimestamp("t")?.toDate()?.time ?: 0L,
                        )
                    }
            }
            .flowOn(Dispatchers.Default)

    override suspend fun publish(me: Peer) {
        client
            .set(
                mapOf(
                    "name" to me.name,
                    "device" to "Dyldraw on Android",
                    "button" to me.button,
                    "idle" to me.idle,
                    "pointer" to
                        me.point?.let { mapOf("x" to it.x, "y" to it.y, "tool" to me.tool) },
                    "selected" to me.selected,
                    "view" to me.viewport,
                    "t" to FieldValue.serverTimestamp(),
                )
            )
            .await()
    }

    override fun disconnect() {
        client.delete()
    }
}

fun SharingLink.signals(me: Peer, counter: Long): Map<String, Any> {
    val state = json("socketId" to me.id, "username" to me.name)
    val selected = JsonObject().apply { me.selected.forEach { addProperty(it, true) } }
    val point = me.point?.let { json("x" to it.x, "y" to it.y, "tool" to me.tool) }
    val messages =
        mapOf(
            "MOUSE_LOCATION" to
                state.updated(
                    "pointer" to point,
                    "button" to me.button,
                    "selectedElementIds" to selected,
                ),
            "IDLE_STATUS" to state.updated("userState" to if (me.idle) "idle" else "active"),
            "USER_VISIBLE_SCENE_BOUNDS" to state.updated("sceneBounds" to me.viewport),
        )
    return messages.mapValues { (type, payload) ->
        val sealed = encrypt(json("type" to type, "payload" to payload).toString().toByteArray())
        mapOf("n" to counter, "d" to Blob.fromBytes(sealed.data), "i" to Blob.fromBytes(sealed.iv))
    }
}

fun SharingLink.readPeer(doc: DocumentSnapshot): Peer {
    val signals = doc.get("s") as? Map<*, *>
    fun read(type: String): JsonObject? {
        val record = signals?.get(type) as? Map<*, *> ?: return null
        val data = (record["d"] as? Blob)?.toBytes() ?: return null
        val iv = (record["i"] as? Blob)?.toBytes() ?: return null
        val message = parseObject(decrypt(Encrypted(data, iv)).decodeToString())
        val payload = message.obj("payload")
        return payload?.takeIf { message.string("type") == type && it.string("socketId") == doc.id }
    }
    val location = read("MOUSE_LOCATION")
    val point = location?.obj("pointer")
    val idle = read("IDLE_STATUS")
    val view = read("USER_VISIBLE_SCENE_BOUNDS")
    return Peer(
        doc.id,
        (location?.string("username") ?: idle?.string("username")).orEmpty().take(64),
        point?.let { Pt(it.float("x"), it.float("y")) },
        location?.string("button") == "down",
        point?.string("tool") == "laser",
        location?.obj("selectedElementIds")?.keySet()?.toList().orEmpty(),
        view?.array("sceneBounds")?.map { it.asFloat }?.box(),
        idle != null && idle.string("userState") != "active",
        doc.getString("f"),
        doc.getTimestamp("t")?.toDate()?.time ?: 0L,
    )
}
