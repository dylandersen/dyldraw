package com.dyldraw.model

import com.google.gson.JsonObject

data class Author(val id: String, val name: String)

fun hiddenItem(data: JsonObject, p: Pt = Pt.Zero) =
    Item(
        "rectangle",
        Box(p.x, p.y, p.x + 1, p.y + 1),
        locked = true,
        style = Style(opacity = 0, stroke = CLEAR),
        custom = data,
    )

val Item.comment
    get() = custom?.obj("comment")
val Item.workshop
    get() = custom?.obj("workshop")
val Item.ballot
    get() = workshop?.obj("ballot")
val Item.vote
    get() = workshop?.obj("vote")
val Item.timer
    get() = workshop?.obj("timer")

fun Scene.threads(resolved: Boolean? = false) =
    items
        .filter {
            !it.deleted &&
                it.comment != null &&
                it.comment?.string("thread") == null &&
                (resolved == null || it.comment?.bool("resolved") == resolved)
        }
        .sortedBy { it.comment?.long("at") }

fun Scene.messages(id: String) =
    items
        .filter {
            !it.deleted && it.comment != null && (it.id == id || it.comment?.string("thread") == id)
        }
        .sortedBy { it.comment?.long("at") }

fun Scene.pin(root: Item): Pt {
    val anchor = root.comment?.obj("on") ?: return root.origin
    val item = byId[anchor.string("id")]?.takeIf { it.visible } ?: return root.origin
    return item.rect.at(anchor.float("x"), anchor.float("y")).rotate(item.rect.center, item.angle)
}

fun Scene.message(p: Pt, text: String, author: Author, thread: String? = null): Item {
    val item =
        if (thread == null) visible.asReversed().firstOrNull { it.canBind && it.hits(p, 0f) }
        else null
    val anchor = item?.let {
        val local = p.rotate(it.rect.center, -it.angle) - it.rect.start
        json(
            "id" to it.id,
            "x" to local.x / it.rect.width.coerceAtLeast(1f),
            "y" to local.y / it.rect.height.coerceAtLeast(1f),
        )
    }
    val last = thread?.let { messages(it).lastOrNull()?.comment?.long("at") } ?: 0L
    return hiddenItem(
        json(
            "comment" to
                json(
                    "thread" to thread,
                    "text" to text.trim().take(4000),
                    "author" to json("id" to author.id, "name" to author.name),
                    "at" to maxOf(now(), last + 1),
                    "on" to anchor,
                )
        ),
        p,
    )
}

fun Item.resolve(resolved: Boolean) =
    copy(custom = json("comment" to comment?.updated("resolved" to resolved)))

fun Scene.latestTimer() =
    items
        .filter {
            !it.deleted &&
                it.timer != null &&
                (it.timer?.long("endsAt") ?: Long.MAX_VALUE) > now() - 300_000
        }
        .maxByOrNull { it.timer?.long("at") ?: 0L }

fun Scene.latestBallot() =
    items.filter { !it.deleted && it.ballot != null }.maxByOrNull { it.ballot?.long("at") ?: 0L }

fun Scene.openBallot() = latestBallot()?.takeIf { it.ballot?.bool("isOpen") == true }

fun Scene.votes(author: String? = null): List<Item> {
    val poll = latestBallot()?.ballot ?: return emptyList()
    return items.filter { item ->
        val data = item.vote
        !item.deleted &&
            data != null &&
            data.string("round") == poll.string("round") &&
            (author == null || data.string("by") == author) &&
            byId[data.string("on")]?.visible == true
    }
}

fun JsonObject.remaining(time: Long = now()) =
    (long("endsAt")?.minus(time) ?: long("left") ?: 0L).coerceAtLeast(0L)

fun timeLabel(millis: Long): String {
    val seconds = (millis + 999) / 1000
    return "${seconds / 60}:${(seconds % 60).toString().padStart(2, '0')}"
}
