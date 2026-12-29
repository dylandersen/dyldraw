package com.dyldraw.cloud

import com.dyldraw.model.*
import com.dyldraw.storage.*
import com.google.firebase.storage.StorageReference
import com.google.gson.JsonObject
import java.io.*
import java.security.SecureRandom
import java.util.Base64
import java.util.zip.DeflaterOutputStream
import java.util.zip.InflaterInputStream
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlinx.coroutines.*
import kotlinx.coroutines.tasks.await

private val random = SecureRandom()

fun randomId() =
    ByteArray(10)
        .apply { random.nextBytes(this) }
        .joinToString("") {
            (it.toInt() and 255).toString(16).padStart(2, '0')
        }

class Encrypted(val data: ByteArray, val iv: ByteArray)

/**
 * Mirrors the site's Web Crypto API calls. The key lives only in the URL fragment and in memory.
 */
class SharingLink private constructor(val room: Boolean, val id: String, rawKey: ByteArray) {
    private val key = SecretKeySpec(rawKey, "AES")
    val url
        get() =
            "https://dyldraw.com/#${if (room) "room" else "json"}=$id," +
                Base64.getUrlEncoder().withoutPadding().encodeToString(key.encoded)

    val folder
        get() = if (room) "files/rooms/$id" else "files/shareLinks/$id"

    fun encrypt(input: ByteArray): Encrypted {
        val aes = Cipher.getInstance("AES/GCM/NoPadding")
        aes.init(Cipher.ENCRYPT_MODE, key)
        return Encrypted(aes.doFinal(input), aes.iv)
    }

    fun decrypt(packet: Encrypted): ByteArray {
        require(packet.iv.size == 12 && packet.data.size in 16..MAX_DOCUMENT_BYTES)
        val aes = Cipher.getInstance("AES/GCM/NoPadding")
        aes.init(Cipher.DECRYPT_MODE, key, GCMParameterSpec(128, packet.iv))
        return aes.doFinal(packet.data)
    }

    /** Versioned big-endian chunks in packages/excalidraw/data/encode.ts. */
    fun pack(value: ByteArray, meta: JsonObject? = null): ByteArray {
        val header = json("version" to 2, "compression" to "pako@1", "encryption" to "AES-GCM")
        val compressed = ByteArrayOutputStream()
        DeflaterOutputStream(compressed).use {
            it.write(chunks(meta.toString().toByteArray(), value))
        }
        val packet = encrypt(compressed.toByteArray())
        return chunks(header.toString().toByteArray(), packet.iv, packet.data)
    }

    fun unpack(data: ByteArray): Pair<ByteArray, JsonObject?> {
        val (info, iv, bytes) = split(data, 3)
        val header = parseObject(info.decodeToString())
        require(header.string("encryption") == "AES-GCM")
        val plain = decrypt(Encrypted(bytes, iv))
        val contents =
            when (header.string("compression")) {
                "pako@1" -> InflaterInputStream(plain.inputStream()).use { it.bounded() }
                null -> plain
                else -> error("Unknown compression")
            }
        val (metadata, value) = split(contents, 2)
        val json = metadata.decodeToString()
        return value to if (json == "null") null else parseObject(json)
    }

    companion object {
        fun create(room: Boolean) =
            SharingLink(
                room,
                (if (room) "" else "d-") + randomId(),
                ByteArray(16).apply { random.nextBytes(this) },
            )

        fun parse(fragment: String): SharingLink? {
            val match =
                Regex("""(room|json)=([a-zA-Z0-9_-]{1,128}),([a-zA-Z0-9_-]{22})""")
                    .matchEntire(fragment) ?: return null
            val (kind, id, raw) = match.destructured
            val room = kind == "room"
            if (room && !id.matches(Regex("[0-9a-f]{20}"))) return null
            val key = Base64.getUrlDecoder().decode(raw)
            return SharingLink(room, id, key)
        }

        private fun chunks(vararg values: ByteArray): ByteArray =
            ByteArrayOutputStream()
                .also { buffer ->
                    DataOutputStream(buffer).use { out ->
                        out.writeInt(1)
                        for (value in values) {
                            out.writeInt(value.size)
                            out.write(value)
                        }
                    }
                }
                .toByteArray()

        private fun split(data: ByteArray, count: Int): List<ByteArray> {
            val stream = DataInputStream(data.inputStream())
            require(stream.readInt() == 1)
            return List(count) {
                    val size = stream.readInt()
                    require(size in 0..stream.available())
                    ByteArray(size).also { stream.readFully(it) }
                }
                .also { require(stream.available() == 0) }
        }
    }
}

/**
 * The immutable scene and its pictures are separate encrypted objects, just as they are on the
 * site.
 */
class SharedFiles(private val services: Services, val link: SharingLink) {
    private val folder: StorageReference
        get() = services.storage.reference.child(link.folder)

    private fun file(id: String) = folder.child(segment(id).also { require(it != "scene") })

    private val sent = java.util.concurrent.ConcurrentHashMap.newKeySet<String>()

    suspend fun share(board: Board) =
        withContext(Dispatchers.IO) {
            check(!link.room)
            val doc =
                SceneCodec.encode(
                    board.copy(
                        scene = board.scene.copy(files = emptyMap(), appState = JsonObject())
                    )
                )
            val packed = link.pack(doc.toString().toByteArray())
            if (packed.size > MAX_IMAGE_BYTES) throw LargeChange()
            upload(board.scene)
            folder.child("scene").putBytes(packed).await()
        }

    suspend fun fetch(): Board =
        withContext(Dispatchers.IO) {
            check(!link.room)
            val packed = folder.child("scene").getBytes(MAX_IMAGE_BYTES.toLong()).await()
            val plain = link.unpack(packed).first
            val board = SceneCodec.decode(parseObject(plain.decodeToString()))
            board.copy(meta = board.meta.copy(id = "s-${link.id}"), scene = download(board.scene))
        }

    suspend fun upload(scene: Scene) =
        withContext(Dispatchers.IO) {
            for (id in scene.visible.fileIds() - sent) {
                val picture = requireNotNull(scene.files[id])
                val meta =
                    json(
                        "id" to id,
                        "mimeType" to picture.mime,
                        "created" to picture.created,
                        "lastRetrieved" to now(),
                    )
                val value = picture.dataUrl.toByteArray()
                if (value.size > 4 * 1024 * 1024) throw LargeChange()
                file(id).putBytes(link.pack(value, meta)).await()
                sent.add(id)
            }
        }

    suspend fun download(scene: Scene): Scene =
        withContext(Dispatchers.IO) {
            val missing = scene.visible.fileIds() - scene.files.keys
            if (missing.isEmpty()) return@withContext scene
            val files = scene.files.toMutableMap()
            for (id in missing) {
                val body = file(id).getBytes(MAX_IMAGE_BYTES.toLong()).await()
                val (value, meta) = link.unpack(body)
                val mime = requireNotNull(meta?.string("mimeType"))
                require(mime.startsWith("image/"))
                files[id] = Picture(id, mime, value.decodeToString(), meta.long("created") ?: now())
                sent.add(id)
            }
            scene.copy(files = files)
        }
}
