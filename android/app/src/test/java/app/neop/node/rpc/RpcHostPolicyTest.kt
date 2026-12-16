package app.neop.node.rpc

import app.neop.node.rpc.RpcHostPolicy.Verdict
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class RpcHostPolicyTest {

    private fun allowed(url: String) = RpcHostPolicy.check(url) == Verdict.Allowed

    @Test
    fun allowsLanLoopbackAndLocalNamesOverHttp() {
        listOf(
            "http://192.168.1.20:48332",
            "http://10.0.2.2:48332",
            "http://172.16.0.5:48332",
            "http://172.31.255.1:48332",
            "http://127.0.0.1:48332",
            "http://localhost:48332",
            "http://node.local:48332",
            "http://169.254.10.1:48332",
            "http://100.64.0.1:48332",
            "http://[::1]:48332",
            "http://[fd12:3456::1]:48332",
            "http://[fe80::1]:48332",
        ).forEach { assertTrue(it, allowed(it)) }
    }

    @Test
    fun refusesPublicAndNamedHostsOverHttp() {
        listOf(
            "http://8.8.8.8:48332",
            "http://172.32.0.1:48332",
            "http://100.128.0.1:48332",
            "http://example.com:48332",
            "http://node.local.example.com:48332",
            "http://[2001:db8::1]:48332",
        ).forEach { assertTrue(it, RpcHostPolicy.check(it) is Verdict.Rejected) }
    }

    @Test
    fun allowsHttpsAnywhere() {
        assertTrue(allowed("https://node.example.com:48332"))
    }

    @Test
    fun refusesMalformedInput() {
        listOf("", "   ", "ftp://192.168.1.1:1", "192.168.1.20:48332", "http://192.168.1.20", "http://user:pw@192.168.1.20:48332", "http://:48332")
            .forEach { assertTrue("'$it'", RpcHostPolicy.check(it) is Verdict.Rejected) }
    }

    @Test
    fun rejectsOutOfRangeOctets() {
        assertEquals(false, RpcHostPolicy.isLocalHost("192.168.1.300"))
    }
}
