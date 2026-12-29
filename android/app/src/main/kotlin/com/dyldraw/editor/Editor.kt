package com.dyldraw.editor

import androidx.compose.runtime.*
import com.dyldraw.model.*
import kotlin.math.*

enum class Tool(val title: String, val kind: String? = null) {
    Select("Select"),
    Hand("Pan"),
    Pen("Draw", "freedraw"),
    Eraser("Erase"),
    Rectangle("Rectangle", "rectangle"),
    Diamond("Diamond", "diamond"),
    Ellipse("Ellipse", "ellipse"),
    Arrow("Arrow", "arrow"),
    Line("Line", "line"),
    Text("Text", "text"),
    Note("Sticky note"),
    Frame("Frame", "frame"),
    Comment("Comment"),
    Laser("Laser pointer"),
}

enum class Panel(val title: String) {
    Menu("Board menu"),
    Boards("All boards"),
    Templates("All templates"),
    Trash("Trash"),
    Style("Style"),
    Add("Shapes, stamps and more"),
    History("Version history"),
    Share("Share"),
    Settings("Canvas"),
    Find("Find and replace"),
    Slides("Slides"),
    Commands("Find anything"),
    Diagram("Diagram from text"),
    Table("Add a table"),
    Comments("Comments"),
    Workshop("Timer and vote"),
    Account("Account"),
    Arrange("Arrange"),
    Library("Library"),
    Help("Keyboard shortcuts"),
}

data class Prompt(
    val title: String,
    val initial: String = "",
    val hint: String = "",
    val singleLine: Boolean = false,
    val action: String = "Done",
    val allowEmpty: Boolean = false,
    val cellId: String? = null,
    val accept: (String) -> Unit,
)

data class Confirm(val title: String, val note: String, val action: String, val perform: () -> Unit)

class Editor(val art: Artwork, private val persist: (Board) -> Unit, val notify: (String) -> Unit) {
    val measure
        get() = art.measure

    var board by mutableStateOf(Board())
        private set

    val scene
        get() = board.scene

    var camera by mutableStateOf(board.camera)
    var size by mutableStateOf(Pt(360f, 680f))
    var selection by mutableStateOf<Set<String>>(emptySet())
    val selected by derivedStateOf {
        scene.visible.filter { it.id in selection && it.container == null }
    }
    val single
        get() = selected.singleOrNull()

    var tool by mutableStateOf(Tool.Pen)
        private set

    var lockedTool by mutableStateOf(false)
    var multiSelect by mutableStateOf(false)
    var style by mutableStateOf(Style())
    var penOnly by mutableStateOf(false)
    var panHeld = false
    var copiedStyle by mutableStateOf<Style?>(null)
    var openLink: (String) -> Unit = {}
    var snap by mutableStateOf(false)
    var showMap by mutableStateOf(false)
    var showComments by mutableStateOf(true)
    var zen by mutableStateOf(false)
    var readOnly by mutableStateOf(false)
    var showBoards by mutableStateOf(false)
    var panel by mutableStateOf<Panel?>(null)
    var prompt by mutableStateOf<Prompt?>(null)
    var cropping by mutableStateOf<Item?>(null)

    fun cropImage() {
        if (readOnly) return
        val image = single?.takeIf { it.type == "image" && !it.locked } ?: return
        panel = null
        cropping = image
    }

    var confirm by mutableStateOf<Confirm?>(null)
    var presenting by mutableStateOf<String?>(null)
    var thread by mutableStateOf<String?>(null)
    var defaultAuthor by mutableStateOf(Author(newId(), ""))
    var onPointer: (Pt, Boolean) -> Unit = { _, _ -> }
    private var history = History(measure)
    var canUndo by mutableStateOf(false)
        private set

    var canRedo by mutableStateOf(false)
        private set

    val gesture = Gesture(this)
    var clipboard: Scene? = null
    var clipboardToken = newId()
        private set

    private var beforePresentation: Camera? = null

    // A null focus tracks the full board. Only this mode survives a relaunch.
    private data class FittedView(val focus: Box?, val maxZoom: Float, val camera: Camera)

    private var fitted by mutableStateOf<FittedView?>(null)
    private var fitArea = Box(0f, 0f, size.x, size.y)
    val selectionBox
        get() = selected.bounds()

    val view
        get() = camera.view(size)

    val currentStyle
        get() = selected.firstOrNull()?.style ?: style

    fun open(next: Board) {
        gesture.cancel()
        exitSlides()
        board = next
        camera = next.camera
        history = History(measure)
        canUndo = false
        canRedo = false
        clearSelection()
        readOnly = false
        panHeld = false
        zen = false
        prompt = null
        cropping = null
        panel = null
        confirm = null
        thread = null
        pick(if (scene.visible.isEmpty()) Tool.Pen else Tool.Select)
        fitted = null
        next.fitZoomLimit?.let { fit(maxZoom = it) }
    }

    fun resized(viewport: Pt, available: Box) {
        if ((size == viewport && fitArea == available) || viewport.x < 1 || viewport.y < 1) return
        gesture.cancel()
        size = viewport
        fitArea = available
        if (presenting != null) fitSlide() else refit()
    }

    fun snapshot(): Board {
        val saved = beforePresentation ?: camera
        val limit = fitted?.takeIf { it.focus == null && it.camera == saved }?.maxZoom
        return if (saved == board.camera && limit == board.fitZoomLimit) board
        else board.copy(camera = saved, fitZoomLimit = limit)
    }

    // Advance the local baseline even when the only change is a pan or zoom.
    fun rememberView(): Board {
        board = snapshot()
        return board
    }

    fun acceptRemote(incoming: Board) {
        if (incoming.meta.id != board.meta.id) return
        board = incoming
        selection = selection.intersect(scene.visible.ids())
        if (presenting != null && scene.slides.none { it.id == presenting }) exitSlides()
    }

    fun pick(next: Tool) {
        gesture.cancel()
        if (next != Tool.Select) selection = emptySet()
        tool = next
        multiSelect = false
        panel = null
    }

    fun finishTool(select: Set<String> = emptySet()) {
        if (!lockedTool && tool !in listOf(Tool.Pen, Tool.Eraser, Tool.Hand)) {
            tool = Tool.Select
            selection = select
        }
    }

    fun select(items: Set<String>, groups: Boolean = true) {
        tool = Tool.Select
        selection = scene.expandSelection(items, groups)
    }

    fun clearSelection() {
        selection = emptySet()
        multiSelect = false
    }

    fun zoom(factor: Float, focus: Pt = size / 2f) {
        camera = camera.transform(focus, focus, factor, size)
    }

    // Preserve a manually chosen view. Recompute an explicit fit when the usable window changes.
    private fun refit() {
        val target = fitted ?: return
        if (camera == target.camera) fit(target.focus, target.maxZoom) else fitted = null
    }

    fun fit(focus: Box? = null, maxZoom: Float = 1.5f) {
        val bounds = focus ?: scene.visible.bounds()
        camera =
            bounds?.let {
                Camera.fit(it, Pt(fitArea.width, fitArea.height), maxZoom)
                    .transform(size / 2f, fitArea.center, 1f, size)
            } ?: Camera()
        fitted = bounds?.let { FittedView(focus, maxZoom, camera) }
    }

    fun reveal(items: List<Item>) {
        val b = items.bounds() ?: return
        val safe = Box.around(camera.center, view.width * .83f, view.height * .64f)
        if (b !in safe) fit(b, camera.zoom)
    }

    fun present(id: String? = null) {
        val slide = scene.slides.firstOrNull { it.id == id } ?: scene.slides.firstOrNull()
        if (slide == null) {
            panel = Panel.Slides
            return
        }
        if (presenting == null) beforePresentation = camera
        clearSelection()
        presenting = slide.id
        panel = null
        fitSlide()
    }

    private fun fitSlide() {
        val slide = scene.byId[presenting] ?: return
        camera =
            Camera.fit(
                slide.rect,
                Pt(size.x - 28f, max(size.y * .55f, size.y - 144f)),
                Camera.MAX_ZOOM,
            )
    }

    fun stepSlide(by: Int) {
        val slides = scene.slides
        if (slides.isEmpty()) return
        val index = slides.indexOfFirst { it.id == (presenting ?: single?.id) }
        val slide = slides[Math.floorMod(index + by, slides.size)]
        if (presenting != null) present(slide.id)
        else {
            select(setOf(slide.id))
            fit(slide.rect)
        }
    }

    fun exitSlides() {
        beforePresentation?.let {
            camera = it
            refit()
        }
        presenting = null
        beforePresentation = null
    }

    fun setMeta(meta: Meta) {
        board = snapshot().copy(meta = meta.copy(updatedAt = now()))
        persist(board)
    }

    private fun changed(next: Scene) {
        canUndo = history.canUndo
        canRedo = history.canRedo
        if (next === scene) return
        if (next.visible != scene.visible) fitted = null
        val previous = board.meta
        val meta =
            previous.copy(
                name = if (previous.autoNamed) next.title() ?: "Untitled" else previous.name,
                count = next.visible.size,
                updatedAt = now(),
            )
        board = Board(meta, next, camera)
        selection = selection.intersect(next.visible.ids())
        persist(board)
    }

    fun edit(items: List<Item>, record: Boolean = true, files: Map<String, Picture> = scene.files) {
        if (readOnly && record) return
        val original = if (files === scene.files) scene else scene.copy(files = files)
        changed(history.edit(original, items, record))
    }

    fun undo() {
        if (!readOnly) {
            clearSelection()
            changed(history.undo(scene))
        }
    }

    fun redo() {
        if (!readOnly) {
            clearSelection()
            changed(history.redo(scene))
        }
    }

    fun add(
        items: List<Item>,
        selectAfter: Boolean = true,
        files: Map<String, Picture> = scene.files,
    ) {
        if (readOnly || items.isEmpty()) return
        val newItems = items.map { e ->
            if (e.frame != null || e.isFrame || !e.visible) e
            else {
                val frame = scene.slides.lastOrNull { e.rect.center in it.rect }
                if (frame == null) e else e.copy(frame = frame.id)
            }
        }
        edit(scene.items + newItems, files = files)
        if (selectAfter) select(newItems.ids())
    }

    fun insert(
        items: List<Item>,
        center: Pt = camera.center,
        files: Map<String, Picture> = scene.files,
        dropAt: Pt? = null,
    ) {
        val box = items.bounds() ?: return
        val delta = (dropAt ?: freeSpace(box, center)) - box.center
        val placed = items.map { it.move(delta) }
        add(placed, files = files)
        if (dropAt == null) reveal(placed)
        panel = null
    }

    private fun freeSpace(box: Box, center: Pt): Pt {
        val occupied = scene.visible.filterNot { it.isFrame || it.container != null }
        var candidate = center
        for (i in 0..80) {
            val x = ((i + 1) / 2) * if (i % 2 == 1) 1 else -1
            val point = center + Pt((x % 4) * (box.width + 32f), (x / 4) * (box.height + 32f))
            val b = Box.around(point, box.width, box.height).expand(8f)
            if (occupied.none { b.intersects(it.bounds) }) return point
            candidate = point
        }
        return candidate
    }

    fun delete(ids: Set<String> = selection) {
        if (ids == selection && single?.cell != null) {
            single?.let { setLabel(it, "") }
            return
        }
        val remove = scene.expandSelection(ids, groups = false)
        edit(scene.items.map { if (it.id in remove && !it.locked) it.copy(deleted = true) else it })
        clearSelection()
    }

    fun changeSelection(change: (Item) -> Item) {
        edit(
            scene.items.map {
                if (it.id in selection && !it.deleted && !it.locked) change(it) else it
            }
        )
    }

    fun restyle(change: (Style) -> Style) {
        if (selection.isEmpty()) style = change(style)
        else
            changeSelection { item ->
                val s = change(item.style)
                if (
                    item.type == "text" &&
                        item.container == null &&
                        s.fontSize != item.style.fontSize
                ) {
                    item.copy(
                        style = s,
                        rect = writing(item.text, item.rect.center, s, measure).rect,
                    )
                } else item.copy(style = s)
            }
    }

    fun copyStyle() {
        copiedStyle = currentStyle
        notify("Style copied")
    }

    fun pasteStyle() {
        val source = copiedStyle ?: return notify("Copy a style first.")
        if (readOnly) return
        if (selection.isEmpty()) style = source
        else
            changeSelection { item ->
                when {
                    item.type == "image" ->
                        item.copy(style = item.style.copy(opacity = source.opacity))
                    item.type == "text" && item.container != null -> item
                    item.type == "text" ->
                        item.copy(
                            style = source.copy(fill = CLEAR),
                            rect = writing(item.text, item.rect.center, source, measure).rect,
                        )
                    item.isPath && !item.extra.bool("polygon") ->
                        item.copy(style = source.copy(fill = CLEAR))
                    else -> item.copy(style = source)
                }
            }
    }

    fun editLink() {
        val target = single?.takeUnless { it.locked || readOnly } ?: return
        prompt =
            Prompt(
                "Link",
                target.link.orEmpty(),
                "https://",
                singleLine = true,
                allowEmpty = true,
            ) { value ->
                val url = value.trim().takeIf { it.isNotEmpty() }
                edit(
                    scene.items.map {
                        if (it.id == target.id && it.visible && !it.locked) it.copy(link = url)
                        else it
                    }
                )
            }
    }

    fun copy() {
        val items = scene.visible.filter { it.id in selection }
        val files = items.fileIds()
        clipboard = Scene(items, scene.files.filterKeys { it in files })
        clipboardToken = newId()
    }

    fun paste(source: Scene, dropAt: Pt? = null) {
        val singleCell =
            source.visible.singleOrNull { it.container == null }?.takeIf { it.cell != null }
        if (singleCell != null) {
            val value = source.label(singleCell.id)?.text.orEmpty()
            val cell = single
            if (cell?.cell != null && dropAt == null) setLabel(cell, value)
            else if (value.isNotBlank())
                insert(listOf(writing(value, camera.center, style, measure)), dropAt = dropAt)
            return
        }
        val duplicate = source.copyTo(scene.files)
        insert(duplicate.items, files = duplicate.files, dropAt = dropAt)
    }

    fun duplicate() {
        val ids = if (single?.cell != null) scene.expandSelection(selection) else selection
        val next = copyItems(scene.visible.filter { it.id in ids }, Pt(28f, 28f))
        add(next)
        reveal(next)
    }

    fun textAt(p: Pt, target: Item? = null) {
        if (readOnly || target?.locked == true) return
        val cell = target?.takeIf { it.cell != null }
        val initial =
            when {
                target == null -> ""
                target.type == "text" || target.isFrame -> target.text
                else -> scene.label(target.id)?.text.orEmpty()
            }
        prompt =
            Prompt(
                when {
                    cell != null -> "Row ${cell.row + 1}, column ${cell.col + 1}"
                    target?.isFrame == true -> "Name slide"
                    target != null -> "Edit text"
                    else -> "Add text"
                },
                initial,
                if (target?.isFrame == true) "Slide name" else "Write here",
                singleLine = target?.isFrame == true,
                allowEmpty = initial.isNotEmpty() || cell != null,
                cellId = cell?.id,
            ) { value ->
                val text = value.trimEnd()
                val current = scene.byId[target?.id]
                when {
                    target != null && (current == null || !current.visible || current.locked) ->
                        notify("That shape can no longer be edited.")
                    current == null -> {
                        val item = writing(text, p, style, measure)
                        add(listOf(item), selectAfter = false)
                        finishTool(setOf(item.id))
                        reveal(listOf(item))
                    }
                    current.isFrame ->
                        edit(
                            scene.items.map {
                                if (it.id == current.id) it.copy(text = text) else it
                            }
                        )
                    current.type == "text" -> {
                        val resized = writing(text, current.rect.center, current.style, measure)
                        edit(
                            scene.items.map {
                                if (it.id != current.id) it
                                else
                                    it.copy(
                                        text = text,
                                        deleted = text.isEmpty(),
                                        rect = resized.rect,
                                    )
                            }
                        )
                    }
                    else -> setLabel(current, text)
                }
            }
    }

    fun setLabel(target: Item, text: String) {
        if (target.locked || readOnly) return
        val label = scene.label(target.id)
        if (label == null && text.isBlank()) return
        val next =
            if (label == null)
                scene.items + labelFor(target, text, measure, if (target.cell != null) 18f else 20f)
            else
                scene.items.map {
                    if (it.id == label.id) it.copy(text = text, deleted = text.isBlank()) else it
                }
        val fitted =
            if (target.cell != null) fitTable(next, target.groups.firstOrNull(), measure)
            else growForLabel(next, target, text, label?.style ?: Style(), measure)
        edit(fitted)
        select(setOf(target.id), groups = target.cell == null)
        reveal(selected)
    }

    fun sticky(p: Pt) {
        val items = note(p, "", measure = measure)
        add(items)
        textAt(p, items.first())
    }

    fun addSlide() {
        val rect =
            selectionBox?.expand(40f)
                ?: scene.slides.lastOrNull()?.rect?.let { it.move(Pt(it.width + 80f, 0f)) }
                ?: Box.around(camera.center, 960f, 540f)
        val frame = Item("frame", rect, text = "Slide ${scene.slides.size + 1}")
        edit(
            scene.items.map {
                if (
                    it.visible &&
                        !it.isFrame &&
                        it.rect.center in rect &&
                        (selection.isEmpty() || it.id in selection)
                )
                    it.copy(frame = frame.id)
                else it
            } + frame
        )
        select(setOf(frame.id))
        fit(rect)
        panel = null
    }
}
