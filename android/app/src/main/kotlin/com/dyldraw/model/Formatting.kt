package com.dyldraw.model

import java.util.Locale
import kotlin.math.ceil
import kotlin.math.sqrt

private val smallWords =
    setOf(
        "a",
        "an",
        "and",
        "as",
        "at",
        "but",
        "by",
        "for",
        "in",
        "of",
        "on",
        "or",
        "the",
        "to",
        "with",
    )
private val word = Regex("""\p{L}[\p{L}\p{N}'’]*""")
private val sentenceStart = Regex("""(^|[.!?]\s+|\n)\p{L}""")
private val prefix = Regex("""^\s*(?:[•–-]|\d+[.)])\s+""")

enum class TextChange(val title: String) {
    Upper("Uppercase"),
    Lower("Lowercase"),
    Title("Title case"),
    Sentence("Sentence case"),
    Bullets("Bulleted list"),
    Numbers("Numbered list");

    fun apply(text: String, locale: Locale = Locale.getDefault()): String =
        when (this) {
            Upper -> text.uppercase(locale)
            Lower -> text.lowercase(locale)
            Title ->
                word.replace(text.lowercase(locale)) { match ->
                    if (match.range.first > 0 && match.value in smallWords) match.value
                    else match.value.replaceFirstChar { it.titlecase(locale) }
                }
            Sentence -> sentenceStart.replace(text.lowercase(locale)) { it.value.uppercase(locale) }
            Bullets,
            Numbers -> {
                val pattern =
                    if (this == Bullets) Regex("""^\s*•\s""") else Regex("""^\s*\d+[.)]\s""")
                val lines = text.lines()
                val remove = lines.filter(String::isNotBlank).all(pattern::containsMatchIn)
                var n = 0
                lines.joinToString("\n") {
                    val bare = prefix.replaceFirst(it, "")
                    when {
                        remove || bare.isBlank() -> bare
                        this == Bullets -> "• $bare"
                        else -> "${++n}. $bare"
                    }
                }
            }
        }
}

fun stickyNotes(text: String, measure: Measure = estimateWidth): List<Item> {
    val lines =
        text
            .lineSequence()
            .map { prefix.replaceFirst(it, "").trim() }
            .filter(String::isNotEmpty)
            .take(200)
            .toList()
    val columns = ceil(sqrt(lines.size * 1.5)).toInt().coerceAtLeast(1)
    return lines.flatMapIndexed { i, value ->
        val label =
            if (value.length <= 160) value
            else value.take(159).trimEnd { it.isHighSurrogate() } + "…"
        note(Pt(i % columns * 200f, i / columns * 200f), label, pastels[i % pastels.size], measure)
    }
}

enum class Look(val title: String, val preset: Style) {
    Sketch("Sketch", Style(width = 1f, roughness = 2, fillStyle = "hachure", rounded = false)),
    Clean("Clean", Style(fill = "#f8f9fa", width = 1f, roughness = 0)),
    Blueprint(
        "Blueprint",
        Style(
            stroke = "#1971c2",
            fill = "#e7f5ff",
            width = 1f,
            roughness = 0,
            fillStyle = "cross-hatch",
            rounded = false,
        ),
    ),
    Marker("Marker", Style(fill = "#ffd43b", width = 4f)),
    Idea("Just an idea", Style(stroke = "#868e96", width = 1f, dash = "dashed", rounded = false));

    fun apply(item: Item): Item {
        if (item.isFrame || item.type == "image") return item
        val s = item.style
        return item.copy(
            style =
                if (item.type == "text") s.copy(stroke = preset.stroke)
                else
                    s.copy(
                        stroke = preset.stroke,
                        fill = preset.fill,
                        width = preset.width,
                        roughness = preset.roughness,
                        dash = preset.dash,
                        fillStyle = if (this == Idea) s.fillStyle else preset.fillStyle,
                        rounded = if (item.type == "rectangle") preset.rounded else s.rounded,
                    )
        )
    }
}

fun hexColor(input: String): String? {
    val raw = input.trim().removePrefix("#").lowercase()
    if (raw.length !in setOf(3, 6) || raw.any { it !in "0123456789abcdef" }) return null
    return "#" + if (raw.length == 3) raw.map { "$it$it" }.joinToString("") else raw
}
