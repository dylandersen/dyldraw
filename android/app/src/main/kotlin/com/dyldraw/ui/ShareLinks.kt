package com.dyldraw.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.*
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.editor.Prompt
import com.dyldraw.storage.Documents
import com.google.zxing.BarcodeFormat
import com.google.zxing.qrcode.QRCodeWriter
import kotlin.math.floor
import kotlinx.coroutines.delay

@Composable
fun ShareLinks(ws: Workspace, docs: Documents) {
    if (ws.accounts.services == null) return
    val sharing = ws.sharing
    val editor = ws.editor
    val live = sharing.invitation
    val copy = sharing.copy
    if (sharing.working) LinearProgressIndicator(Modifier.fillMaxWidth())
    sharing.error?.let {
        Text(it, Modifier.semantics { liveRegion = LiveRegionMode.Polite }, color = colors.error)
        if (live != null) Option(I.lucide_ic_refresh_cw, "Reconnect", click = sharing::reconnect)
    }
    if (live == null) {
        Section("Draw together")
        Hint("Everyone with the link draws on this board with you, live.")
        Spacer(Modifier.height(10.dp))
        Action(
            "Start a live session",
            Modifier.fillMaxWidth(),
            I.lucide_ic_users_round,
            primary = true,
            enabled = !sharing.working,
            onClick = sharing::start,
        )
    } else {
        Section(if (sharing.connected) "Drawing together" else "Connecting…")
        Hint("Anyone with the link can see this board and edit it.")
        LinkActions(live.url, docs)
        Option(I.lucide_ic_user_round, "Your name", hint = editor.defaultAuthor.name.take(20)) {
            editor.prompt =
                Prompt(
                    "Your name",
                    editor.defaultAuthor.name,
                    "Name for this device",
                    singleLine = true,
                ) {
                    editor.defaultAuthor = editor.defaultAuthor.copy(name = it.trim().take(64))
                    ws.preferences()
                }
        }
    }
    if (sharing.peers.isNotEmpty()) {
        Section("On this board")
        for (peer in sharing.peers) {
            val follows = sharing.following == peer.id
            Option(
                I.lucide_ic_mouse_pointer_2,
                peer.name.ifBlank { "Guest" },
                active = follows,
                hint = if (follows) "Following" else if (peer.idle) "Away" else "Follow",
            ) {
                sharing.follow(if (follows) null else peer)
                editor.panel = null
            }
        }
    }
    if (live != null) {
        Option(I.lucide_ic_log_out, "Leave session", danger = true) {
            sharing.leave()
            editor.panel = null
            ws.say("You left the session. The drawing is in your boards.")
        }
    }
    HorizontalDivider(Modifier.padding(top = 12.dp))
    Section("Share a copy")
    Hint("Anyone with this link gets their own copy. Changes you make later stay on your board.")
    if (copy == null) {
        Option(
            I.lucide_ic_link,
            "Get a link",
            enabled = !sharing.working && editor.scene.visible.isNotEmpty(),
        ) {
            sharing.createCopy(editor.snapshot())
        }
    } else {
        LinkActions(copy.url, docs)
        Option(I.lucide_ic_refresh_cw, "Make a new link", enabled = !sharing.working) {
            sharing.clearCopy()
            sharing.createCopy(editor.snapshot())
        }
    }
    if (ws.accounts.profile != null) {
        Section("Open on your devices")
        Hint("Only you can open this link while signed in.")
        LinkActions("https://dyldraw.com/#board=${editor.board.meta.id}", docs)
    }
    HorizontalDivider(Modifier.padding(top = 12.dp))
}

@Composable
private fun LinkActions(url: String, docs: Documents) {
    var copied by remember(url) { mutableStateOf(false) }
    var failed by remember(url) { mutableStateOf(false) }
    var showCode by remember(url) { mutableStateOf(false) }
    if (copied)
        LaunchedEffect(url) {
            delay(2_000)
            copied = false
        }
    Row(
        Modifier.fillMaxWidth().padding(top = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Action(
            if (copied) "Copied" else "Copy link",
            Modifier.weight(1f),
            if (copied) I.lucide_ic_check else I.lucide_ic_copy,
        ) {
            copied = docs.copyLink(url)
            failed = !copied
        }
        KeyButton(I.lucide_ic_qr_code, "Show QR code", active = showCode) { showCode = !showCode }
        KeyButton(I.lucide_ic_share_2, "Send link") { docs.sendText(url) }
    }
    if (failed) {
        Hint("Select the address to copy it.")
        SelectionContainer { Text(url, style = type.bodySmall) }
    }
    if (showCode) {
        val code = remember(url) { QRCodeWriter().encode(url, BarcodeFormat.QR_CODE, 1, 1) }
        Box(
            Modifier.fillMaxWidth().padding(vertical = 12.dp),
            contentAlignment = Alignment.Center,
        ) {
            Canvas(
                Modifier.size(216.dp).semantics { contentDescription = "QR code for this link" }
            ) {
                drawRect(Color.White)
                val unit = floor(size.minDimension / code.width).coerceAtLeast(1f)
                val left = floor((size.width - code.width * unit) / 2)
                val top = floor((size.height - code.height * unit) / 2)
                for (x in 0 until code.width) for (y in 0 until code.height) if (code[x, y]) {
                    drawRect(Color.Black, Offset(left + x * unit, top + y * unit), Size(unit, unit))
                }
            }
        }
    }
}
