package app.neop.node.node

import app.neop.node.rpc.HttpReply
import app.neop.node.rpc.HttpTransport
import app.neop.node.rpc.RpcClient
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NodeBackendTest {

    private val chain = """
        {"chain":"testnet4","blocks":169000,"headers":169010,"bestblockhash":"00000000aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
         "difficulty":1.5,"time":1766000000,"verificationprogress":0.9999,"initialblockdownload":false,
         "size_on_disk":123456789,"pruned":true,"pruneheight":168000,"warnings":["Check your clock"]}
    """.trimIndent()
    private val network = """
        {"version":290501,"subversion":"/Satoshi:29.5.1/Knots:20260508/","protocolversion":70016,"networkactive":true,
         "connections":3,"connections_in":1,"connections_out":2,"warnings":""}
    """.trimIndent()
    private val peers = """
        [{"id":7,"addr":"10.0.0.2:48333","network":"ipv4","subver":"/Satoshi:29.5.1/","inbound":false,"connection_type":"outbound-full-relay",
          "pingtime":0.0123,"bytessent":1000,"bytesrecv":2000,"synced_headers":169010,"synced_blocks":169000},
         {"id":3,"addr":"[::1]:1","network":"ipv6","subver":"","inbound":true,"bytessent":1,"bytesrecv":2}]
    """.trimIndent()
    private val mempool = """{"loaded":true,"size":12,"bytes":3400,"usage":9000,"maxmempool":300000000,"mempoolminfee":0.00001}"""

    private fun backend(results: List<String?>, errors: Map<Int, String> = emptyMap()): RemoteRpcBackend {
        val transport = HttpTransport { _, _, body ->
            val req = JSONArray(body)
            val reply = JSONArray()
            for (i in 0 until req.length()) {
                val id = req.getJSONObject(i).getInt("id")
                val o = JSONObject().put("id", id)
                if (errors.containsKey(id)) {
                    o.put("result", JSONObject.NULL).put("error", JSONObject().put("code", -1).put("message", errors[id]))
                } else {
                    o.put("result", org.json.JSONTokener(results[id]).nextValue()).put("error", JSONObject.NULL)
                }
                reply.put(o)
            }
            HttpReply(200, reply.toString())
        }
        return RemoteRpcBackend(RpcClient("http://127.0.0.1:1", "u", "p", transport), "test")
    }

    @Test
    fun parsesEveryPanel() = runBlocking {
        val snap = backend(listOf(chain, network, peers, mempool, "86400")).snapshot()
        val c = snap.chain!!
        assertEquals("testnet4", c.chain)
        assertEquals(169_000, c.blocks)
        assertTrue(c.pruned)
        assertEquals(168_000L, c.pruneHeight)
        assertEquals(listOf("Check your clock"), c.warnings)
        assertFalse(c.initialBlockDownload)
        val n = snap.network!!
        assertEquals("/Satoshi:29.5.1/Knots:20260508/", n.subVersion)
        assertEquals(2, n.connectionsOut)
        assertTrue(n.warnings.isEmpty())
        assertEquals(listOf(3L, 7L), snap.peers!!.map { it.id })
        assertEquals(12L, snap.peers!![1].pingMs)
        assertNull(snap.peers!![0].pingMs)
        assertEquals(12L, snap.mempool!!.size)
        assertEquals(86_400L, snap.uptimeSeconds)
        assertTrue(snap.failures.isEmpty())
    }

    @Test
    fun aFailedCallLeavesOtherPanelsIntact() = runBlocking {
        val snap = backend(listOf(chain, network, peers, null, "5"), errors = mapOf(3 to "Mempool disabled")).snapshot()
        assertNotNull(snap.chain)
        assertNull(snap.mempool)
        assertEquals(listOf("getmempoolinfo: Mempool disabled"), snap.failures)
    }

    @Test
    fun warningsAcceptStringOrArray() {
        assertEquals(listOf("x"), parseWarnings("x"))
        assertEquals(emptyList<String>(), parseWarnings(""))
        assertEquals(listOf("a", "b"), parseWarnings(JSONArray(listOf("a", "", "b"))))
        assertEquals(emptyList<String>(), parseWarnings(null))
    }
}
