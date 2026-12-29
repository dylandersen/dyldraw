package com.dyldraw.editor

import com.dyldraw.model.*

fun Editor.newComment(point: Pt) {
    prompt =
        Prompt("Add a comment", hint = "Write a comment", action = "Post") { message ->
            val root = scene.message(point, message, defaultAuthor)
            edit(scene.items + root, record = false)
            showComments = true
            pick(Tool.Select)
        }
}

fun Editor.reply(root: Item, text: String) {
    val next = scene.items.map { if (it.id == root.id) it.resolve(false) else it }
    edit(next + scene.message(root.origin, text, defaultAuthor, root.id), record = false)
}

fun Editor.setTimer(millis: Long, running: Boolean) {
    val left = millis.coerceIn(0L, 180L * 60_000)
    val timer = json("at" to now(), "left" to left, "endsAt" to if (running) now() + left else null)
    val data = json("workshop" to json("timer" to timer))
    val current = scene.latestTimer()
    val next =
        if (current == null) scene.items + hiddenItem(data)
        else scene.items.map { if (it.id == current.id) it.copy(custom = data) else it }
    edit(next, record = false)
}

fun Editor.stopWorkshop(timer: Boolean) {
    val next =
        scene.items.map { e ->
            if (!e.deleted && e.workshop != null && (e.timer != null) == timer)
                e.copy(deleted = true)
            else e
        }
    edit(next, record = false)
}

fun Editor.startVote(each: Int) {
    val ballot =
        json("round" to newId(), "each" to each.coerceIn(1, 10), "isOpen" to true, "at" to now())
    val next =
        scene.items.map {
            if (it.ballot != null || it.vote != null) it.copy(deleted = true) else it
        }
    edit(next + hiddenItem(json("workshop" to json("ballot" to ballot))), record = false)
    pick(Tool.Hand)
}

fun Editor.results() {
    val latest = scene.openBallot() ?: return
    val ballot = latest.ballot!!.updated("isOpen" to false, "at" to now())
    edit(
        scene.items.map {
            if (it.id == latest.id) it.copy(custom = json("workshop" to json("ballot" to ballot)))
            else it
        },
        false,
    )
    pick(Tool.Select)
    panel = Panel.Workshop
}

fun Editor.castVote(id: String, remove: Boolean = false) {
    val ballot = scene.openBallot()?.ballot ?: return
    val votes = scene.votes(defaultAuthor.id)
    if (remove) {
        val last = votes.lastOrNull { it.vote?.string("on") == id } ?: return
        edit(scene.items.map { if (it.id == last.id) it.copy(deleted = true) else it }, false)
    } else if (votes.size >= ballot.int("each", 3)) {
        notify("Press and hold a shape to take a vote back.")
    } else {
        val vote = json("round" to ballot.string("round"), "on" to id, "by" to defaultAuthor.id)
        edit(scene.items + hiddenItem(json("workshop" to json("vote" to vote))), false)
    }
}
