package com.dyldraw.cloud

import androidx.compose.runtime.*
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import kotlinx.coroutines.*
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.flow.*

/**
 * Keeps a session attached to its original drawing. Room keys never enter an account or a board
 * file.
 */
class Collaboration(private val ws: Workspace, private val scope: CoroutineScope) {
    private val editor
        get() = ws.editor

    private val services
        get() = ws.accounts.services

    private var boardId: String? = null
    private var cursor by mutableStateOf<Pt?>(null)
    private var down by mutableStateOf(false)
    private var interaction = now()
    private var foreground = false
    private var connection: Job? = null
    private var transfer: Job? = null
    private var live: Room? = null
    private var ignored = emptySet<String>()
    private var known = emptyMap<String, Stamp>()
    private var writing: Job? = null
    private var pending = false

    var invitation by mutableStateOf<SharingLink?>(null)
        private set

    var copy by mutableStateOf<SharingLink?>(null)
        private set

    var peers by mutableStateOf<List<Peer>>(emptyList())
        private set

    var following by mutableStateOf<String?>(null)
        private set

    var error by mutableStateOf<String?>(null)
        private set

    var working by mutableStateOf(false)
        private set

    var connected by mutableStateOf(false)
        private set

    init {
        editor.onPointer = { point, pressed ->
            if (pressed) following = null
            interaction = now()
            cursor = point
            down = pressed
        }
    }

    fun foreground(value: Boolean) {
        if (value == foreground) return
        foreground = value
        reconnect()
    }

    fun boardChanged() {
        val next = editor.board.meta.id
        if (boardId != next) {
            transfer?.cancel()
            writing?.cancel()
            invitation = null
            copy = null
            error = null
            live = null
            known = emptyMap()
            ignored = emptySet()
            working = false
            pending = false
            boardId = next
        }
        reconnect()
    }

    private fun operation(task: suspend (Services) -> Unit) {
        val backend =
            services
                ?: return ws.say(
                    "This build can open drawing files. Online links need a connected build."
                )
        if (working) return
        working = true
        error = null
        transfer = scope.launch {
            try {
                withTimeout(45_000) { task(backend) }
            } catch (_: TimeoutCancellationException) {
                error = "Couldn't connect. Check your connection and try again."
            } catch (e: CancellationException) {
                throw e
            } catch (_: LargeChange) {
                error = "This drawing is too large for a link. Send a file instead."
            } catch (_: Exception) {
                error =
                    "Couldn't open the link or reach the drawing. Check the address and try again."
            } finally {
                if (isActive) working = false
            }
        }
    }

    fun createCopy(board: Board) = operation { service ->
        val link = SharingLink.create(false)
        SharedFiles(service, link).share(board)
        copy = link
    }

    fun clearCopy() {
        copy = null
    }

    fun start() = operation { service ->
        val link = SharingLink.create(true)
        val room = Room(service, link)
        val first = editor.scene
        val share = first.copy(items = first.items.filterNot { it.deleted })
        val records = room.save(share)
        attach(room, records, first.items.filter { it.deleted }.ids())
    }

    fun open(link: SharingLink) {
        if (services == null) {
            ws.say("Online links need a connected build. You can still open a drawing file.")
            return
        }
        editor.panel = Panel.Share
        if (!link.room) {
            val id = "s-${link.id}"
            val found = ws.entries.find { it.meta.id == id }
            if (found != null) {
                if (found.meta.trashedAt != null) ws.say("Your copy is in the trash.")
                else ws.open(id)
                return
            }
            operation { service -> ws.create(SharedFiles(service, link).fetch(), fit = true) }
        } else {
            if (invitation?.url == link.url) return
            editor.confirm =
                Confirm(
                    "Join this live session?",
                    "Everyone with the link can draw on this board. A copy will stay in your boards.",
                    "Join",
                ) {
                    operation { service ->
                        val room = Room(service, link)
                        val scene = room.load()
                        val id = "r-${link.id}"
                        val previous = ws.entries.firstOrNull { it.meta.id == id }
                        if (previous?.meta?.trashedAt != null) {
                            error = "This drawing is in your trash. Restore it first."
                            return@operation
                        }
                        ws.joinDrawing(id, scene) { attach(room, scene.items, emptySet()) }
                    }
                }
        }
    }

    private fun attach(room: Room, items: List<Item>, omit: Set<String>) {
        writing?.cancel()
        live = room
        invitation = room.link
        boardId = editor.board.meta.id
        known = items.associate { it.id to it.stamp }
        ignored = omit
        editor.panel = Panel.Share
        reconnect()
        changed()
    }

    private fun safeScene(scene: Scene): Scene {
        // Do not send text, pictures or other payloads from deleted objects.
        val records =
            scene.items
                .filterNot { it.id in ignored && it.deleted }
                .map {
                    if (!it.deleted) it
                    else
                        Item(
                            "rectangle",
                            Box.around(Pt.Zero, 1f, 1f),
                            id = it.id,
                            index = it.index,
                            deleted = true,
                            stamp = it.stamp,
                        )
                }
        return scene.copy(items = records)
    }

    fun changed() {
        if (live == null || boardId != editor.board.meta.id) return
        pending = true
        if (writing?.isActive == true) return
        val session = live ?: return
        writing = scope.launch {
            delay(140)
            while (pending && live === session) {
                pending = false
                val snapshot = safeScene(editor.scene)
                val edits = snapshot.items.filter { known[it.id]?.matches(it.stamp) != true }
                if (edits.isEmpty()) continue
                try {
                    session.files.upload(snapshot)
                    session.send(edits, context = snapshot.items)
                    val merged = session.save(snapshot)
                    apply(session, Scene(merged))
                    error = null
                } catch (e: CancellationException) {
                    throw e
                } catch (_: LargeChange) {
                    error =
                        "The latest drawing is too large for a live session. Share a file instead."
                } catch (_: Exception) {
                    error = "Couldn't send your changes. Trying again…"
                    pending = true
                    delay(4_000)
                }
            }
        }
    }

    private suspend fun apply(session: Room, scene: Scene) {
        if (live !== session || boardId != editor.board.meta.id) return
        val current = editor.scene
        val received = scene.items.associate { it.id to it.stamp }
        known = known + received.filter { (id, stamp) -> known[id]?.newerThan(stamp) != true }
        val items = mergeItems(current.items, scene.items)
        val available = current.files + scene.files
        val next = current.copy(items = items, files = available)
        if (next != current) ws.receiveRoom(next)
        if (next.visible.fileIds().any { it !in next.files }) {
            for (attempt in 0..3) {
                if (live !== session) return
                try {
                    val downloaded = session.files.download(next)
                    if (live === session)
                        ws.receiveRoom(
                            editor.scene.copy(files = editor.scene.files + downloaded.files)
                        )
                    break
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    if (attempt == 3)
                        error = "A picture hasn't arrived yet. Reconnect to try again."
                    else delay(800L shl attempt)
                }
            }
        }
    }

    fun leave() {
        val room = live ?: return
        val snapshot = safeScene(editor.scene)
        writing?.cancel()
        if (snapshot.items.any { known[it.id]?.matches(it.stamp) != true }) {
            scope.launch {
                try {
                    room.send(snapshot.items)
                    room.save(snapshot)
                } catch (_: Exception) {
                    ws.say(
                        "Your last changes are on this device. They may not have reached everyone."
                    )
                }
            }
        }
        live = null
        invitation = null
        error = null
        pending = false
        known = emptyMap()
        reconnect()
    }

    fun follow(peer: Peer?) {
        following = peer?.id
        peer?.view?.let { editor.camera = Camera.fit(it, editor.size, Camera.MAX_ZOOM) }
    }

    private fun me(id: String) =
        Peer(
            id,
            editor.defaultAuthor.name.ifBlank { "Dyldraw on Android" },
            cursor,
            down,
            editor.tool == Tool.Laser || editor.presenting != null,
            editor.selection.take(100),
            editor.view,
            now() - interaction > 120_000,
            following,
            // Exclude the clock from snapshotFlow's equality check.
            seen = 0L,
        )

    fun reconnect() {
        connection?.cancel()
        connected = false
        cursor = null
        down = false
        peers = emptyList()
        following = null
        val id = boardId ?: return
        if (!foreground) return
        if (live == null && ws.sync == null) return
        connection = scope.launch {
            while (isActive && boardId == id) {
                val endpoint = live ?: ws.sync?.let { AccountPresence(it.api, id) } ?: return@launch
                try {
                    listen(endpoint)
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    if (endpoint is Room) error = "Live session interrupted. Trying again…"
                } finally {
                    endpoint.disconnect()
                }
                connected = false
                delay(3_000)
            }
        }
    }

    private suspend fun listen(endpoint: Presence) = coroutineScope {
        val self = endpoint.clientId
        if (endpoint is Room) {
            val since = endpoint.join(me(self))
            // Subscribe from the server's join time so no message falls between the read and the
            // watch.
            launch { endpoint.changes(since).collect { apply(endpoint, Scene(it)) } }
            apply(endpoint, endpoint.load())
            error = null
            changed()
        } else endpoint.publish(me(self))
        connected = true
        launch {
            var first = true
            endpoint.peers().collect { next ->
                val previous = peers
                val age = if (endpoint is Room) 130_000 else 50_000
                peers = next.filter { now() - it.seen < age }
                val target = peers.firstOrNull { it.id == following }
                if (target == null) following = null
                else if (target.follows != self)
                    target.view?.let {
                        editor.camera = Camera.fit(it, editor.size, Camera.MAX_ZOOM)
                    }
                if (!first && peers.any { peer -> previous.none { it.id == peer.id } }) {
                    endpoint.publish(me(self))
                    if (
                        endpoint is Room &&
                            (previous.map { it.id } + self).sorted().take(2).contains(self)
                    ) {
                        endpoint.send(safeScene(editor.scene).items, init = true)
                    }
                }
                first = false
            }
        }
        launch {
            val changes = Channel<Peer>(Channel.CONFLATED)
            launch { snapshotFlow { me(self) }.collect { changes.trySend(it) } }
            for (value in changes) {
                if (peers.isNotEmpty()) endpoint.publish(value)
                delay(130)
            }
        }
        while (isActive) {
            delay(20_000)
            val age = if (endpoint is Room) 130_000 else 50_000
            peers = peers.filter { now() - it.seen < age }
            if (peers.none { it.id == following }) following = null
            endpoint.publish(me(self))
        }
    }

    suspend fun disconnect() {
        val previous = connection
        leave()
        close()
        previous?.join()
    }

    fun close() {
        connection?.cancel()
        writing?.cancel()
        transfer?.cancel()
    }
}
