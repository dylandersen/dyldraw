package com.dyldraw.model

import com.google.gson.JsonObject

data class ShapeSpec(
    val name: String,
    val type: String,
    val shape: String?,
    val width: Float,
    val height: Float,
    val path: String,
    val rounded: String,
    val details: String,
    val keywords: List<String>,
) {
    fun create(center: Pt, style: Style = Style()) =
        Item(
            type,
            Box.around(center, width, height),
            style = style,
            custom = shape?.let { json("shape" to it) },
        )
}

class Template(private val data: JsonObject) {
    val name = data.string("name", "")
    val id = data.string("id", "")
    val description = data.string("description", "")
    val keywords = data.array("keywords").map { it.asString }

    fun build(measure: Measure = estimateWidth, preview: Boolean = false): List<Item> {
        val sketch = preview && data.has("sketch")
        val definitions = data.array(if (sketch) "sketch" else "elements").map { it.asJsonObject }
        val ids = definitions.mapNotNull { it.string("id") }.associateWith { newId() }
        val result = mutableListOf<Item>()
        for (def in definitions) {
            val item =
                if (def.string("type") == "text") {
                    val style =
                        Style(
                            fontSize = def.float("fontSize", 20f),
                            stroke = def.string("strokeColor", INK),
                        )
                    val label = writing(def.string("text", ""), Pt.Zero, style, measure)
                    label.move(Pt(def.float("x"), def.float("y")) - label.rect.start)
                } else {
                    val shape = SceneCodec.readItem(def)
                    shape.copy(
                        id = ids[shape.id] ?: newId(),
                        start = ids[def.obj("start")?.string("id")],
                        end = ids[def.obj("end")?.string("id")],
                        stamp = Stamp(),
                        extra =
                            shape.extra.apply {
                                remove("start")
                                remove("end")
                                remove("label")
                            },
                    )
                }
            result.add(item)
            def.obj("label")?.let { label ->
                val text = label.string("text", "").replace("Double-click", "Double-tap")
                val size = if (sketch) 26f else label.float("fontSize", 20f)
                result.add(labelFor(item, text, measure, size))
            }
        }
        return ordered(result)
    }
}

class Catalog(data: JsonObject) {
    val templates = data.array("templates").map { Template(it.asJsonObject) }
    val starters =
        listOf("flowchart", "kanban", "mindmap", "phone").map { id ->
            templates.first { it.id == id }
        }
    val shapes =
        data.array("shapes").map {
            val o = it.asJsonObject
            ShapeSpec(
                o.string("name", ""),
                o.string("type", "rectangle"),
                o.string("shape"),
                o.float("width"),
                o.float("height"),
                o.string("path", ""),
                o.string("rounded", ""),
                o.string("details", ""),
                o.array("keywords").map { word -> word.asString },
            )
        }
    val outlines = shapes.filter { it.shape != null }.associateBy { it.shape }
    val devices = requireNotNull(data.obj("devices"))
}

val stamps =
    listOf(
        "👍" to "Like",
        "❤️" to "Love",
        "⭐️" to "Star",
        "✅" to "Done",
        "❌" to "No",
        "❓" to "Question",
        "🔥" to "Fire",
        "💡" to "Idea",
        "🎉" to "Celebrate",
        "👏" to "Applause",
        "👀" to "Look at this",
        "🚧" to "In progress",
        "⚠️" to "Careful",
        "🎯" to "Goal",
    )

fun note(
    center: Pt,
    value: String,
    fill: String = pastels[2],
    measure: Measure = estimateWidth,
): List<Item> {
    val box =
        Item(
            "rectangle",
            Box.around(center, 180f, 180f),
            style = Style(stroke = CLEAR, fill = fill, roughness = 0, rounded = false),
        )
    return if (value.isEmpty()) listOf(box) else listOf(box, labelFor(box, value, measure))
}
