package app.neop.node.ui

import org.junit.Assert.assertEquals
import org.junit.Test

class FormatTest {
    @Test fun bytes() {
        assertEquals("0 B", Format.bytes(0))
        assertEquals("1023 B", Format.bytes(1023))
        assertEquals("1.0 KiB", Format.bytes(1024))
        assertEquals("1.5 MiB", Format.bytes(1_572_864))
        assertEquals("12.3 GiB", Format.bytes((12.3 * 1024 * 1024 * 1024).toLong()))
        assertEquals("123 GiB", Format.bytes(123L * 1024 * 1024 * 1024))
    }

    @Test fun duration() {
        assertEquals("5s", Format.duration(5))
        assertEquals("2m 3s", Format.duration(123))
        assertEquals("1h 1m", Format.duration(3661))
        assertEquals("2d 3h", Format.duration(2 * 86_400 + 3 * 3_600))
    }

    @Test fun agoNeverGoesNegative() {
        assertEquals("0s ago", Format.ago(100, 90))
        assertEquals("-", Format.ago(0, 90))
    }

    @Test fun misc() {
        assertEquals("99.99%", Format.percent(0.9999))
        assertEquals("100.00%", Format.percent(1.2))
        assertEquals("00000000…aaaaaaaa", Format.shortHash("00000000" + "b".repeat(48) + "aaaaaaaa"))
        assertEquals("abc", Format.shortHash("abc"))
        assertEquals("1,234,567", Format.count(1_234_567))
        assertEquals("1.50 M", Format.difficulty(1_500_000.0))
    }
}
