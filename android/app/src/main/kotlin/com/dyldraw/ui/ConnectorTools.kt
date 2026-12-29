package com.dyldraw.ui

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.semantics.*
import androidx.compose.ui.unit.dp
import com.composables.icons.lucide.R.drawable as I
import com.dyldraw.editor.Editor
import com.dyldraw.model.*
import com.dyldraw.model.Box as Bounds

private val heads =
    listOf(
        null to "None",
        "arrow" to "Arrow",
        "bar" to "Bar",
        "circle" to "Circle",
        "circle_outline" to "Hollow circle",
        "triangle" to "Triangle",
        "triangle_outline" to "Hollow triangle",
        "diamond" to "Diamond",
        "diamond_outline" to "Hollow diamond",
        "crowfoot_one" to "One",
        "crowfoot_many" to "Many",
        "crowfoot_one_or_many" to "One or many",
    )

@Composable
internal fun ConnectorTools(e: Editor, line: Item) {
    fun edit(change: (Item) -> Item) = e.changeSelection {
        if (it.id == line.id) change(it) else it
    }
    if (!line.extra.bool("polygon")) {
        Section("Path")
        if (line.type == "arrow") {
            Choices(
                listOf("Straight", "Elbow"),
                when {
                    line.elbowed -> 1
                    line.points.size == 2 -> 0
                    else -> -1
                },
            ) {
                edit { current -> e.scene.route(current, elbow = it == 1) }
            }
        } else if (line.points.size > 2) {
            Option(I.lucide_ic_move_horizontal, "Straighten line") {
                edit { e.scene.route(it, elbow = false) }
            }
        }
        Hint("Drag a plus to add a bend. Hold a bend to remove it.", Modifier.padding(top = 8.dp))
        for (first in listOf(true, false)) {
            val end = if (first) "Start" else "End"
            Section(end)
            FlowRow(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(1.dp)) {
                for ((kind, label) in heads) {
                    val active = line.head(first) == kind
                    val sample =
                        remember(first, kind) {
                            val bounds = Bounds(0f, 0f, 42f, 0f)
                            listOf(
                                Item(
                                        "line",
                                        bounds,
                                        style = Style(width = 2.6f, roughness = 0),
                                        points = listOf(bounds.start, bounds.end),
                                    )
                                    .withHead(first, kind)
                            )
                        }
                    OutlinedIconToggleButton(
                        checked = active,
                        onCheckedChange = { edit { it.withHead(first, kind) } },
                        shapes = IconButtonDefaults.toggleableShapes(),
                        modifier =
                            Modifier.size(48.dp).semantics {
                                contentDescription = "$end · $label"
                                selected = active
                            },
                        colors =
                            IconButtonDefaults.outlinedIconToggleButtonColors(
                                containerColor = colors.surface,
                                checkedContainerColor = colors.secondaryContainer,
                            ),
                        border = if (active) BorderStroke(2.dp, colors.secondary) else null,
                    ) {
                        MiniDrawing(e.art, sample, Modifier.size(43.dp, 30.dp))
                    }
                }
            }
        }
        Option(
            I.lucide_ic_arrow_left_right,
            "Swap ends",
            enabled = line.head(true) != line.head(false),
        ) {
            edit { it.swapHeads() }
        }
    }
}
