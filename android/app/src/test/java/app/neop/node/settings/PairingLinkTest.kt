package app.neop.node.settings

import app.neop.node.settings.PairingLink.Parsed
import java.net.URLEncoder
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PairingLinkTest {

    private fun enc(s: String) = URLEncoder.encode(s, "UTF-8")

    private fun link(url: String = "http://192.168.1.20:48332", user: String = "__cookie__", pass: String = "s3cret", v: String = "1") =
        "neop://pair?v=${enc(v)}&url=${enc(url)}&user=${enc(user)}&pass=${enc(pass)}"

    private fun ok(text: String) = (PairingLink.parse(text) as Parsed.Ok).link
    private fun invalid(text: String) = (PairingLink.parse(text) as? Parsed.Invalid)?.reason ?: error("expected Invalid for $text")

    @Test
    fun readsALinkScoopWouldBuild() {
        val l = ok(link())
        assertEquals("http://192.168.1.20:48332", l.url)
        assertEquals("__cookie__", l.user)
        assertEquals("s3cret", l.password)
    }

    @Test
    fun decodesAwkwardPasswords() {
        assertEquals("a b&c=d+e/é%", ok(link(pass = "a b&c=d+e/é%")).password)
        // Scoop's URLSearchParams writes a space as '+'.
        assertEquals("a b", ok("neop://pair?v=1&url=http%3A%2F%2F10.0.0.2%3A48332&user=u&pass=a+b").password)
    }

    @Test
    fun toleratesWhitespaceCaseAndUnknownKeys() {
        assertEquals("u", ok("  NEOP://pair?v=1&url=http%3A%2F%2F10.0.0.2%3A48332&user=u&pass=p&label=x\n").user)
    }

    @Test
    fun neverPrintsThePassword() {
        assertFalse(ok(link(pass = "hunter2hunter2")).toString().contains("hunter2"))
    }

    @Test
    fun refusesWhatIsNotAPairingCode() {
        listOf("", "hello", "http://192.168.1.20:48332", "neop://other?v=1", "bitcoin:bc1qxyz").forEach {
            assertTrue(it, invalid(it).contains("not a neop pairing code"))
        }
    }

    @Test
    fun refusesAddressesTheAppWouldNotUse() {
        assertTrue(invalid(link(url = "http://8.8.8.8:48332")).isNotBlank())
        assertTrue(invalid(link(url = "http://node.example.com:48332")).isNotBlank())
        assertTrue(invalid(link(url = "http://192.168.1.20")).isNotBlank())
        assertTrue(invalid(link(url = "http://u:p@192.168.1.20:48332")).isNotBlank())
        assertTrue(invalid(link(url = "")).isNotBlank())
        assertTrue(ok(link(url = "https://node.example.com:443")).url.startsWith("https://"))
    }

    @Test
    fun refusesMissingOrWrongParts() {
        assertTrue(invalid(link(user = "")).contains("no RPC user"))
        assertTrue(invalid(link(pass = "")).contains("no RPC password"))
        assertTrue(invalid(link(v = "2")).contains("version 2"))
        assertTrue(invalid("neop://pair?url=http%3A%2F%2F10.0.0.2%3A48332&user=u&pass=p").contains("no version"))
    }

    @Test
    fun refusesRepeatedKeysSoNothingIsSmuggled() {
        assertTrue(invalid(link() + "&url=" + enc("http://10.0.0.9:48332")).contains("repeats"))
    }

    @Test
    fun refusesDamagedEncodingAndHugeInput() {
        assertTrue(invalid("neop://pair?v=1&url=%ZZ&user=u&pass=p").contains("damaged"))
        assertTrue(invalid(link(pass = "x".repeat(3_000))).contains("too long"))
    }
}
