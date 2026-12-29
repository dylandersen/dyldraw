package com.dyldraw.editor

import androidx.compose.runtime.*
import com.dyldraw.model.*
import kotlin.math.*

private enum class Mode {
    Draw,
    Move,
    Resize,
    Vertex,
    Rotate,
    Pan,
    Select,
    Erase,
    Tap,
    Laser,
}

class Gesture(private val editor: Editor) {
    var preview by mutableStateOf<Scene?>(null)
        private set

    var marquee by mutableStateOf<Box?>(null)
        private set

    var laser by mutableStateOf<List<Pt>>(emptyList())
        private set

    var down by mutableStateOf(false)
        private set

    private var mode = Mode.Tap
    private var start = Pt.Zero
    private var first = Pt.Zero
    private var last = Pt.Zero
    private var original = Scene()
    private var selectionAtDown = emptySet<String>()
    private var hit: Item? = null
    private var bounds: Box? = null
    private var corner = 0
    private var vertex: PointHandle? = null
    private var moving = false
    private var time = 0L
    private var lastTap: Pair<Pt, Long>? = null
    private var draft: Item? = null
    private val points = mutableListOf<Pt>()
    private val pressures = mutableListOf<Float>()
    private val erased = mutableSetOf<String>()
    private var manipulate = false
    private var comment: Item? = null
    private var extend = false

    fun cancel() {
        preview = null
        marquee = null
        down = false
        laser = emptyList()
        original = Scene()
        draft = null
        erased.clear()
        points.clear()
        pressures.clear()
    }

    private fun world(screen: Pt) = editor.camera.world(screen, editor.size)

    private fun grid(p: Pt) = if (editor.snap) Pt(round(p.x / 20) * 20, round(p.y / 20) * 20) else p

    private val tolerance
        get() = 9f / editor.camera.zoom

    fun begin(
        screen: Pt,
        pressure: Float?,
        at: Long,
        pan: Boolean = false,
        erase: Boolean = false,
        shift: Boolean = false,
    ) {
        cancel()
        original = editor.scene
        down = true
        time = at
        first = screen
        start = world(screen)
        last = screen
        moving = false
        selectionAtDown = editor.selection
        extend = shift || editor.multiSelect
        hit = original.hit(start, tolerance, includeLocked = editor.readOnly)
        bounds = editor.selectionBox.takeUnless { editor.single?.cell != null }
        comment =
            if (editor.showComments)
                original.threads().firstOrNull {
                    (original.pin(it) - start).length < 19f / editor.camera.zoom
                }
            else null
        val line = editor.single?.takeIf { it.isConnector && !it.locked }
        vertex =
            if (extend) null
            else
                line
                    ?.pointHandles(editor.camera.zoom)
                    ?.minByOrNull { (it.point - start).length }
                    ?.takeIf { (it.point - start).length * editor.camera.zoom <= 20f }
        val b = bounds.takeIf { line == null }
        corner = b?.corners?.indexOfFirst { (it - start).length < 15f / editor.camera.zoom } ?: -1
        val rotate =
            b != null &&
                (b.at(.5f, 0f) - Pt(0f, 32f / editor.camera.zoom) - start).length <
                    15f / editor.camera.zoom
        val tool = editor.tool
        manipulate = editor.presenting == null && !editor.readOnly
        mode =
            when {
                editor.presenting != null || tool == Tool.Laser -> Mode.Laser
                pan -> Mode.Pan
                comment != null && tool == Tool.Select -> Mode.Tap
                !manipulate || tool == Tool.Hand -> Mode.Pan
                erase || tool == Tool.Eraser -> Mode.Erase
                tool == Tool.Select && vertex != null -> {
                    hit = line
                    Mode.Vertex
                }
                tool == Tool.Select && rotate -> Mode.Rotate
                tool == Tool.Select && corner >= 0 -> Mode.Resize
                tool == Tool.Select && hit != null && hit?.locked != true -> Mode.Move
                tool == Tool.Select -> Mode.Select
                tool == Tool.Text || tool == Tool.Note || tool == Tool.Comment -> Mode.Tap
                else -> Mode.Draw
            }
        editor.onPointer(start, true)
        if (mode == Mode.Draw) {
            val type = tool.kind ?: return
            if (tool != Tool.Pen) start = grid(start)
            val style =
                if (tool == Tool.Pen || tool == Tool.Line || tool == Tool.Arrow)
                    editor.style.copy(fill = CLEAR)
                else editor.style
            draft =
                Item(
                    type,
                    Box.between(start, start),
                    style = style,
                    start = if (tool == Tool.Arrow) hit?.takeIf { it.canBind }?.id else null,
                    text = if (tool == Tool.Frame) "Slide ${original.slides.size + 1}" else "",
                )
            if (tool == Tool.Pen) {
                points += start
                pressure?.let { pressures += it }
            }
        }
        if (mode == Mode.Erase) eraseAt(start)
    }

    fun move(
        screen: Pt,
        pressure: Float?,
        constrain: Boolean = false,
        historical: Boolean = false,
    ) {
        if (!down) return
        val p = world(screen)
        if (!historical) editor.onPointer(p, true)
        if ((screen - first).length > 3) moving = true
        if (historical && mode != Mode.Draw && mode != Mode.Erase) return
        when (mode) {
            Mode.Pan ->
                if (moving)
                    editor.camera =
                        editor.camera.copy(
                            center = editor.camera.center + (last - screen) / editor.camera.zoom
                        )
            Mode.Draw -> {
                if (editor.tool == Tool.Pen) {
                    if ((p - points.last()).length * editor.camera.zoom > .45f) {
                        points += p
                        pressure?.let { pressures += it }
                    }
                    if (historical) return
                }
                val shape = drawItem(p, constrain, false) ?: return
                preview = original.copy(items = original.items + shape)
            }
            Mode.Erase -> {
                eraseAt(p)
                if (!historical)
                    preview = original.copy(items = original.items.filterNot { it.id in erased })
            }
            Mode.Select -> if (moving) marquee = Box.between(start, p)
            Mode.Vertex -> if (moving) moveVertex(p, constrain)
            Mode.Move,
            Mode.Rotate,
            Mode.Resize -> if (moving) transform(p, constrain)
            Mode.Laser -> laser = (laser + p).takeLast(32)
            Mode.Tap -> Unit
        }
        last = screen
    }

    private fun drawItem(p: Pt, constrain: Boolean, finished: Boolean): Item? {
        val e = draft ?: return null
        if (e.type == "freedraw") {
            val path =
                if (points.size == 1 && finished) points + (points[0] + Pt(.1f, .1f))
                else points.toList()
            return e.copy(rect = Box.enclosing(path), points = path, pressures = pressures.toList())
        }
        val delta = grid(p) - start
        val end =
            when {
                !moving && finished -> start + Pt(136f, if (e.isPath) 0f else 96f)
                constrain && e.isPath -> {
                    val a = (round(atan2(delta.y, delta.x) / (PI / 4)) * PI / 4).toFloat()
                    start + Pt(cos(a), sin(a)) * delta.length
                }
                constrain ->
                    start +
                        Pt(if (delta.x < 0) -1f else 1f, if (delta.y < 0) -1f else 1f) *
                            max(abs(delta.x), abs(delta.y))
                else -> grid(p)
            }
        if (e.isPath) {
            val a = original.byId[e.start]
            val b =
                if (e.type == "arrow")
                    original.hit(end, tolerance)?.takeIf { it.canBind && it.id != e.start }
                else null
            val from = a?.let { edgePoint(it, b?.rect?.center ?: end) } ?: start
            val to = b?.let { edgePoint(it, a?.rect?.center ?: start) } ?: end
            return e.copy(rect = Box.between(from, to), points = listOf(from, to), end = b?.id)
        }
        val box = if (!moving && finished) Box.around(start, 136f, 96f) else Box.between(start, end)
        return e.copy(
            rect =
                Box(box.left, box.top, max(box.right, box.left + 2f), max(box.bottom, box.top + 2f))
        )
    }

    private fun eraseAt(p: Pt) {
        val target =
            original.visible.asReversed().firstOrNull {
                !it.locked && it.id !in erased && it.hits(p, tolerance)
            } ?: return
        erased += original.expandSelection(setOf(target.container ?: target.id))
    }

    private fun moveVertex(p: Pt, constrain: Boolean) {
        val item = hit ?: return
        val handle = vertex ?: return
        val d = p - start
        val offset =
            when {
                !constrain -> d
                abs(d.x) > abs(d.y) -> Pt(d.x, 0f)
                else -> Pt(0f, d.y)
            }
        val next = original.dragPoint(item, handle, grid(handle.point + offset), tolerance)
        val items = original.items.map { if (it.id == item.id) next else it }
        preview = original.copy(items = rebind(original, items, editor.measure))
    }

    private fun transform(p: Pt, constrain: Boolean) {
        val target = hit
        if (
            mode == Mode.Move &&
                target != null &&
                (target.id !in editor.selection || bounds == null)
        ) {
            editor.select(setOf(target.id) + if (extend) selectionAtDown else emptySet())
            bounds = editor.selectionBox
        }
        val b = bounds ?: return
        val d = grid(b.start + (p - start)) - b.start
        val c = b.center
        val theta = atan2(p.y - c.y, p.x - c.x) - atan2(start.y - c.y, start.x - c.x)
        val radians = if (constrain) (round(theta / (PI / 12)) * PI / 12).toFloat() else theta
        val anchor = b.corners[(corner + 2) % 4]
        var sx = (abs(p.x - anchor.x) / max(b.width, 1f)).coerceIn(.03f, 200f)
        var sy = (abs(p.y - anchor.y) / max(b.height, 1f)).coerceIn(.03f, 200f)
        if (constrain || editor.single?.type == "image") {
            sx = max(sx, sy)
            sy = sx
        }
        fun resized(q: Pt) = anchor + Pt((q.x - anchor.x) * sx, (q.y - anchor.y) * sy)
        val next =
            original.items.map { e ->
                if (e.deleted || e.id !in editor.selection || e.locked) e
                else
                    when (mode) {
                        Mode.Move ->
                            if (e.type == "arrow" && d != Pt.Zero) {
                                e.move(d)
                                    .copy(
                                        start = e.start?.takeIf { it in editor.selection },
                                        end = e.end?.takeIf { it in editor.selection },
                                    )
                            } else e.move(d)
                        Mode.Resize ->
                            e.resize(Box.between(resized(e.rect.start), resized(e.rect.end)))
                        Mode.Rotate ->
                            e.move(e.rect.center.rotate(c, radians) - e.rect.center)
                                .copy(angle = e.angle + radians)
                        else -> e
                    }
            }
        preview = original.copy(items = rebind(original, next, editor.measure))
    }

    fun end(screen: Pt, at: Long, constrain: Boolean = false) {
        if (!down) return
        val p = world(screen)
        editor.onPointer(p, false)
        val doubleTap =
            lastTap?.let { at - it.second in 1..360 && (it.first - screen).length < 22 } == true
        lastTap = if (moving || doubleTap) null else screen to at
        when (mode) {
            Mode.Laser ->
                if (!moving && editor.presenting != null)
                    editor.stepSlide(if (screen.x < editor.size.x / 3) -1 else 1)
            Mode.Pan ->
                if (!moving) {
                    val target = hit
                    if (comment != null) editor.thread = comment?.id
                    else if (target != null && editor.scene.openBallot() != null)
                        editor.castVote(target.id, at - time > 500)
                    else if (editor.readOnly && target?.link != null) editor.openLink(target.link)
                    else if (doubleTap) editor.fit()
                }
            Mode.Draw ->
                drawItem(p, constrain, true)?.let { item ->
                    if (item.isFrame) {
                        val framed =
                            editor.scene.items.map {
                                if (it.visible && !it.isFrame && it.rect.center in item.rect)
                                    it.copy(frame = item.id)
                                else it
                            }
                        editor.edit(framed + item)
                    } else editor.add(listOf(item), selectAfter = false)
                    editor.finishTool(setOf(item.id))
                }
            Mode.Erase -> if (erased.isNotEmpty()) editor.delete(erased)
            Mode.Tap -> {
                val target = hit?.takeUnless {
                    it.locked || !(it.isShape || it.type in listOf("text", "arrow"))
                }
                when {
                    comment != null && editor.tool == Tool.Select -> editor.thread = comment?.id
                    editor.tool == Tool.Comment -> editor.newComment(start)
                    editor.tool == Tool.Text -> editor.textAt(start, target)
                    editor.tool == Tool.Note -> editor.sticky(start)
                }
            }
            Mode.Select -> {
                val box = marquee
                if (box != null) {
                    val inside = original.visible.filter { !it.locked && it.bounds in box }.ids()
                    editor.select(inside + if (extend) selectionAtDown else emptySet())
                } else if (doubleTap) editor.textAt(start) else editor.clearSelection()
            }
            Mode.Move,
            Mode.Rotate,
            Mode.Vertex,
            Mode.Resize -> {
                if (mode == Mode.Vertex && moving) moveVertex(p, constrain)
                val changed = preview?.byId
                if (changed != null && moving) {
                    editor.edit(
                        editor.scene.items.map { e ->
                            val next = changed[e.id]
                            if (next != null && e == original.byId[e.id]) next else e
                        }
                    )
                } else if (mode == Mode.Move || mode == Mode.Vertex) {
                    val item = hit ?: return cancel()
                    val handle = vertex
                    if (
                        mode == Mode.Vertex &&
                            handle != null &&
                            !handle.insert &&
                            handle.index in 1 until item.points.lastIndex &&
                            at - time > 480L
                    ) {
                        editor.changeSelection {
                            if (it.id == item.id && it == item)
                                editor.scene.removeBend(it, handle.index)
                            else it
                        }
                        return cancel()
                    }
                    if (
                        doubleTap &&
                            (item.isShape || item.type in listOf("text", "arrow") || item.isFrame)
                    ) {
                        editor.select(setOf(item.id), groups = false)
                        editor.textAt(start, item)
                    } else if (extend) {
                        val group = original.expandSelection(setOf(item.id))
                        editor.select(
                            if (item.id in selectionAtDown) selectionAtDown - group
                            else selectionAtDown + group
                        )
                    } else {
                        editor.select(setOf(item.id), groups = item.cell == null)
                        if (at - time > 480L) editor.panel = Panel.Style
                    }
                }
            }
        }
        cancel()
    }
}
