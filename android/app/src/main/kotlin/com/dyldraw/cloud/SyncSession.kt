package com.dyldraw.cloud

import androidx.compose.runtime.*
import com.dyldraw.Workspace
import com.dyldraw.model.*
import com.dyldraw.storage.BoardStore
import com.dyldraw.storage.Entry
import com.dyldraw.storage.readMeta
import com.google.firebase.firestore.FirebaseFirestoreException
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.*

enum class SyncStatus(val label: String) {
    Local("On this device"),
    Connecting("Connecting…"),
    Sending("Syncing…"),
    Current("All changes synced"),
    Offline("Offline. Changes are on this device."),
    Error("Couldn't sync. Your changes are on this device."),
    Large("This change is too large to sync. Export a copy to move it."),
}

/**
 * One coordinator per signed-in account. Only the active board has a live subscription. The other
 * boards are fetched on demand or when they have unsent edits on disk.
 */
class SyncSession(
    val api: CloudStore,
    private val ws: Workspace,
    private val disk: BoardStore,
    private val io: CoroutineDispatcher,
    parent: CoroutineScope,
) {
    private val scope =
        CoroutineScope(parent.coroutineContext + SupervisorJob(parent.coroutineContext[Job]))
    private val work = linkedSetOf<String>()
    private val failures = mutableMapOf<String, SyncStatus>()
    private val retry = mutableSetOf<String>()
    private var worker: Job? = null
    private var listener: Job? = null
    private var latest: List<Item>? = null
    private var activeId: String? = null
    private var online = false
    private var remoteLibrary: Map<String, List<Item>>? = null
    private var libraryWorker: Job? = null
    private var libraryChanged = false
    private val previews = mutableMapOf<String, Job>()
    var status by mutableStateOf(SyncStatus.Connecting)
        private set

    var headers by mutableStateOf<Map<String, Meta>>(emptyMap())
        private set

    fun start() {
        scope.launch {
            delay(8_000)
            if (!online) status = SyncStatus.Offline
        }
        scope.launch {
            api.watchBoards().retrying("boards").collect { next ->
                idle()
                val before = headers
                val first = !online
                headers = next
                online = true
                failures.remove("boards")
                if (first) {
                    val entries = ws.localEntries
                    val saved =
                        withContext(io) {
                            entries.associate { entry ->
                                val id = entry.meta.id
                                id to
                                    (disk.readSync(id).obj("header")?.let(::readMeta) to
                                        disk.pendingHistory(id).isNotEmpty())
                            }
                        }
                    for ((meta) in entries) {
                        val (confirmed, versions) = saved.getValue(meta.id)
                        if (
                            (meta != confirmed && (confirmed != null || !meta.isBlankDraft())) ||
                                (confirmed != null && meta.id !in next) ||
                                versions
                        )
                            changed(meta.id)
                    }
                    ws.chooseInitialBoard(next)
                }
                for (gone in before.keys - next.keys) {
                    if (ws.localEntries.any { it.meta.id == gone }) changed(gone)
                }
                val active = ws.editor.board.meta.id
                if (next[active] != null && (first || before[active] != next[active]))
                    changed(active)
                activate(active)
                refresh()
                process()
            }
        }
        scope.launch {
            api.watchLibrary().retrying("library").collect {
                remoteLibrary = it
                libraryChanged()
            }
        }
    }

    fun activate(id: String) {
        if (!online) return
        if (activeId == id && listener?.isActive == true) return
        listener?.cancel()
        activeId = id
        latest = null
        if (id !in headers) return
        listener = scope.launch {
            api.watchElements(id).retrying(id).collect { items ->
                if (id != activeId) return@collect
                latest = items
                val current = ws.editor.scene
                if (
                    current.items.size != items.size ||
                        items.any { current.byId[it.id]?.stamp?.matches(it.stamp) != true }
                ) {
                    changed(id)
                }
            }
        }
        changed(id)
    }

    fun changed(id: String) {
        work.add(id)
        if (online) {
            status = SyncStatus.Sending
            process()
        }
    }

    private fun process() {
        if (worker?.isActive == true || !online || work.isEmpty()) return
        worker = scope.launch {
            delay(250)
            while (work.isNotEmpty()) {
                idle()
                val id = work.first().also { work.remove(it) }
                try {
                    reconcile(id)
                    failures.remove(id)
                } catch (error: CancellationException) {
                    throw error
                } catch (_: RemovedBoard) {
                    idle()
                    ws.forgetRemote(id)
                    failures.remove(id)
                } catch (error: Exception) {
                    fail(id, error)
                }
                refresh()
            }
        }
    }

    private suspend fun reconcile(id: String) {
        val (local, base) =
            withContext(io) {
                if (!disk.exists(id)) return@withContext null
                disk.read(id) to Acknowledged.parse(disk.readSync(id))
            } ?: return
        val start = if (ws.editor.board.meta.id == id) ws.editor.snapshot() else local
        if (base.header == null && start.meta.isBlankDraft() && start.scene.items.isEmpty()) return
        val observed = latest.takeIf { activeId == id }
        val incoming = api.sync(start, base, observed)
        if (activeId == id && latest === observed) latest = incoming.scene.items
        idle()
        val current =
            if (ws.editor.board.meta.id == id) ws.editor.snapshot()
            else
                withContext(io) {
                    if (disk.exists(id)) disk.read(id) else null
                } ?: return
        val ack = Acknowledged.of(incoming)
        // New local edits may have landed during upload. Rebase them over the acknowledgement.
        val next =
            if (Acknowledged.of(start).matches(current))
                incoming.copy(camera = current.camera, fitZoomLimit = current.fitZoomLimit)
            else
                mergeComplete(current, Acknowledged.of(start), incoming.meta, incoming.scene.items)
                    .let {
                        it.copy(
                            scene =
                                it.scene.copy(files = incoming.scene.files + current.scene.files)
                        )
                    }
        if (!ack.matches(next)) work.add(id)
        ws.receive(next, ack)
        if (!base.matches(start) && incoming.scene.visible.isNotEmpty()) {
            previews.remove(id)?.cancel()
            previews[id] = scope.launch {
                delay(1_800)
                runCatching {
                    val data = withContext(Dispatchers.Default) { thumbnail(incoming, ws.art) }
                    api.preview(id, data)
                }
                previews.remove(id)
            }
        }
        val versions =
            withContext(io) {
                val pending = disk.pendingHistory(id)
                if (pending.isEmpty()) emptyList() else disk.history(id).filter { it.at in pending }
            }
        for (version in versions) {
            val board = withContext(io) { disk.read(id, version.at) }
            api.saveRevision(board, version)
            withContext(io) { disk.uploaded(id, version.at) }
        }
    }

    private suspend fun idle() {
        snapshotFlow { ws.ready && !ws.busy }.first { it }
    }

    fun libraryChanged() {
        libraryChanged = true
        if (remoteLibrary == null || libraryWorker?.isActive == true) return
        libraryWorker = scope.launch {
            while (libraryChanged) {
                libraryChanged = false
                try {
                    val base = withContext(io) { disk.libraryBaseline() }
                    val server = remoteLibrary ?: return@launch
                    val local = ws.library
                    val added = local.keys - base
                    val removed = base - local.keys
                    val transfer = (server - removed) + local.filterKeys { it in added }
                    val edits =
                        (added + removed)
                            .associateWith { local[it] }
                            .filter { (id, item) ->
                                (item == null) == (id in server)
                            }
                    if (edits.isNotEmpty()) api.writeLibrary(edits)
                    if (ws.library === local && ws.library != transfer) ws.replaceLibrary(transfer)
                    if (remoteLibrary === server) remoteLibrary = transfer
                    withContext(io) { disk.acknowledgeLibrary(transfer.keys) }
                    failures.remove("library")
                } catch (e: CancellationException) {
                    throw e
                } catch (e: Exception) {
                    fail("library", e)
                }
                refresh()
            }
        }
    }

    private fun <T> Flow<T>.retrying(key: String) = retryWhen { error, attempt ->
        if (error is CancellationException) return@retryWhen false
        failures[key] = SyncStatus.Offline
        refresh()
        delay((1000L shl attempt.coerceAtMost(5).toInt()))
        true
    }
        .onEach {
            failures.remove(key)
            refresh()
        }

    private fun fail(id: String, error: Exception) {
        failures[id] =
            when {
                error is LargeChange -> SyncStatus.Large
                error is FirebaseFirestoreException &&
                    error.code == FirebaseFirestoreException.Code.UNAVAILABLE -> SyncStatus.Offline
                else -> SyncStatus.Error
            }
        if (error !is LargeChange && retry.add(id))
            scope.launch {
                delay(12_000)
                if (retry.remove(id) && id in failures) {
                    if (id == "library") libraryChanged() else changed(id)
                }
            }
    }

    private fun refresh() {
        status =
            failures.values.firstOrNull()
                ?: when {
                    !online -> SyncStatus.Connecting
                    work.isNotEmpty() -> SyncStatus.Sending
                    else -> SyncStatus.Current
                }
    }

    fun retry() {
        failures.keys.toList().filter { it != "boards" && it != "library" }.forEach(::changed)
        libraryChanged()
        changed(ws.editor.board.meta.id)
    }

    suspend fun disconnect() {
        scope.coroutineContext.job.cancelAndJoin()
    }

    fun close() {
        scope.cancel()
    }
}

fun Meta.isBlankDraft() =
    count == 0 && autoNamed && !pinned && trashedAt == null && createdAt == updatedAt

fun boardIndex(stored: List<Entry>, remote: Map<String, Meta>): List<Entry> {
    if (remote.isEmpty()) return stored
    val byId = stored.associateBy { it.meta.id }
    val all =
        (byId.keys + remote.keys).map { id ->
            val entry = byId[id]
            val server = remote[id]
            when {
                entry == null -> Entry(requireNotNull(server))
                server == null || entry.meta.updatedAt >= server.updatedAt -> entry
                else -> entry.copy(meta = server)
            }
        }
    return all.sortedWith(
        compareByDescending<Entry> { it.meta.pinned }.thenByDescending { it.meta.updatedAt }
    )
}
