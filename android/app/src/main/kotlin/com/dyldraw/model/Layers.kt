package com.dyldraw.model

/**
 * Move each selected run by one layer or to the edge. Labels travel with their owner. Keep the
 * existing indices of all other layers, including tombstones and review data.
 */
fun Scene.reorderLayers(ids: Set<String>, forward: Boolean, all: Boolean): List<Item> {
    if (ids.isEmpty()) return items
    val roots = visible.groupBy { it.container ?: it.id }
    val selected =
        ids.mapNotNullTo(mutableSetOf()) { id -> byId[id]?.let { it.container ?: it.id } }
    val order = roots.keys.toMutableList()
    if (!forward) order.reverse()
    if (all) {
        order.sortBy { it in selected }
    } else {
        for (i in order.lastIndex - 1 downTo 0) {
            if (order[i] in selected && order[i + 1] !in selected) {
                val previous = order[i]
                order[i] = order[i + 1]
                order[i + 1] = previous
            }
        }
    }
    if (!forward) order.reverse()
    if (order == roots.keys.toList()) return items
    val reordered = order.flatMap { roots.getValue(it) }.iterator()
    return items.map { current ->
        if (!current.visible) current
        else
            reordered.next().let { next ->
                if (next == current) current else next.copy(index = current.index)
            }
    }
}
