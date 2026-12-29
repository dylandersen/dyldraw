package com.dyldraw.cloud

import com.dyldraw.model.*
import com.dyldraw.storage.bounded
import com.dyldraw.storage.json
import com.dyldraw.storage.readMeta
import com.google.gson.JsonObject
import java.io.ByteArrayOutputStream
import java.net.URLDecoder
import java.net.URLEncoder
import java.util.zip.GZIPInputStream
import java.util.zip.GZIPOutputStream

/**
 * The last server-confirmed header and element versions. Camera state belongs only to the device.
 */
data class Acknowledged(val header: Meta? = null, val elements: Map<String, Stamp> = emptyMap()) {
    fun toJson() =
        json(
            "header" to header?.json(),
            "elements" to
                JsonObject().apply {
                    elements.forEach { (id, stamp) ->
                        add(id, listOf(stamp.version, stamp.nonce).jsonValue())
                    }
                },
        )

    fun matches(board: Board) =
        header == board.meta &&
            elements.size == board.scene.items.size &&
            board.scene.items.all { item -> elements[item.id]?.matches(item.stamp) == true }

    companion object {
        fun of(board: Board) =
            Acknowledged(board.meta, board.scene.items.associate { it.id to it.stamp })

        fun parse(value: JsonObject) =
            Acknowledged(
                value.obj("header")?.let(::readMeta),
                value
                    .obj("elements")
                    ?.entrySet()
                    ?.associate { (id, data) ->
                        val pair = data.asJsonArray
                        id to Stamp(pair[0].asInt, pair[1].asInt, 0L)
                    }
                    .orEmpty(),
            )
    }
}

fun mergeHeader(local: Meta, base: Meta?, server: Meta): Meta {
    require(local.id == server.id)
    // One field can be edited on a phone while a different field changes on a computer.
    val localName =
        if (base == null) local.updatedAt > server.updatedAt
        else local.name != base.name || local.autoNamed != base.autoNamed
    fun <T> resolve(get: (Meta) -> T): T =
        if (base != null && get(local) != get(base)) get(local) else get(server)
    return server.copy(
        name = if (localName) local.name else server.name,
        autoNamed = if (localName) local.autoNamed else server.autoNamed,
        pinned = resolve { it.pinned },
        trashedAt = resolve { it.trashedAt },
        background = resolve { it.background },
        pattern = resolve { it.pattern },
        updatedAt = maxOf(server.updatedAt, local.updatedAt),
    )
}

/**
 * Only call with a complete server snapshot. After 45 days the web client removes tombstones. An
 * unchanged item from an old local copy must not bring it back.
 */
fun mergeComplete(local: Board, base: Acknowledged, server: Meta, records: List<Item>): Board {
    val present = records.ids()
    val keep =
        local.scene.items.filter { item ->
            item.id in present || base.elements[item.id]?.matches(item.stamp) != true
        }
    val items =
        mergeItems(
            keep,
            records.map { record ->
                // The server only stores the stamp of a deletion. Retain local geometry for undo.
                val before = local.scene.byId[record.id]
                if (record.deleted && before != null)
                    before.copy(deleted = true, stamp = record.stamp)
                else record
            },
        )
    val scene = local.scene.copy(items = items)
    val meta = mergeHeader(local.meta, base.header, server).copy(count = scene.visible.size)
    return local.copy(meta = meta, scene = scene)
}

/** Firestore uses e- followed by the same encodeURIComponent spelling as the website. */
fun docId(id: String): String {
    val encoded =
        URLEncoder.encode(id, "UTF-8")
            .replace("+", "%20")
            .replace("%7E", "~")
            .replace("%21", "!")
            .replace("%27", "'")
            .replace("%28", "(")
            .replace("%29", ")")
    require(encoded.length in 1..1498)
    return "e-$encoded"
}

fun elementId(docId: String): String {
    require(docId.startsWith("e-"))
    return URLDecoder.decode(docId.drop(2), "UTF-8")
}

fun gzip(data: String): ByteArray =
    ByteArrayOutputStream()
        .also { out ->
            GZIPOutputStream(out).bufferedWriter().use { it.write(data) }
        }
        .toByteArray()

fun gunzip(data: ByteArray): String =
    GZIPInputStream(data.inputStream()).use { it.bounded().decodeToString() }

fun Meta.fields() =
    mapOf(
        "name" to name,
        "autoNamed" to autoNamed,
        "createdAt" to createdAt,
        "updatedAt" to updatedAt,
        "trashedAt" to trashedAt,
        "pinned" to pinned,
        "background" to background.takeUnless { it == "#ffffff" },
        "pattern" to pattern,
        "count" to count,
    )

fun header(id: String, data: Map<String, Any>): Meta {
    val objectValue = json("id" to id)
    for (field in
        listOf(
            "name",
            "autoNamed",
            "createdAt",
            "updatedAt",
            "trashedAt",
            "pinned",
            "background",
            "pattern",
            "count",
        )) {
        objectValue.add(field, data[field].jsonValue())
    }
    return readMeta(objectValue)
}
