package com.dyldraw.cloud

import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.core.graphics.createBitmap
import com.dyldraw.editor.*
import com.dyldraw.model.*
import com.dyldraw.storage.decodePicture
import java.io.ByteArrayOutputStream
import java.util.Base64

fun thumbnail(board: Board, art: Artwork): String {
    val bitmap = createBitmap(320, 210)
    val box = requireNotNull(board.scene.visible.bounds()).expand(16f)
    val canvas = Canvas(bitmap)
    canvas.drawColor(color(board.meta.background))
    canvas.translate(160f, 105f)
    val scale = minOf(320f / box.width, 210f / box.height)
    canvas.scale(scale, scale)
    canvas.translate(-box.center.x, -box.center.y)
    val images =
        board.scene.files
            .mapNotNull { (id, picture) -> decodePicture(picture, 192)?.let { id to it } }
            .toMap()
    Renderer(art)
        .draw(canvas, board.scene, box, images = images, background = board.meta.background)
    val output = ByteArrayOutputStream()
    bitmap.compress(Bitmap.CompressFormat.PNG, 100, output)
    bitmap.recycle()
    return "data:image/png;base64," + Base64.getEncoder().encodeToString(output.toByteArray())
}
