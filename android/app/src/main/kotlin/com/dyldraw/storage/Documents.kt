package com.dyldraw.storage

import android.content.ClipData
import android.content.Intent
import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts.*
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.core.net.toUri
import androidx.lifecycle.lifecycleScope
import com.dyldraw.Workspace
import com.dyldraw.editor.Panel
import com.dyldraw.model.*
import java.io.File
import kotlin.math.min
import kotlinx.coroutines.*

sealed interface Import {
    data class Drawing(val board: Board) : Import

    data class Image(val picture: Picture, val width: Float, val height: Float) : Import

    data class Library(val items: Map<String, List<Item>>) : Import
}

fun readDocument(bytes: ByteArray, name: String, mime: String?, asImage: Boolean = false): Import {
    val title = name.substringBeforeLast('.').ifBlank { null }
    val svg =
        name.endsWith(".svg", true) ||
            mime == "image/svg+xml" ||
            bytes
                .copyOfRange(0, min(512, bytes.size))
                .toString(Charsets.UTF_8)
                .contains("<svg", true)
    val png = Embedded.isPng(bytes)
    if (!asImage) {
        val data =
            when {
                png -> Embedded.readPng(bytes)
                svg -> Embedded.readSvg(bytes.toString(Charsets.UTF_8))
                mime?.startsWith("image/") == true -> null
                else ->
                    bytes.toString(Charsets.UTF_8).trimStart('\uFEFF').trim().takeIf {
                        it.startsWith("{")
                    }
            }
        if (data != null) {
            val doc = parseObject(data)
            if (doc.string("type") == "excalidrawlib") {
                val items = doc.array(if (doc.has("libraryItems")) "libraryItems" else "library")
                return Import.Library(
                    items.associate { entry ->
                        if (entry.isJsonArray) newId() to SceneCodec.readItems(entry.asJsonArray)
                        else
                            entry.asJsonObject.let { obj ->
                                (obj.string("id") ?: newId()) to
                                    SceneCodec.readItems(obj.array("elements"))
                            }
                    }
                )
            }
            return Import.Drawing(SceneCodec.decode(doc, title))
        }
    }
    val type =
        when {
            png -> "image/png"
            svg -> "image/svg+xml"
            bytes.size > 2 && bytes[0] == (-1).toByte() && bytes[1] == (-40).toByte() ->
                "image/jpeg"
            mime?.startsWith("image/") == true -> mime
            else -> throw IllegalArgumentException("Choose a drawing or a picture.")
        }
    val picture = newPicture(bytes, type)
    val bitmap = requireNotNull(decodePicture(picture, 1360))
    val scale = min(1f, 680f / maxOf(bitmap.width, bitmap.height))
    return Import.Image(picture, bitmap.width * scale, bitmap.height * scale).also {
        bitmap.recycle()
    }
}

class Documents(private val activity: ComponentActivity, private val ws: Workspace) {
    private val editor
        get() = ws.editor

    val clipboard = BoardClipboard(activity, ws) { read(listOf(it), asImage = true) }
    private val open = activity.registerForActivityResult(OpenMultipleDocuments()) { read(it) }
    private val image =
        activity.registerForActivityResult(OpenMultipleDocuments()) { read(it, asImage = true) }
    private val create =
        activity.registerForActivityResult(StartActivityForResult()) { result ->
            val job = ws.pendingExport
            ws.pendingExport = null
            val uri = result.data?.data
            if (result.resultCode == android.app.Activity.RESULT_OK && job != null && uri != null) {
                work("Couldn't write that file. Choose another folder.") {
                    withContext(Dispatchers.IO) {
                        checkNotNull(activity.contentResolver.openOutputStream(uri, "wt")).use {
                            job.writeTo(it, ws)
                        }
                    }
                    ws.say("Exported ${job.filename}")
                }
            }
        }

    private fun work(error: String, action: suspend () -> Unit) {
        activity.lifecycleScope.launch {
            try {
                action()
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.w("Dyldraw", "Document operation failed", e)
                ws.say(error)
            }
        }
    }

    fun openFile() {
        editor.panel = null
        open.launch(arrayOf("*/*"))
    }

    fun openImage() {
        editor.panel = null
        image.launch(arrayOf("image/*"))
    }

    fun accept(intent: Intent) {
        when (intent.action) {
            Intent.ACTION_VIEW ->
                intent.data?.let {
                    if (it.scheme == "https") ws.followLink(it.toString()) else read(listOf(it))
                }
            Intent.ACTION_SEND_MULTIPLE -> {
                val files =
                    IntentCompat.getParcelableArrayListExtra(
                            intent,
                            Intent.EXTRA_STREAM,
                            Uri::class.java,
                        )
                        .orEmpty()
                if (files.isNotEmpty()) confirmImport(files)
            }
            Intent.ACTION_SEND -> {
                val uri =
                    IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java)
                if (uri != null) confirmImport(listOf(uri))
                else
                    intent.getStringExtra(Intent.EXTRA_TEXT)?.let { text ->
                        if (text.toUri().host == "dyldraw.com") ws.followLink(text)
                        else
                            editor.confirm =
                                com.dyldraw.editor.Confirm(
                                    "Add to this board?",
                                    text.take(180),
                                    "Add",
                                ) {
                                    clipboard.pasteText(text)
                                }
                    }
            }
        }
    }

    private fun confirmImport(files: List<Uri>) {
        editor.confirm =
            com.dyldraw.editor.Confirm(
                "Open shared files?",
                "Drawings open as new boards. Pictures go on the current board.",
                "Open",
            ) {
                read(files)
            }
    }

    fun drop(event: android.view.DragEvent, at: Pt): Boolean {
        val data = event.clipData ?: return false
        if (
            editor.readOnly ||
                editor.presenting != null ||
                !ws.ready ||
                ws.busy ||
                data.itemCount !in 1..500
        )
            return false
        val parts = List(data.itemCount, data::getItemAt)
        val files = parts.mapNotNull { it.uri?.takeIf { uri -> uri.scheme == "content" } }
        if (files.isEmpty()) {
            val text =
                parts
                    .mapNotNull { item ->
                        item.text?.toString()
                            ?: item.uri?.takeIf { it.scheme in setOf("http", "https") }?.toString()
                    }
                    .joinToString("\n")
            if (text.isBlank()) return false
            clipboard.pasteText(text, at)
            return true
        }
        val access =
            try {
                activity.requestDragAndDropPermissions(event)
            } catch (_: SecurityException) {
                return false
            }
        val app = activity.applicationContext
        val job =
            ws.importDocuments(dropAt = at) { accept ->
                app.contentResolver.readImports(files, false, app.packageName + ".files", accept)
            }
        if (job == null) access?.release() else job.invokeOnCompletion { access?.release() }
        return job != null
    }

    private fun read(uris: List<Uri>, asImage: Boolean = false) {
        if (uris.isEmpty()) return
        val app = activity.applicationContext
        ws.importDocuments { accept ->
            app.contentResolver.readImports(uris, asImage, app.packageName + ".files", accept)
        }
    }

    fun print(board: Board = editor.snapshot()) {
        try {
            val manager =
                requireNotNull(activity.getSystemService(android.print.PrintManager::class.java))
            manager.print(
                safeName(board.meta.name),
                BoardPrintAdapter(activity, board, ws.art),
                null,
            )
        } catch (_: Exception) {
            ws.say("Printing isn't available. Export a PDF instead.")
        }
    }

    fun export(job: Export) {
        ws.pendingExport = job
        create.launch(
            Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
                addCategory(Intent.CATEGORY_OPENABLE)
                type = job.format.mime
                putExtra(Intent.EXTRA_TITLE, job.filename)
            }
        )
    }

    fun send(job: Export) =
        work("Couldn't share the file. Export a copy instead.") {
            val uri =
                withContext(Dispatchers.IO) {
                    val folder = File(activity.cacheDir, "shares").apply { mkdirs() }
                    folder
                        .listFiles()
                        ?.filter { it.lastModified() < now() - 86_400_000 }
                        ?.forEach { it.deleteRecursively() }
                    val dest = File(folder, newId()).apply { mkdirs() }.resolve(job.filename)
                    dest.outputStream().buffered().use { job.writeTo(it, ws) }
                    FileProvider.getUriForFile(activity, "${activity.packageName}.files", dest)
                }
            val intent =
                Intent(Intent.ACTION_SEND).apply {
                    type = job.format.mime
                    putExtra(Intent.EXTRA_STREAM, uri)
                    clipData = ClipData.newUri(activity.contentResolver, job.filename, uri)
                    addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                }
            activity.startActivity(Intent.createChooser(intent, null))
        }

    fun copyLink(value: String): Boolean = runCatching {
        val data = ClipData.newPlainText("Dyldraw link", value)
        data.description.extras =
            android.os.PersistableBundle().apply {
                putBoolean("android.content.extra.IS_SENSITIVE", true)
            }
        activity.getSystemService(android.content.ClipboardManager::class.java).setPrimaryClip(data)
        true
    }
        .getOrDefault(false)

    fun openLink(value: String) {
        val uri = value.trim().toUri()
        when {
            uri.host == "dyldraw.com" && uri.scheme == "https" && !uri.fragment.isNullOrBlank() ->
                ws.followLink(value)
            uri.scheme !in setOf("https", "http") ||
                uri.host.isNullOrBlank() ||
                uri.userInfo != null -> ws.say("Use an http or https link.")
            else -> {
                try {
                    activity.startActivity(
                        Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)
                    )
                } catch (_: Exception) {
                    ws.say("Couldn't open this link on your device.")
                }
            }
        }
    }

    fun sendText(value: String) {
        activity.startActivity(
            Intent.createChooser(
                Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, value),
                null,
            )
        )
    }
}

fun applyImport(ws: Workspace, result: Import) {
    val e = ws.editor
    when (result) {
        is Import.Drawing -> ws.create(result.board, fit = true)
        is Import.Image -> {
            val item =
                Item(
                    "image",
                    Box.around(e.camera.center, result.width, result.height),
                    fileId = result.picture.id,
                )
            e.insert(listOf(item), files = e.scene.files + (result.picture.id to result.picture))
        }
        is Import.Library -> {
            ws.libraryChange(ws.library + result.items)
            e.panel = Panel.Library
        }
    }
}
