package app.neop.node.rpc

import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.util.Base64
import kotlinx.coroutines.runBlocking
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

class RpcClientTest {
    private lateinit var server: HttpServer
    private var lastAuth: String? = null
    private var lastBody: String? = null
    private var status = 200
    private var responder: (JSONArray) -> String = { "[]" }

    private val port get() = server.address.port

    @Before
    fun start() {
        server = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0)
        server.createContext("/") { ex ->
            lastAuth = ex.requestHeaders.getFirst("Authorization")
            lastBody = ex.requestBody.readBytes().decodeToString()
            val out = responder(JSONArray(lastBody)).toByteArray()
            ex.sendResponseHeaders(status, out.size.toLong())
            ex.responseBody.use { it.write(out) }
        }
        server.start()
    }

    @After
    fun stop() = server.stop(0)

    private fun client(user: String = "u", pw: String = "p") = RpcClient("http://127.0.0.1:$port", user, pw)

    @Test
    fun sendsBasicAuthAndBatchesCalls() = runBlocking {
        responder = { req ->
            JSONArray().also { arr ->
                for (i in 0 until req.length()) {
                    arr.put(JSONObject().put("id", req.getJSONObject(i).getInt("id")).put("result", i * 10).put("error", JSONObject.NULL))
                }
            }.toString()
        }
        val results = client("alice", "s3cret").batch(listOf(RpcCall("getblockcount"), RpcCall("uptime")))
        assertEquals(0, results[0].getOrThrow())
        assertEquals(10, results[1].getOrThrow())
        assertEquals("Basic " + Base64.getEncoder().encodeToString("alice:s3cret".toByteArray()), lastAuth)
        assertEquals("getblockcount", JSONArray(lastBody).getJSONObject(0).getString("method"))
    }

    @Test
    fun oneFailedCallDoesNotSinkTheBatch() = runBlocking {
        responder = {
            """[{"id":0,"result":5,"error":null},{"id":1,"result":null,"error":{"code":-32601,"message":"Method not found"}}]"""
        }
        val results = client().batch(listOf(RpcCall("a"), RpcCall("b")))
        assertEquals(5, results[0].getOrThrow())
        assertEquals("Method not found", results[1].exceptionOrNull()?.message)
    }

    @Test
    fun explainsAuthenticationFailure() {
        status = 401
        responder = { "" }
        val e = runCatching { runBlocking { client().call("getblockcount") } }.exceptionOrNull()
        assertTrue(e is RpcException)
        assertEquals(401, (e as RpcException).code)
        assertTrue(e.message!!.contains("user and password"))
    }

    @Test
    fun surfacesWarmupErrorFromSingleObjectReply() {
        status = 500
        responder = { """{"result":null,"error":{"code":-28,"message":"Loading block index…"},"id":null}""" }
        val e = runCatching { runBlocking { client().call("getblockchaininfo") } }.exceptionOrNull() as RpcException
        assertEquals(-28, e.code)
        assertTrue(e.message!!.startsWith("Loading block index"))
    }

    @Test
    fun refusesPublicHttpEndpointWithoutConnecting() {
        val e = runCatching { RpcClient("http://8.8.8.8:48332", "u", "p") }.exceptionOrNull()
        assertTrue(e is RpcException)
    }

    @Test
    fun reportsConnectionRefused() {
        val closed = HttpServer.create(InetSocketAddress("127.0.0.1", 0), 0).also { it.start() }
        val p = closed.address.port
        closed.stop(0)
        val e = runCatching { runBlocking { RpcClient("http://127.0.0.1:$p", "u", "p").call("uptime") } }.exceptionOrNull()
        assertTrue(e is RpcException)
        assertTrue(e!!.message!!.contains("refused"))
    }
}
