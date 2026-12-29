package com.dyldraw.model

/**
 * Undo records only the changed items. Restoring a stroke is a new edit, with a newer version than
 * its tombstone. Other people's strokes and workshop state aren't rewound.
 */
class History(private val measure: Measure = estimateWidth) {
    private data class Patch(val before: Map<String, Item?>, val after: Map<String, Item>)

    private val undo = ArrayDeque<Patch>()
    private val redo = ArrayDeque<Patch>()
    val canUndo
        get() = undo.isNotEmpty()

    val canRedo
        get() = redo.isNotEmpty()

    fun edit(old: Scene, proposed: List<Item>, record: Boolean = true): Scene {
        val before = mutableMapOf<String, Item?>()
        val after = mutableMapOf<String, Item>()
        val ids = proposed.ids()
        require(ids.size == proposed.size)
        val removed =
            old.items
                .filter { it.id !in ids }
                .map { if (it.deleted) it else it.copy(deleted = true) }
        val withBindings = rebind(old, proposed + removed, measure)
        val bound = SceneCodec.reverseBindings(withBindings)
        val wasBound = SceneCodec.reverseBindings(old.items)
        val next =
            ordered(withBindings).map { item ->
                val prev = old.byId[item.id]
                if (prev == item && bound[item.id] == wasBound[item.id]) return@map item
                val stamped = if (prev == null) item else item.copy(stamp = prev.stamp.next())
                before[item.id] = prev
                after[item.id] = stamped
                stamped
            }
        if (after.isEmpty()) return old
        if (record) {
            undo.addLast(Patch(before, after))
            if (undo.size > 100) undo.removeFirst()
            redo.clear()
        }
        return old.copy(items = next)
    }

    fun undo(scene: Scene) = apply(scene, undo, redo)

    fun redo(scene: Scene) = apply(scene, redo, undo)

    private fun apply(scene: Scene, from: ArrayDeque<Patch>, to: ArrayDeque<Patch>): Scene {
        while (from.isNotEmpty()) {
            val patch = from.removeLast()
            val inverse = mutableMapOf<String, Item?>()
            val changed = mutableMapOf<String, Item>()
            val items =
                scene.items.map { current ->
                    val expected = patch.after[current.id] ?: return@map current
                    // A peer has since edited the same item. Leave their changes alone.
                    if (current.copy(stamp = expected.stamp) != expected) return@map current
                    val target = patch.before[current.id] ?: current.copy(deleted = true)
                    val replacement = target.copy(stamp = current.stamp.next())
                    inverse[current.id] = current
                    changed[current.id] = replacement
                    replacement
                }
            if (changed.isNotEmpty()) {
                to.addLast(Patch(inverse, changed))
                return scene.copy(items = items.sortedBy { it.index })
            }
        }
        return scene
    }
}
