package com.dyldraw.storage

import com.dyldraw.model.*
import java.io.*
import java.util.Base64
import java.util.zip.CRC32
import java.util.zip.DeflaterOutputStream
import java.util.zip.InflaterInputStream

const val MAX_DOCUMENT_BYTES = 32 * 1024 * 1024

fun InputStream.bounded(limit: Int = MAX_DOCUMENT_BYTES): ByteArray {
    val output = ByteArrayOutputStream()
    val buffer = ByteArray(16384)
    while (true) {
        val size = read(buffer)
        if (size < 0) break
        require(output.size() + size <= limit) { "This file is too large." }
        output.write(buffer, 0, size)
    }
    return output.toByteArray()
}

/** Matches the byte-string encoding in packages/excalidraw/data/encode.ts. */
object Embedded {
    private val latin = Charsets.ISO_8859_1
    private val keyword = SceneCodec.MIME + '\u0000'
    private val signature = byteArrayOf(-119, 80, 78, 71, 13, 10, 26, 10)

    private fun encode(document: String): ByteArray {
        val compressed = ByteArrayOutputStream()
        DeflaterOutputStream(compressed).use { it.write(document.toByteArray()) }
        val data =
            json(
                "version" to "1",
                "encoding" to "bstring",
                "compressed" to true,
                "encoded" to compressed.toByteArray().toString(latin),
            )
        return data.toString().toByteArray(latin)
    }

    private fun decode(payload: String): String {
        val doc = parseObject(payload)
        if (doc.string("type") == "excalidraw") return payload
        require(doc.string("encoding") == "bstring")
        val bytes = requireNotNull(doc.string("encoded")).toByteArray(latin)
        return if (doc.bool("compressed"))
            InflaterInputStream(bytes.inputStream()).use { it.bounded() }.toString(Charsets.UTF_8)
        else bytes.toString(Charsets.UTF_8)
    }

    fun svgMetadata(document: String): String {
        val data = Base64.getEncoder().encodeToString(encode(document))
        return "<metadata><!-- payload-type:${SceneCodec.MIME} --><!-- payload-version:2 -->" +
            "<!-- payload-start -->$data<!-- payload-end --></metadata>"
    }

    fun readSvg(svg: String): String? {
        if (!svg.contains("payload-type:${SceneCodec.MIME}")) return null
        val data =
            svg.substringAfter("<!-- payload-start -->")
                .substringBefore("<!-- payload-end -->")
                .trim()
        val charset = if (svg.contains("payload-version:2")) latin else Charsets.UTF_8
        return decode(Base64.getDecoder().decode(data).toString(charset))
    }

    fun isPng(bytes: ByteArray) =
        bytes.size >= 8 && signature.indices.all { bytes[it] == signature[it] }

    fun readPng(bytes: ByteArray): String? {
        if (!isPng(bytes)) return null
        val input = DataInputStream(bytes.inputStream())
        input.skipBytes(8)
        while (input.available() >= 12) {
            val length = input.readInt()
            val key = input.readInt()
            require(length in 0..input.available() - 4)
            if (key == 0x74455874) { // tEXt
                val value = ByteArray(length)
                input.readFully(value)
                val crc =
                    CRC32().apply {
                        update("tEXt".toByteArray())
                        update(value)
                    }
                require(input.readInt() == crc.value.toInt())
                val text = value.toString(latin)
                if (text.startsWith(keyword)) return decode(text.removePrefix(keyword))
            } else input.skipBytes(length + 4)
        }
        return null
    }

    fun embedPng(png: ByteArray, document: String): ByteArray {
        require(isPng(png) && png.size >= 20)
        val payload = keyword.toByteArray(latin) + encode(document)
        val stream = ByteArrayOutputStream(png.size + payload.size + 12)
        val crc =
            CRC32().apply {
                update("tEXt".toByteArray())
                update(payload)
            }
        DataOutputStream(stream).use { out ->
            out.write(png, 0, png.size - 12)
            out.writeInt(payload.size)
            out.writeBytes("tEXt")
            out.write(payload)
            out.writeInt(crc.value.toInt())
            out.write(png, png.size - 12, 12)
        }
        return stream.toByteArray()
    }
}
