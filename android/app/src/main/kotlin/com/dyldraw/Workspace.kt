package com.dyldraw

import android.app.Application
import androidx.compose.runtime.*
import androidx.core.content.edit
import androidx.core.net.toUri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.dyldraw.cloud.*
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.storage.*
import java.io.File
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.first

data class Notice(val text: String, val action: String? = null, val perform: () -> Unit = {})

/** A single writer orders local edits, document switches and snapshots even during a resize. */
class Workspace(app: Application) : AndroidViewModel(app) {
    private val root = File(app.filesDir, "boards")
    private val prefs = app.getSharedPreferences("dyldraw", 0)
    private val io = Dispatchers.IO.limitedParallelism(1)
    private val saves = SupervisorJob()
    private val writer = CoroutineScope(saves + io)
    val accounts = Accounts(app, viewModelScope, ::say, ::profileChanged, ::disconnectAccount)
    private var store = BoardStore(root, accounts.profile?.uid)
    var sync by mutableStateOf<SyncSession?>(null)
        private set

    val syncStatus
        get() = sync?.status ?: SyncStatus.Local

    var pendingExport: Export? = null
    val notices = Channel<Notice>(Channel.UNLIMITED)
    val art = Artwork(app)
    val editor = Editor(art, ::persist, ::say)
    val sharing = Collaboration(this, viewModelScope)
    var ready by mutableStateOf(false)
        private set

    var busy by mutableStateOf(false)
        private set

    var problem by mutableStateOf<String?>(null)
        private set

    internal var localEntries by mutableStateOf<List<Entry>>(emptyList())
        private set

    val entries by derivedStateOf { boardIndex(localEntries, sync?.headers.orEmpty()) }
    var guestCount by mutableIntStateOf(0)
        private set

    var backups by mutableStateOf<List<Recovery>>(emptyList())
        private set

    var revisions by mutableStateOf<List<Revision>>(emptyList())
        private set

    var theme by mutableStateOf(prefs.getString("theme", "system") ?: "system")
        private set

    var library by mutableStateOf<Map<String, List<Item>>>(emptyMap())
        private set

    var images by mutableStateOf<Map<String, android.graphics.Bitmap>>(emptyMap())
        private set

    private var imagesJob: Job? = null
    private var files: Map<String, Picture>? = null
    private var visibleImages = emptySet<String>()
    val guestId =
        prefs.getString("identity", null)
            ?: newId().also { prefs.edit { putString("identity", it) } }

    init {
        editor.penOnly = prefs.getBoolean("penOnly", false)
        editor.showMap = prefs.getBoolean("map", false)
        editor.snap = prefs.getBoolean("snap", false)
        editor.defaultAuthor = author(accounts.profile)
        accounts.start()
        load()
    }

    private fun author(profile: Profile?): Author {
        val id = profile?.uid ?: guestId
        val name = prefs.getString("name-$id", null) ?: profile?.name.orEmpty()
        return Author(id, name)
    }

    /** Let the flows unregister their listeners while the account still has read access. */
    private suspend fun disconnectAccount() {
        snapshotFlow { !busy }.first { it }
        flush()
        val previous = sync
        sync = null
        sharing.disconnect()
        previous?.disconnect()
    }

    private fun profileChanged(profile: Profile?) {
        viewModelScope.launch {
            snapshotFlow { !busy && !accounts.busy }.first { it }
            if (profile != accounts.profile) return@launch
            editor.defaultAuthor = author(profile)
            if (store.owner == profile?.uid) return@launch
            disconnectAccount()
            if (profile != accounts.profile) return@launch
            store = BoardStore(root, profile?.uid)
            pendingExport = null
            editor.clipboard = null
            editor.copiedStyle = null
            editor.open(Board())
            localEntries = emptyList()
            library = emptyMap()
            revisions = emptyList()
            backups = emptyList()
            guestCount = 0
            imagesJob?.cancel()
            files = null
            visibleImages = emptySet()
            images = emptyMap()
            load()
        }
    }

    fun say(text: String) {
        notices.trySend(Notice(text))
    }

    fun preferences(theme: String = this.theme) {
        this.theme = theme
        prefs.edit {
            putString("theme", theme)
            putBoolean("penOnly", editor.penOnly)
            putBoolean("map", editor.showMap)
            putBoolean("snap", editor.snap)
            putString("name-${editor.defaultAuthor.id}", editor.defaultAuthor.name)
        }
    }

    fun load() {
        if (busy) return
        busy = true
        ready = false
        problem = null
        viewModelScope.launch {
            try {
                val (local, collection) =
                    withContext(io) {
                        val local = store.openRecent()
                        val items =
                            store.readLibrary().entrySet().associate { (id, data) ->
                                id to SceneCodec.readItems(data.asJsonArray)
                            }
                        local to items
                    }
                localEntries = local.entries
                backups = local.backups
                if (local.unavailable > 0) {
                    if (backups.isEmpty())
                        say(
                            "Some boards couldn't be read. The original files are still on this device."
                        )
                    else
                        notices.trySend(
                            Notice("Some boards couldn't be read.", "Backups") {
                                editor.panel = Panel.Boards
                            }
                        )
                }
                library = collection
                show(local.board)
                ready = true
                val uid = store.owner
                if (uid != null) {
                    guestCount = withContext(io) { guestBoards().size }
                    sync =
                        SyncSession(
                            CloudStore(requireNotNull(accounts.services), uid),
                            this@Workspace,
                            store,
                            io,
                            viewModelScope,
                        )
                    sync?.start()
                    sharing.reconnect()
                }
            } catch (e: Exception) {
                problem = "Couldn't open your boards. Check the space on this device and try again."
                android.util.Log.e("Dyldraw", "Opening local boards", e)
            } finally {
                busy = false
            }
        }
    }

    private fun remember(board: Board) {
        localEntries =
            (localEntries.filterNot { it.meta.id == board.meta.id } + summarize(board)).sortedWith(
                compareByDescending<Entry> { it.meta.pinned }.thenByDescending { it.meta.updatedAt }
            )
    }

    fun recover(backup: Recovery) {
        if (backup !in backups) return
        switch(onSuccess = { sync?.changed(editor.board.meta.id) }) { target ->
            val old = target.read(backup.meta.id, backup.at)
            val meta =
                old.meta.copy(
                    id = newId(),
                    name = "${old.meta.name} (recovered)",
                    updatedAt = now(),
                    createdAt = now(),
                    autoNamed = false,
                    trashedAt = null,
                )
            old.copy(meta = meta).also { target.write(it) }
        }
    }

    private fun guestBoards() =
        store.uncopied(BoardStore(root, null)).filterNot { it.meta.isBlankDraft() }

    fun copyGuestBoards() {
        val session = sync ?: return
        val target = store
        if (busy) return
        busy = true
        viewModelScope.launch {
            try {
                val copied =
                    withContext(io) {
                        val guest = BoardStore(root, null)
                        guestBoards().map { (meta) -> target.copyFrom(guest, meta) }
                    }
                localEntries = (localEntries + copied).sortedByDescending { it.meta.updatedAt }
                copied.forEach { session.changed(it.meta.id) }
                guestCount = 0
                editor.panel = Panel.Boards
                say("Copied your boards into this account.")
            } catch (_: Exception) {
                say("Couldn't copy those boards. Try again.")
            } finally {
                busy = false
            }
        }
    }

    internal fun chooseInitialBoard(headers: Map<String, Meta>) {
        val current = editor.board
        if (
            busy ||
                editor.gesture.down ||
                editor.prompt != null ||
                editor.confirm != null ||
                editor.thread != null ||
                !current.meta.isBlankDraft() ||
                current.scene.items.isNotEmpty() ||
                editor.panel != null
        )
            return
        val first =
            headers.values.filter { it.trashedAt == null }.maxByOrNull { it.updatedAt } ?: return
        if (first.id == current.meta.id || localEntries.size != 1) return
        switch(
            onSuccess = {
                val id = current.meta.id
                localEntries = localEntries.filterNot { it.meta.id == id }
                write { it.remove(id) }
            }
        ) {
            loadBoard(it, first.id)
        }
    }

    internal fun receive(next: Board, ack: Acknowledged) {
        if (editor.board.meta.id == next.meta.id) {
            editor.acceptRemote(next)
            updateImages(next)
            sharing.changed()
        }
        remember(next)
        write {
            it.write(next)
            it.writeSync(next.meta.id, ack.toJson())
        }
        if (next.meta.trashedAt != null && editor.board.meta.id == next.meta.id) {
            say("This board was moved to trash on another device.")
            val other = entries.firstOrNull {
                it.meta.id != next.meta.id && it.meta.trashedAt == null
            }
            if (other == null) create() else open(other.meta.id)
        }
    }

    internal fun forgetRemote(id: String) {
        val active = editor.board.meta.id == id
        val target = store
        if (localEntries.none { it.meta.id == id }) return
        busy = true
        viewModelScope.launch {
            try {
                val current = if (active) editor.snapshot() else null
                val recovered =
                    withContext(io) {
                        val board = current ?: target.read(id)
                        val old = Acknowledged.parse(target.readSync(id))
                        val copy =
                            if (
                                old.header != null &&
                                    !old.matches(board) &&
                                    board.meta.trashedAt == null
                            ) {
                                board
                                    .copy(
                                        meta =
                                            board.meta.copy(
                                                id = newId(),
                                                name = "${board.meta.name} (recovered)",
                                                autoNamed = false,
                                                updatedAt = now(),
                                            )
                                    )
                                    .also { target.write(it) }
                            } else null
                        target.remove(id)
                        copy
                    }
                localEntries = localEntries.filterNot { it.meta.id == id }
                if (recovered != null) {
                    remember(recovered)
                    sync?.changed(recovered.meta.id)
                    say("The original was deleted. Your changes are in a separate board.")
                }
                if (active) {
                    val new = recovered ?: Board()
                    withContext(io) {
                        target.write(new)
                        target.select(new.meta.id)
                    }
                    show(new)
                }
            } catch (_: Exception) {
                say("Couldn't update your board list. Try again.")
            } finally {
                busy = false
            }
        }
    }

    fun updateImages(board: Board) {
        val ids = if (board.scene.files.isEmpty()) emptySet() else board.scene.visible.fileIds()
        if (files === board.scene.files && ids == visibleImages) return
        val previous = files
        files = board.scene.files
        imagesJob?.cancel()
        val side = pictureSide(ids.size)
        val cache = images.filter { (id, bitmap) ->
            id in ids &&
                previous?.get(id) == board.scene.files[id] &&
                maxOf(bitmap.width, bitmap.height) <= side &&
                side <= pictureSide(visibleImages.size) * 2
        }
        visibleImages = ids
        images = cache
        if (ids.isEmpty()) return
        imagesJob = viewModelScope.launch {
            val decoded =
                withContext(Dispatchers.Default) {
                    ids.mapNotNull { id ->
                            ensureActive()
                            val file = board.scene.files[id] ?: return@mapNotNull null
                            val bitmap = cache[id] ?: decodePicture(file, side)
                            bitmap?.let { id to it }
                        }
                        .toMap()
                }
            images = decoded
        }
    }

    private fun show(board: Board, fit: Boolean = false) {
        if (editor.board.meta.id != board.meta.id) sharing.leave()
        editor.open(board, fit)
        remember(board)
        updateImages(board)
        revisions = emptyList()
        sync?.activate(board.meta.id)
        sharing.boardChanged()
    }

    private fun write(block: (BoardStore) -> Unit) {
        val target = store
        writer.launch {
            try {
                block(target)
                withContext(Dispatchers.Main) { if (target == store) problem = null }
            } catch (e: Exception) {
                android.util.Log.e("Dyldraw", "Writing local board", e)
                withContext(Dispatchers.Main) {
                    if (target == store)
                        problem = "Couldn't write the board. Free some space or export a copy."
                }
            }
        }
    }

    private fun persist(board: Board) {
        remember(board)
        updateImages(board)
        write {
            it.checkpoint(board.meta.id)
            it.write(board)
        }
        sync?.changed(board.meta.id)
        sharing.changed()
    }

    fun flush() {
        if (!ready || busy) return
        val board = editor.snapshot()
        write { it.write(board) }
    }

    private fun switch(onSuccess: () -> Unit = {}, block: suspend (BoardStore) -> Board) {
        if (busy || !ready) return
        busy = true
        val old = editor.snapshot()
        viewModelScope.launch {
            try {
                val next =
                    withContext(io) {
                        store.write(old)
                        val board = block(store)
                        store.select(board.meta.id)
                        board
                    }
                show(next)
                onSuccess()
                problem = null
            } catch (e: Exception) {
                android.util.Log.e("Dyldraw", "Changing boards", e)
                say("Couldn't open that board. Check your connection and available space.")
            } finally {
                busy = false
            }
        }
    }

    fun followLink(value: String) {
        val link = value.toUri()
        if (link.scheme != "https" || link.host != "dyldraw.com") {
            say("Enter a link from dyldraw.com.")
            return
        }
        val fragment = link.fragment.orEmpty()
        if (fragment.startsWith("board=")) {
            val id = fragment.removePrefix("board=")
            if (entries.any { it.meta.id == id && it.meta.trashedAt == null }) open(id)
            else say("That board isn't in this workspace.")
        } else if (fragment.startsWith("url=")) {
            openFromWeb(fragment.removePrefix("url="))
        } else {
            val invite = SharingLink.parse(fragment)
            if (invite == null) say("Check the link and try again.") else sharing.open(invite)
        }
    }

    private fun openFromWeb(address: String) {
        val uri = address.toUri()
        if (uri.scheme != "https" || uri.host == null || uri.userInfo != null) {
            say("Choose a drawing with an HTTPS address.")
            return
        }
        editor.confirm =
            Confirm(
                "Open a drawing from ${uri.host}?",
                "This will download the file to this device.",
                "Open",
            ) {
                val id = editor.board.meta.id
                viewModelScope.launch {
                    try {
                        val result =
                            withContext(Dispatchers.IO) {
                                val connection =
                                    java.net.URL(address).openConnection()
                                        as javax.net.ssl.HttpsURLConnection
                                try {
                                    connection.instanceFollowRedirects = false
                                    connection.connectTimeout = 12_000
                                    connection.readTimeout = 20_000
                                    require(connection.responseCode in 200..299)
                                    val bytes = connection.inputStream.use { it.bounded() }
                                    readDocument(
                                        bytes,
                                        uri.lastPathSegment.orEmpty(),
                                        connection.contentType?.substringBefore(';'),
                                    )
                                } finally {
                                    connection.disconnect()
                                }
                            }
                        if (id == editor.board.meta.id) applyImport(this@Workspace, result)
                    } catch (_: Exception) {
                        say("Couldn't open the drawing at that address.")
                    }
                }
            }
    }

    internal fun joinDrawing(id: String, scene: Scene, joined: () -> Unit) {
        val known = entries.any { it.meta.id == id }
        switch(
            onSuccess = {
                editor.fit(maxZoom = 1f)
                sync?.changed(id)
                joined()
            }
        ) { target ->
            val local = if (known) loadBoard(target, id) else Board(Meta(id = id))
            val merged =
                scene.copy(
                    items = mergeItems(local.scene.items, scene.items),
                    files = local.scene.files + scene.files,
                )
            withScene(local, merged).also { target.write(it) }
        }
    }

    internal fun receiveRoom(next: Scene) {
        val board = withScene(editor.snapshot(), next)
        editor.acceptRemote(board)
        persist(board)
    }

    private fun withScene(board: Board, next: Scene): Board {
        val meta =
            board.meta.copy(
                updatedAt = now(),
                count = next.visible.size,
                name = if (board.meta.autoNamed) next.title() ?: "Untitled" else board.meta.name,
            )
        return board.copy(meta = meta, scene = next)
    }

    private suspend fun loadBoard(target: BoardStore, id: String): Board {
        if (target.exists(id)) return target.read(id)
        val session = requireNotNull(sync)
        check(session.api.uid == target.owner)
        val board = withTimeout(20_000) { session.api.readBoard(id) }
        val camera =
            board.scene.visible.bounds()?.let { Camera.fit(it, editor.size * .7f, 1f) } ?: Camera()
        val next = board.copy(camera = camera)
        target.write(next)
        target.writeSync(id, Acknowledged.of(next).toJson())
        return next
    }

    fun open(id: String) {
        if (id == editor.board.meta.id) {
            editor.panel = null
            return
        }
        switch { loadBoard(it, id) }
    }

    fun create(board: Board = Board(), fit: Boolean = false) {
        val next =
            if (fit && board.scene.visible.isNotEmpty())
                board.copy(
                    camera =
                        Camera.fit(
                            board.scene.visible.bounds()!!,
                            editor.size * .7f,
                            1f,
                        )
                )
            else board
        switch(
            onSuccess = {
                if (fit) editor.fit(maxZoom = 1f)
                sync?.changed(next.meta.id)
            }
        ) { db ->
            next.also { db.write(it) }
        }
    }

    /** Stream each drawing to its own board. Keep pictures together on the starting board. */
    fun importDocuments(dropAt: Pt? = null, read: ((Import) -> Unit) -> Unit): Job? {
        if (busy || !ready) return null
        busy = true
        editor.panel = null
        val target = store
        val initial = editor.snapshot()
        return viewModelScope.launch {
            val added = mutableListOf<Entry>()
            val pictures = mutableListOf<Import.Image>()
            val shapes = mutableMapOf<String, List<Item>>()
            var pictureBytes = 0L
            var failed = false
            try {
                withContext(io) {
                    target.write(initial)
                    read { part ->
                        ensureActive()
                        when (part) {
                            is Import.Drawing -> {
                                val board = part.board
                                val camera =
                                    board.scene.visible.bounds()?.let {
                                        Camera.fit(it, editor.size * .7f, 1f)
                                    } ?: Camera()
                                added.add(target.write(board.copy(camera = camera)))
                            }
                            is Import.Image -> {
                                pictureBytes += part.picture.dataUrl.length
                                require(pictureBytes <= 32 * 1024 * 1024 && pictures.size < 100)
                                pictures.add(part)
                            }
                            is Import.Library -> shapes.putAll(part.items)
                        }
                    }
                }
            } catch (cancel: CancellationException) {
                busy = false
                throw cancel
            } catch (_: Exception) {
                failed = true
            }
            try {
                if (target !== store) return@launch
                if (added.isNotEmpty()) {
                    localEntries = (added + localEntries).sortedByDescending { it.meta.updatedAt }
                    added.forEach { sync?.changed(it.meta.id) }
                }
                if (pictures.isNotEmpty() && !editor.readOnly) {
                    val across =
                        kotlin.math.ceil(kotlin.math.sqrt(pictures.size.toDouble())).toInt()
                    val width = pictures.maxOf { it.width } + 24f
                    val height = pictures.maxOf { it.height } + 24f
                    val items = pictures.mapIndexed { i, image ->
                        val point = Pt(i % across * width, i / across * height)
                        Item(
                            "image",
                            Box.around(point, image.width, image.height),
                            fileId = image.picture.id,
                        )
                    }
                    val files = pictures.associate { it.picture.id to it.picture }
                    val combined = Scene(items, files).copyTo(editor.scene.files)
                    editor.insert(combined.items, files = combined.files, dropAt = dropAt)
                }
                if (shapes.isNotEmpty()) {
                    libraryChange(library + shapes)
                    editor.panel = Panel.Library
                }
                if (added.isNotEmpty()) {
                    val last = added.last().meta.id
                    val board = withContext(io) { target.read(last).also { target.select(last) } }
                    show(board, fit = true)
                }
                if (failed) {
                    if (added.isNotEmpty() || pictures.isNotEmpty() || shapes.isNotEmpty())
                        say("Opened some files. Check the remaining files and try again.")
                    else
                        say(
                            "Couldn't open that file. Choose a drawing, library, image or board archive."
                        )
                } else if (added.size > 1) say("Opened ${added.size} boards.")
            } catch (_: Exception) {
                say("Couldn't open all files. Check your available space.")
            } finally {
                busy = false
            }
        }
    }

    fun useTemplate(template: Template) {
        val scene = Scene(template.build(art.measure))
        val board = editor.board
        val empty = board.scene.items.isEmpty() && board.meta.autoNamed
        val meta =
            (if (empty) board.meta else Meta()).copy(
                name = template.name,
                autoNamed = false,
                count = scene.visible.size,
                updatedAt = now(),
            )
        if (empty) {
            editor.add(scene.items, selectAfter = false)
            editor.setMeta(meta)
            editor.pick(Tool.Select)
            editor.fit(maxZoom = 1f)
        } else create(Board(meta, scene), fit = true)
    }

    fun rename() {
        editor.panel = null
        editor.prompt =
            Prompt("Rename board", editor.board.meta.name, "Board name", singleLine = true) {
                editor.setMeta(
                    editor.board.meta.copy(name = it.trim().take(240), autoNamed = false)
                )
            }
    }

    fun duplicate() {
        val source = editor.snapshot()
        val meta =
            source.meta.copy(
                id = newId(),
                name = "${source.meta.name} copy",
                autoNamed = false,
                createdAt = now(),
                updatedAt = now(),
                pinned = false,
            )
        create(source.copy(meta = meta))
    }

    fun trash() {
        val old = editor.snapshot()
        val removed = old.copy(meta = old.meta.copy(trashedAt = now(), updatedAt = now()))
        val next = entries.firstOrNull { it.meta.id != old.meta.id && it.meta.trashedAt == null }
        switch(
            onSuccess = {
                remember(removed)
                sync?.changed(removed.meta.id)
                notices.trySend(Notice("Moved to trash", "Undo") { restore(old.meta.id) })
            }
        ) { db ->
            val board = next?.let { loadBoard(db, it.meta.id) } ?: Board().also { db.write(it) }
            db.write(removed)
            board
        }
    }

    fun restore(id: String) =
        switch(onSuccess = { sync?.changed(id) }) { db ->
            val old = loadBoard(db, id)
            old.copy(meta = old.meta.copy(trashedAt = null, updatedAt = now())).also {
                db.write(it)
            }
        }

    fun delete(meta: Meta) {
        if (meta.trashedAt == null) return
        editor.confirm =
            Confirm(
                "Delete this board?",
                "“${meta.name}” and its earlier versions will be gone for good.",
                "Delete",
            ) {
                val session = sync
                val target = store
                busy = true
                viewModelScope.launch {
                    try {
                        if (session != null) withTimeout(30_000) { session.api.delete(meta.id) }
                        withContext(io) { target.remove(meta.id) }
                        localEntries = localEntries.filterNot { it.meta.id == meta.id }
                    } catch (_: Exception) {
                        say(
                            "Couldn't delete that board. Make sure it’s still in the trash and try again."
                        )
                    } finally {
                        busy = false
                    }
                }
            }
    }

    fun showHistory(label: String? = null) {
        val board = editor.snapshot()
        val target = store
        editor.panel = Panel.History
        viewModelScope.launch {
            try {
                val values =
                    withContext(io) {
                        target.write(board)
                        if (label != null) target.checkpoint(board.meta.id, label)
                        target.history(board.meta.id)
                    }
                if (store !== target) return@launch
                if (board.meta.id == editor.board.meta.id) revisions = values
                if (label != null) sync?.changed(board.meta.id)
                val cloud = sync?.api ?: return@launch
                val remote = withTimeoutOrNull(12_000) { cloud.history(board.meta.id) }.orEmpty()
                if (board.meta.id == editor.board.meta.id && cloud === sync?.api) {
                    revisions = (values + remote).distinctBy { it.at }.sortedByDescending { it.at }
                }
            } catch (_: Exception) {
                say("Couldn't load all earlier versions. Try again.")
            }
        }
    }

    fun restoreVersion(at: Long) {
        if (busy || editor.readOnly) return
        val current = editor.snapshot()
        val target = store
        val cloud = sync?.api
        busy = true
        viewModelScope.launch {
            try {
                val before =
                    withContext(io) {
                        if (target.hasVersion(current.meta.id, at)) target.read(current.meta.id, at)
                        else withTimeout(20_000) { requireNotNull(cloud).version(current, at) }
                    }
                if (target !== store || current.meta.id != editor.board.meta.id) return@launch
                val latest = editor.snapshot()
                withContext(io) {
                    target.write(latest)
                    target.checkpoint(latest.meta.id, force = true)
                }
                if (latest.scene !== editor.scene) {
                    say("The drawing changed. Restore the version again when you're ready.")
                    return@launch
                }
                editor.edit(before.scene.items, files = editor.scene.files + before.scene.files)
                editor.setMeta(
                    editor.board.meta.copy(
                        background = before.meta.background,
                        pattern = before.meta.pattern,
                    )
                )
                editor.clearSelection()
                editor.fit()
                editor.panel = null
            } catch (_: Exception) {
                say("Couldn't open that version. Try another one.")
            } finally {
                busy = false
            }
        }
    }

    fun libraryChange(next: Map<String, List<Item>>) {
        replaceLibrary(next)
        sync?.libraryChanged()
    }

    internal fun replaceLibrary(next: Map<String, List<Item>>) {
        library = next
        write { db ->
            db.writeLibrary(
                json().apply {
                    for ((id, items) in next) add(id, SceneCodec.elements(items))
                }
            )
        }
    }

    suspend fun forEachBoard(visit: (Board) -> Unit) {
        val active = editor.snapshot()
        val list = entries
        val target = store
        withContext(io) {
            for ((meta) in list) if (meta.trashedAt == null) {
                ensureActive()
                check(target === store)
                visit(if (meta.id == active.meta.id) active else loadBoard(target, meta.id))
            }
        }
    }

    override fun onCleared() {
        accounts.close()
        sharing.close()
        sync?.close()
        flush()
        saves.complete()
    }
}
