package com.dyldraw.storage

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.net.Uri
import android.os.PersistableBundle
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*

// Bound text IPC. Large selections remain available locally across activity recreation.
private const val MAX_CLIP_CHARACTERS = 200_000
private const val SELECTION_TOKEN = "com.dyldraw.selection"

class BoardClipboard(
    context: Context,
    private val ws: Workspace,
    private val openImage: (Uri) -> Unit,
) {
    private val system = context.getSystemService(ClipboardManager::class.java)
    private val e
        get() = ws.editor

    private fun put(text: String, token: String? = null): Boolean =
        try {
            require(text.length <= MAX_CLIP_CHARACTERS)
            val data = ClipData.newPlainText("Dyldraw", text)
            data.description.extras =
                PersistableBundle().apply {
                    putBoolean("android.content.extra.IS_SENSITIVE", true)
                    if (token != null) putString(SELECTION_TOKEN, token)
                }
            system.setPrimaryClip(data)
            true
        } catch (_: Exception) {
            false
        }

    fun copyText(text: String) {
        if (text.isBlank()) ws.say("There's no text to copy.")
        else if (!put(text)) ws.say("Couldn't copy that much text. Try a smaller selection.")
    }

    fun copy(cut: Boolean = false) {
        if (e.selection.isEmpty()) return
        e.copy()
        val clip = e.clipboard ?: return
        val large =
            clip.files.values.sumOf { it.dataUrl.length.toLong() } > MAX_CLIP_CHARACTERS ||
                clip.visible.size > 300 ||
                clip.visible.sumOf { it.points.size } > 6_000
        val text =
            when {
                large -> null
                e.single?.cell != null ->
                    clip.visible.firstOrNull { it.type == "text" }?.text.orEmpty()
                clip.visible.singleOrNull()?.type == "text" -> clip.visible.single().text
                else -> clip.clipboardText().takeIf { it.length <= MAX_CLIP_CHARACTERS }
            }
        if (!put(text ?: "Large Dyldraw selection", e.clipboardToken)) {
            ws.say("Couldn't put that selection on the clipboard.")
            return
        }
        if (text == null) ws.say("This selection can only be pasted inside Dyldraw.")
        if (cut && !e.readOnly) e.delete()
        e.panel = null
    }

    private fun clip() =
        try {
            system.primaryClip?.takeIf { it.itemCount > 0 }
        } catch (_: Exception) {
            null
        }

    private fun text(): String {
        val data = clip() ?: return ""
        if (
            data.description.extras?.getString(SELECTION_TOKEN) == e.clipboardToken &&
                e.clipboard != null
        )
            return e.clipboard!!.visible.filter { it.type == "text" }.joinToString("\n") { it.text }
        return data.getItemAt(0).text?.toString().orEmpty()
    }

    fun pasteNotes() = e.addNotes(text())

    fun pasteTable() {
        val value = text()
        val cells =
            if (value.isNotBlank()) clipboardTable(value, e.measure, explicit = true) else null
        if (cells == null) ws.say("Copy up to 1,000 cells or some comma-separated text first.")
        else e.insert(cells)
    }

    fun paste() {
        if (e.readOnly) return
        val data = clip()
        if (data == null) {
            ws.say("Copy a drawing, picture or text first.")
            return
        }
        val item = data.getItemAt(0)
        val token = data.description.extras?.getString(SELECTION_TOKEN)
        if (token != null && token == e.clipboardToken) {
            e.clipboard?.let {
                e.paste(it)
                return
            }
        }
        val value = item.text?.toString().orEmpty()
        if (value.isBlank() && item.uri?.scheme == "content") {
            openImage(item.uri)
            return
        }
        pasteText(value)
    }

    fun pasteText(value: String, dropAt: Pt? = null) {
        if (value.isBlank()) {
            ws.say("Copy a drawing, picture or text first.")
            return
        }
        if (value.length > MAX_CLIP_CHARACTERS) {
            ws.say("Paste a smaller selection or open a file.")
            return
        }
        try {
            val drawing = readClipboardScene(value)
            if (drawing != null) {
                e.paste(drawing, dropAt)
                return
            }
            val cells = clipboardTable(value, e.measure)
            val target = e.single
            when {
                cells != null -> e.insert(cells, dropAt = dropAt)
                target?.cell != null && dropAt == null -> e.setLabel(target, value)
                else -> {
                    val link =
                        value.trim().takeIf {
                            it.length <= 4096 &&
                                it.none(Char::isWhitespace) &&
                                (it.startsWith("https://") || it.startsWith("http://"))
                        }
                    val item = writing(value, e.camera.center, e.style, e.measure).copy(link = link)
                    e.insert(listOf(item), dropAt = dropAt)
                }
            }
        } catch (_: RuntimeException) {
            ws.say("Couldn't read that selection. Copy it again or open a drawing.")
        }
    }
}
