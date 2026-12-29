package com.dyldraw.model

import com.google.gson.*

fun json(vararg fields: Pair<String, Any?>) =
    JsonObject().apply {
        for ((key, value) in fields) add(key, value.jsonValue())
    }

fun Any?.jsonValue(): JsonElement =
    when (this) {
        null -> JsonNull.INSTANCE
        is JsonElement -> this
        is String -> JsonPrimitive(this)
        is Number -> JsonPrimitive(this)
        is Boolean -> JsonPrimitive(this)
        is Pt -> listOf(x, y).jsonValue()
        is Iterable<*> -> JsonArray().also { a -> forEach { a.add(it.jsonValue()) } }
        else -> error("Unsupported JSON value: ${this.javaClass.simpleName}")
    }

fun JsonObject.updated(vararg fields: Pair<String, Any?>): JsonObject =
    deepCopy().apply {
        for ((key, value) in fields) add(key, value.jsonValue())
    }

fun JsonObject.obj(key: String) = get(key) as? JsonObject

fun JsonObject.array(key: String) = get(key) as? JsonArray ?: JsonArray()

fun JsonObject.string(key: String) = (get(key) as? JsonPrimitive)?.asString

fun JsonObject.string(key: String, default: String) = string(key) ?: default

fun JsonObject.bool(key: String) = (get(key) as? JsonPrimitive)?.asBoolean ?: false

fun JsonObject.long(key: String) = string(key)?.toLongOrNull()

fun JsonObject.int(key: String, default: Int) = string(key)?.toIntOrNull() ?: default

fun JsonObject.float(key: String, default: Float = 0f) =
    string(key)?.toFloatOrNull()?.takeIf { it.isFinite() } ?: default

fun parseObject(value: String): JsonObject = JsonParser.parseString(value).asJsonObject
