package com.dyldraw.ui

import com.dyldraw.model.Box

enum class Posture {
    Compact,
    Medium,
    Expanded,
    Book,
    Tabletop,
}

data class Hinge(val vertical: Boolean, val start: Float, val end: Float)

data class WorkspaceLayout(val posture: Posture, val canvas: Box, val support: Box? = null)

/** Hinge bounds have already been translated from window pixels into inset-local dp. */
fun workspaceLayout(width: Float, height: Float, hinge: Hinge?, panel: Boolean): WorkspaceLayout {
    if (hinge != null) {
        val span = if (hinge.vertical) width else height
        val before = hinge.start.coerceIn(0f, span)
        val after = hinge.end.coerceIn(before, span)
        if (before > 0f && after < span) {
            return if (hinge.vertical)
                WorkspaceLayout(
                    Posture.Book,
                    Box(after, 0f, width, height),
                    Box(0f, 0f, before, height),
                )
            else
                WorkspaceLayout(
                    Posture.Tabletop,
                    Box(0f, 0f, width, before),
                    Box(0f, after, width, height),
                )
        }
    }
    val posture =
        when {
            width >= 840 && height >= 480 -> Posture.Expanded
            width >= 600 && height >= 480 -> Posture.Medium
            else -> Posture.Compact
        }
    val side = if (posture == Posture.Expanded && panel) (width * .29f).coerceIn(304f, 384f) else 0f
    return WorkspaceLayout(
        posture,
        Box(0f, 0f, width - side, height),
        if (side == 0f) null else Box(width - side, 0f, width, height),
    )
}
