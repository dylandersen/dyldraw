package com.dyldraw

import com.dyldraw.model.*
import java.util.Locale
import org.junit.Assert.*
import org.junit.Test

class FormattingTest {
    @Test
    fun spellingListsAndNotesUseTheWebsiteRules() {
        val text = "THE quick fox and the HOUND. end!\nÉCOLE"
        assertEquals(
            "The Quick Fox and the Hound. End!\nÉcole",
            TextChange.Title.apply(text, Locale.US),
        )
        assertEquals(
            "The quick fox and the hound. End!\nÉcole",
            TextChange.Sentence.apply(text, Locale.US),
        )
        val list = TextChange.Numbers.apply("• Ship\n\n- Test\n– Write")
        assertEquals("1. Ship\n\n2. Test\n3. Write", list)
        val bullets = TextChange.Bullets.apply(list)
        assertEquals("Ship\n\nTest\nWrite", TextChange.Bullets.apply(bullets))
        val notes = stickyNotes(bullets)
        assertEquals(
            listOf("Ship", "Test", "Write"),
            notes.filter { it.type == "text" }.map { it.text },
        )
        assertEquals(200, stickyNotes("Idea\n".repeat(201)).count { it.isShape })
        assertEquals("#aabbcc", hexColor("  #aBc "))
        assertNull(hexColor("#ff0000;"))
    }

    @Test
    fun looksPreservePhotographyTextAndOpacity() {
        val label =
            writing("Note", Pt.Zero, Style(stroke = "#ffffff", opacity = 45, fontSize = 34f))
        val photo = Item("image", label.rect)
        val shape = Item("rectangle", label.rect)
        for (look in Look.entries) {
            assertEquals(
                label.copy(style = label.style.copy(stroke = look.preset.stroke)),
                look.apply(label),
            )
            assertEquals(photo, look.apply(photo))
        }
        assertEquals("cross-hatch", Look.Blueprint.apply(shape).style.fillStyle)
        assertEquals(4f, Look.Marker.apply(shape).style.width, .01f)
    }

    @Test
    fun pastedItemsPreserveRelationshipsWithoutOverwritingFiles() {
        val photo = Picture("p", "image/png", "data:image/png;base64,QUJD")
        val other = photo.copy(dataUrl = "data:image/png;base64,REVG")
        val sticky = note(Pt.Zero, "Copy me")
        val image = Item("image", sticky.first().rect, fileId = photo.id)
        val source =
            Scene(sticky + image + connector(sticky.first(), image), mapOf(photo.id to photo))
        val parsed = requireNotNull(readClipboardScene(source.clipboardText()))
        val pasted = parsed.copyTo(mapOf(other.id to other))
        assertTrue(pasted.visible.ids().intersect(source.visible.ids()).isEmpty())
        assertEquals(other, pasted.files[photo.id])
        val duplicate = pasted.visible.first { it.type == "image" }
        assertEquals(photo.dataUrl, pasted.files[duplicate.fileId]?.dataUrl)
        val arrow = pasted.visible.first { it.type == "arrow" }
        assertEquals(duplicate.id, arrow.end)
        assertEquals("Copy me", pasted.label(requireNotNull(arrow.start))?.text)
        assertNull(readClipboardScene("""{"type":"memo"}"""))
    }

    @Test
    fun autoPasteKeepsIndentedOutlinesAndSentencesAsText() {
        assertNull(clipboardTable("Write, draw and plan"))
        assertNull(clipboardTable("Idea\n\tSketch"))
        assertEquals(4, clipboardTable("One\tTwo\nThree\tFour")!!.count { it.cell != null })
        assertEquals(2, clipboardTable("One,Two", explicit = true)!!.count { it.cell != null })
    }
}
