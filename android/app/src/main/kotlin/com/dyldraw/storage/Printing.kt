package com.dyldraw.storage

import android.content.Context
import android.os.Bundle
import android.os.CancellationSignal
import android.os.OperationCanceledException
import android.os.ParcelFileDescriptor
import android.print.*
import android.print.pdf.PrintedPdfDocument
import com.dyldraw.editor.Artwork
import com.dyldraw.model.Board
import java.io.OutputStream
import kotlinx.coroutines.*

/** Print the board as it was when the sheet opened, even if the workspace has since changed. */
class BoardPrintAdapter(
    private val context: Context,
    private val board: Board,
    private val art: Artwork,
) : PrintDocumentAdapter() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var attributes: PrintAttributes? = null

    override fun onLayout(
        oldAttributes: PrintAttributes?,
        newAttributes: PrintAttributes,
        cancellationSignal: CancellationSignal,
        callback: LayoutResultCallback,
        extras: Bundle?,
    ) {
        if (cancellationSignal.isCanceled) {
            callback.onLayoutCancelled()
            return
        }
        attributes = newAttributes
        val info =
            PrintDocumentInfo.Builder(safeName(board.meta.name) + ".pdf")
                .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                .setPageCount(maxOf(1, board.scene.slides.size))
                .build()
        callback.onLayoutFinished(info, newAttributes != oldAttributes)
    }

    override fun onWrite(
        pages: Array<out PageRange>,
        destination: ParcelFileDescriptor,
        cancellationSignal: CancellationSignal,
        callback: WriteResultCallback,
    ) {
        scope.launch {
            try {
                val spec = requireNotNull(attributes)
                val written =
                    withContext(Dispatchers.IO) {
                        ParcelFileDescriptor.AutoCloseOutputStream(destination).use {
                            renderPrintPages(
                                context,
                                board,
                                art,
                                spec,
                                pages,
                                it,
                                cancellationSignal,
                            )
                        }
                    }
                if (cancellationSignal.isCanceled) callback.onWriteCancelled()
                else callback.onWriteFinished(written)
            } catch (_: OperationCanceledException) {
                callback.onWriteCancelled()
            } catch (_: CancellationException) {
                callback.onWriteCancelled()
            } catch (_: Exception) {
                callback.onWriteFailed("Couldn't prepare this drawing. Try exporting a PDF.")
            }
        }
    }

    override fun onFinish() {
        scope.cancel()
    }
}

internal fun renderPrintPages(
    context: Context,
    board: Board,
    art: Artwork,
    attributes: PrintAttributes,
    pages: Array<out PageRange>,
    output: OutputStream,
    signal: CancellationSignal,
): Array<PageRange> {
    signal.throwIfCanceled()
    val renderer = DrawExport(Export(board, Format.Pdf), art)
    val ranges = mutableListOf<PageRange>()
    val doc = PrintedPdfDocument(context, attributes)
    try {
        val content = doc.pageContentRect
        for ((i, rect) in renderer.pages.withIndex()) {
            if (pages.none { i >= it.start && i <= it.end }) continue
            signal.throwIfCanceled()
            val page = doc.startPage(i)
            try {
                renderer.render(
                    page.canvas,
                    rect,
                    board.scene.slides.isNotEmpty(),
                    content.width(),
                    content.height(),
                )
            } finally {
                doc.finishPage(page)
            }
            val previous = ranges.lastOrNull()
            if (previous != null && previous.end + 1 == i)
                ranges[ranges.lastIndex] = PageRange(previous.start, i)
            else ranges.add(PageRange(i, i))
        }
        require(ranges.isNotEmpty())
        signal.throwIfCanceled()
        doc.writeTo(output)
    } finally {
        doc.close()
    }
    return ranges.toTypedArray()
}
