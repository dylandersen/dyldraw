package com.dyldraw.ui

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.*
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.Workspace
import com.dyldraw.editor.*
import com.dyldraw.model.*
import kotlinx.coroutines.delay

@Composable
fun CommentsPanel(e: Editor) {
    var resolved by rememberSaveable { mutableStateOf(false) }
    val threads = e.scene.threads(resolved)
    Action(
        "Place a comment",
        Modifier.fillMaxWidth(),
        I.lucide_ic_message_square_plus,
        primary = true,
    ) {
        e.pick(Tool.Comment)
    }
    Spacer(Modifier.height(14.dp))
    Choices(listOf("Open", "Resolved"), if (resolved) 1 else 0) { resolved = it == 1 }
    Spacer(Modifier.height(12.dp))
    if (threads.isEmpty())
        Hint(
            if (resolved) "No resolved comments."
            else "Tap a spot on the drawing to start a conversation."
        )
    for (item in threads) {
        val messages = e.scene.messages(item.id)
        Column(
            Modifier.fillMaxWidth()
                .press {
                    e.camera = e.camera.copy(center = e.scene.pin(item))
                    e.panel = null
                    e.thread = item.id
                }
                .padding(12.dp)
        ) {
            Message(e, item)
            if (messages.size > 1)
                Hint(if (messages.size == 2) "1 reply" else "${messages.size - 1} replies")
        }
        HorizontalDivider()
    }
}

@Composable
private fun Message(e: Editor, item: Item) {
    val details = item.comment ?: return
    val author = details.obj("author")
    val name =
        if (author?.string("id") == e.defaultAuthor.id) "You"
        else author?.string("name")?.ifBlank { null } ?: "Someone"
    Text(name, style = type.labelLargeEmphasized)
    Text(details.string("text", ""), style = type.bodyLarge)
}

@Composable
fun ThreadDialog(e: Editor, id: String) {
    val root = e.scene.byId[id]?.takeIf { !it.deleted && it.comment != null }
    if (root == null) {
        LaunchedEffect(id) { e.thread = null }
        return
    }
    val messages = e.scene.messages(id)
    var value by rememberSaveable(id) { mutableStateOf("") }
    val resolved = root.comment?.bool("resolved") == true
    Dialog(onDismissRequest = { e.thread = null }) {
        Surface(shape = dialogShape) {
            Column(
                Modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Comments", Modifier.weight(1f), style = type.headlineMediumEmphasized)
                    KeyButton(I.lucide_ic_x, "Close comments") { e.thread = null }
                }
                messages.forEach { item ->
                    Row(Modifier.fillMaxWidth()) {
                        Column(Modifier.weight(1f)) { Message(e, item) }
                        if (item.comment?.obj("author")?.string("id") == e.defaultAuthor.id) {
                            KeyButton(I.lucide_ic_trash_2, "Remove comment", danger = true) {
                                val ids = if (item == root) messages.ids() else setOf(item.id)
                                e.confirm =
                                    Confirm(
                                        "Remove this comment?",
                                        if (item == root) "This also removes all replies."
                                        else "This removes your reply.",
                                        "Remove",
                                    ) {
                                        e.edit(
                                            e.scene.items.map {
                                                if (it.id in ids) it.copy(deleted = true) else it
                                            },
                                            false,
                                        )
                                    }
                            }
                        }
                    }
                    HorizontalDivider()
                }
                Field(value, { value = it.take(4000) }, "Write a reply", lines = 2)
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Action(if (resolved) "Reopen" else "Resolve") {
                        e.edit(
                            e.scene.items.map { if (it.id == id) it.resolve(!resolved) else it },
                            false,
                        )
                        e.thread = null
                    }
                    Action("Reply", primary = true, enabled = value.isNotBlank()) {
                        e.reply(root, value)
                        value = ""
                    }
                }
            }
        }
    }
}

@Composable
private fun ticking(timer: Item?): Long {
    val data = timer?.timer
    val time by
        produceState(data?.remaining() ?: 0L, data) {
            while (true) {
                value = data?.remaining() ?: 0L
                if (value == 0L || data?.long("endsAt") == null) break
                delay(minOf(value, 500L))
            }
        }
    return time
}

@Composable
fun BoxScope.WorkshopStatus(ws: Workspace, width: Float) {
    val e = ws.editor
    if (e.presenting != null || e.zen) return
    val scene = e.scene
    val timer = remember(scene) { scene.latestTimer() }
    val ballot = remember(scene) { scene.latestBallot()?.ballot }
    val placing = e.tool == Tool.Comment
    if (ballot == null && timer == null && !placing) return
    val left = ticking(timer)
    val votes = remember(scene) { scene.votes(e.defaultAuthor.id).size }
    val open = ballot?.bool("isOpen") == true
    Island(
        Modifier.align(Alignment.TopCenter)
            .padding(top = if (e.selection.isNotEmpty() && width > 520) 138.dp else 80.dp)
    ) {
        Row(
            Modifier.press {
                    if (placing) e.pick(Tool.Select) else e.panel = Panel.Workshop
                }
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            if (placing) {
                Text("Tap to add a comment", style = type.labelLargeEmphasized)
                Glyph(I.lucide_ic_x)
            } else {
                if (timer != null) {
                    Glyph(I.lucide_ic_timer)
                    Text(timeLabel(left), style = type.titleMediumEmphasized)
                }
                if (ballot != null) {
                    Glyph(I.lucide_ic_vote)
                    Text(
                        if (open) "${maxOf(0, ballot.int("each", 3) - votes)} votes left"
                        else "See results",
                        style = type.labelLargeEmphasized,
                    )
                }
            }
        }
    }
}

@Composable
fun WorkshopPanel(e: Editor) {
    val scene = e.scene
    val timer = scene.latestTimer()
    val data = timer?.timer
    var minutes by rememberSaveable { mutableIntStateOf(5) }
    var each by rememberSaveable { mutableIntStateOf(3) }
    val running = data?.long("endsAt") != null
    val left = ticking(timer)
    Section("Timer")
    if (timer != null && left > 0) {
        Text(timeLabel(left), style = type.displayMediumEmphasized)
        Row(
            Modifier.horizontalScroll(rememberScrollState()),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Action(if (running) "Pause" else "Resume", primary = true) {
                e.setTimer(left, !running)
            }
            Action("Add a minute") { e.setTimer(left + 60_000, running) }
            Action("End") { e.stopWorkshop(true) }
        }
    } else {
        if (timer != null)
            Option(I.lucide_ic_x, "Time's up. Dismiss timer") { e.stopWorkshop(true) }
        Stepper("Minutes", minutes, 1..180) { minutes = it }
        Action("Start timer", Modifier.fillMaxWidth(), I.lucide_ic_play, primary = true) {
            e.setTimer(minutes * 60_000L, true)
            e.panel = null
        }
    }
    HorizontalDivider(Modifier.padding(vertical = 18.dp))
    Section("Vote")
    val ballot = scene.latestBallot()?.ballot
    when {
        ballot == null -> {
            Hint(
                "Everyone gets the same number of votes. Each person sees only their own until you show the results."
            )
            Stepper("Votes each", each, 1..10) { each = it }
            Action(
                "Start a vote",
                Modifier.fillMaxWidth(),
                I.lucide_ic_vote,
                enabled = scene.visible.isNotEmpty(),
            ) {
                e.startVote(each)
            }
        }
        ballot.bool("isOpen") -> {
            Hint("Choose the hand and tap a shape to vote. Hold a shape to take back a vote.")
            Option(I.lucide_ic_hand, "Pick up votes") { e.pick(Tool.Hand) }
            Option(I.lucide_ic_chart_column, "Show results") { e.results() }
            Option(I.lucide_ic_x, "End vote", danger = true) { e.stopWorkshop(false) }
        }
        else -> {
            val counts = scene.votes().groupingBy { it.vote?.string("on") }.eachCount()
            if (counts.isEmpty()) Hint("Nobody voted this time.")
            for ((id, count) in counts.entries.sortedByDescending { it.value }) {
                val target = scene.byId[id] ?: continue
                Row(
                    Modifier.fillMaxWidth()
                        .press {
                            e.select(setOf(target.id))
                            e.fit(target.rect)
                            e.panel = null
                        }
                        .padding(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    val name =
                        scene.label(target.id)?.text
                            ?: target.text.ifBlank {
                                target.type.replaceFirstChar { it.uppercase() }
                            }
                    Text(name, Modifier.weight(1f), maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(count.toString(), style = type.titleMediumEmphasized)
                }
            }
            Option(I.lucide_ic_rotate_cw, "Vote again") { e.startVote(ballot.int("each", 3)) }
            Option(I.lucide_ic_x, "End vote") { e.stopWorkshop(false) }
        }
    }
}
