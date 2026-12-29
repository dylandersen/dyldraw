package com.dyldraw.editor

import android.view.MotionEvent
import com.dyldraw.model.Pt

/**
 * The same stream handles a pen, a mouse and fingers. Never commit a partial stroke when a second
 * finger turns the gesture into a pinch or Android rejects a palm.
 */
class Touch(private val editor: Editor, private val density: Float) {
    private var pointer = -1
    private var stylus = false
    private var pinching = false
    private var focus = Pt.Zero
    private var span = 0f
    private var last = Pt.Zero

    private fun MotionEvent.point(i: Int) = Pt(getX(i) / density, getY(i) / density)

    private fun MotionEvent.pen(i: Int) =
        getToolType(i) == MotionEvent.TOOL_TYPE_STYLUS ||
            getToolType(i) == MotionEvent.TOOL_TYPE_ERASER

    fun handle(event: MotionEvent): Boolean =
        with(event) {
            val gesture = editor.gesture
            val isShiftPressed = metaState and android.view.KeyEvent.META_SHIFT_ON != 0
            val i = actionIndex
            when (actionMasked) {
                MotionEvent.ACTION_DOWN,
                MotionEvent.ACTION_POINTER_DOWN -> {
                    if (actionMasked == MotionEvent.ACTION_DOWN) {
                        pointer = -1
                        pinching = false
                        stylus = false
                    }
                    if (stylus && !pen(i)) return true
                    if (
                        getToolType(i) == MotionEvent.TOOL_TYPE_MOUSE &&
                            buttonState and MotionEvent.BUTTON_SECONDARY != 0
                    ) {
                        gesture.cancel()
                        if (editor.presenting == null && !editor.readOnly) {
                            val at = editor.camera.world(point(i), editor.size)
                            val target = editor.scene.hit(at, 9f / editor.camera.zoom)
                            if (target == null) editor.clearSelection()
                            else if (target.id !in editor.selection)
                                editor.select(setOf(target.id), groups = target.cell == null)
                            editor.panel = Panel.Arrange
                        }
                        return true
                    }
                    if (pointerCount >= 2 && !pen(i)) {
                        gesture.cancel()
                        pinching = true
                        focus = (point(0) + point(1)) / 2f
                        span = (point(1) - point(0)).length
                        return true
                    }
                    pointer = getPointerId(i)
                    stylus = pen(i)
                    pinching = false
                    last = point(i)
                    val pan =
                        editor.panHeld ||
                            (editor.penOnly && getToolType(i) == MotionEvent.TOOL_TYPE_FINGER) ||
                            buttonState and MotionEvent.BUTTON_TERTIARY != 0
                    val erase =
                        getToolType(i) == MotionEvent.TOOL_TYPE_ERASER ||
                            buttonState and MotionEvent.BUTTON_STYLUS_PRIMARY != 0
                    gesture.begin(
                        last,
                        getPressure(i).takeIf { stylus },
                        eventTime,
                        pan,
                        erase,
                        isShiftPressed,
                    )
                }
                MotionEvent.ACTION_MOVE -> {
                    if (pinching) {
                        if (pointerCount >= 2 && editor.presenting == null) {
                            val next = (point(0) + point(1)) / 2f
                            val distance = (point(1) - point(0)).length
                            if (span > 1f && distance > 1f) {
                                editor.camera =
                                    editor.camera.transform(
                                        focus,
                                        next,
                                        distance / span,
                                        editor.size,
                                    )
                            }
                            focus = next
                            span = distance
                        }
                        return true
                    }
                    val p = findPointerIndex(pointer)
                    if (p < 0) return true
                    for (t in 0 until historySize) {
                        gesture.move(
                            Pt(getHistoricalX(p, t) / density, getHistoricalY(p, t) / density),
                            getHistoricalPressure(p, t).takeIf { stylus },
                            isShiftPressed,
                            historical = true,
                        )
                    }
                    last = point(p)
                    gesture.move(last, getPressure(p).takeIf { stylus }, isShiftPressed)
                }
                MotionEvent.ACTION_CANCEL -> {
                    gesture.cancel()
                    pointer = -1
                    stylus = false
                    pinching = false
                }
                MotionEvent.ACTION_UP,
                MotionEvent.ACTION_POINTER_UP -> {
                    if (!pinching && getPointerId(i) == pointer) {
                        if (
                            android.os.Build.VERSION.SDK_INT >= 33 &&
                                flags and MotionEvent.FLAG_CANCELED != 0
                        ) {
                            gesture.cancel()
                        } else {
                            if (last != point(i))
                                gesture.move(
                                    point(i),
                                    getPressure(i).takeIf { stylus },
                                    isShiftPressed,
                                )
                            gesture.end(point(i), eventTime, isShiftPressed)
                        }
                        pointer = -1
                        stylus = false
                    }
                    if (actionMasked == MotionEvent.ACTION_UP) pinching = false
                }
                else -> return false
            }
            return true
        }
}
