package com.dyldraw.model

import kotlin.math.max

data class Edge(val from: Int, val to: Int, val text: String = "")

data class OutlineGraph(val nodes: List<String>, val edges: List<Edge>)

fun parseOutline(input: String): OutlineGraph {
    val nodes = mutableListOf<String>()
    val edges = mutableListOf<Edge>()
    val known = mutableMapOf<String, Int>()
    val stack = ArrayDeque<Pair<Int, Int>>()
    val arrow = Regex("""\s*(?:-+>|=+>|→)\s*""")
    val leading = Regex("""^(?:#{1,6}|[-*+•–]|\d+[.)])\s+""")
    fun add(label: String): Int {
        require(nodes.size < 300) { "Use at most 300 steps." }
        val id = nodes.size
        nodes.add(label)
        known.putIfAbsent(label.lowercase(), id)
        return id
    }
    for (raw in input.lineSequence()) {
        val line = raw.replace("\t", "    ")
        val content = line.trim().replace(leading, "").trim()
        if (content.isEmpty()) continue
        val parts = content.split(arrow).filter { it.isNotBlank() }
        if (parts.size > 1) {
            var previous: Int? = null
            for ((index, part) in parts.withIndex()) {
                val text = if (index == parts.lastIndex) part.substringAfter(": ", "") else ""
                val name = if (text.isEmpty()) part else part.substringBefore(": ").trim()
                val id = known[name.lowercase()] ?: add(name)
                if (previous != null && previous != id) edges += Edge(previous, id, text)
                previous = id
            }
            stack.clear()
        } else {
            val heading = line.takeWhile { it == '#' }.length
            val indent =
                if (heading in 1..6) heading - 7 else line.indexOfFirst { !it.isWhitespace() }
            while (stack.isNotEmpty() && stack.last().first >= indent) stack.removeLast()
            val id = add(content)
            stack.lastOrNull()?.let { edges.add(Edge(it.second, id)) }
            stack.addLast(indent to id)
        }
    }
    return OutlineGraph(nodes, edges)
}

/** Layered layout. Ignore a back edge for ranking, but always draw it. */
fun arrangeGraph(nodes: List<Item>, edges: List<Edge>, right: Boolean): List<Item> {
    if (nodes.size < 2) return nodes
    val outgoing = edges.groupBy { it.from }
    val incoming = edges.groupBy { it.to }
    val parents = IntArray(nodes.size) { incoming[it]?.size ?: 0 }
    val rank = IntArray(nodes.size)
    val available = ArrayDeque(nodes.indices.filter { parents[it] == 0 })
    val placed = mutableSetOf<Int>()
    while (placed.size < nodes.size) {
        if (available.isEmpty()) available.add(nodes.indices.first { it !in placed })
        val id = available.removeFirst()
        if (!placed.add(id)) continue
        for (edge in outgoing[id].orEmpty()) {
            if (edge.to in placed) continue
            rank[edge.to] = max(rank[edge.to], rank[id] + 1)
            if (--parents[edge.to] == 0) available.add(edge.to)
        }
    }
    fun along(item: Item) = if (right) item.rect.width else item.rect.height
    fun across(item: Item) = if (right) item.rect.height else item.rect.width
    val positions = mutableMapOf<Int, Float>()
    val result = nodes.toMutableList()
    var depth = 0f
    for ((_, layer) in nodes.indices.groupBy { rank[it] }.toSortedMap()) {
        val order = layer.sortedBy { id ->
            val parentPlaces = incoming[id].orEmpty().mapNotNull { positions[it.from] }
            if (parentPlaces.isEmpty()) id.toFloat() else parentPlaces.average().toFloat()
        }
        val size = order.maxOf { along(nodes[it]) }
        val length = order.sumOf { across(nodes[it]).toDouble() }.toFloat() + (order.size - 1) * 52
        var pos = -length / 2
        for (id in order) {
            val e = nodes[id]
            val c = pos + across(e) / 2
            positions[id] = c
            val point = if (right) Pt(depth + size / 2, c) else Pt(c, depth + size / 2)
            result[id] = e.move(point - e.rect.center)
            pos += across(e) + 52
        }
        depth += size + 94f
    }
    return result
}

fun diagram(
    text: String,
    mindMap: Boolean,
    right: Boolean,
    measure: Measure = estimateWidth,
): List<Item> {
    val graph = parseOutline(text)
    val nodes =
        graph.nodes.mapIndexed { i, label ->
            val style = Style(roughness = 0, fill = pastels[i % pastels.size])
            val w = (measure(label, style) + 48f).coerceIn(156f, 320f)
            val h = max(78f, wrap(label, w - 20, style, measure).size * 25f + 24f)
            val kind = if (mindMap && i == 0) "ellipse" else "rectangle"
            Item(
                kind,
                Box.around(Pt.Zero, if (kind == "ellipse") w * 1.5f else w, h),
                style = style,
            )
        }
    val placed = arrangeGraph(nodes, graph.edges, right)
    val result = mutableListOf<Item>()
    for ((i, e) in placed.withIndex()) {
        result += e
        result += labelFor(e, graph.nodes[i], measure)
    }
    for (edge in graph.edges) {
        var arrow = connector(placed[edge.from], placed[edge.to])
        if (mindMap)
            arrow =
                arrow.copy(
                    extra = json("endArrowhead" to null),
                    style = arrow.style.copy(width = 3f),
                )
        result += arrow
        if (edge.text.isNotBlank()) result += labelFor(arrow, edge.text, measure, 16f)
    }
    return result
}
