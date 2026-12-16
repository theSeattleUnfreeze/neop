package app.neop.node.rpc

import java.io.IOException
import java.net.ConnectException
import java.net.HttpURLConnection
import java.net.SocketTimeoutException
import java.net.URL
import java.net.UnknownHostException
import java.util.Base64
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONException
import org.json.JSONObject

class RpcException(message: String, val code: Int? = null) : Exception(message)

data class RpcCall(val method: String, val params: JSONArray = JSONArray())

/** Raw HTTP exchange, split out so tests can use a plain local server or a fake. */
fun interface HttpTransport {
    fun post(url: String, authorization: String, body: String): HttpReply
}

data class HttpReply(val status: Int, val body: String)

class UrlConnectionTransport(
    private val connectTimeoutMs: Int = 4_000,
    private val readTimeoutMs: Int = 20_000,
) : HttpTransport {
    override fun post(url: String, authorization: String, body: String): HttpReply {
        val conn = URL(url).openConnection() as HttpURLConnection
        try {
            conn.requestMethod = "POST"
            conn.connectTimeout = connectTimeoutMs
            conn.readTimeout = readTimeoutMs
            conn.doOutput = true
            conn.instanceFollowRedirects = false
            conn.setRequestProperty("Content-Type", "application/json")
            conn.setRequestProperty("Authorization", authorization)
            conn.outputStream.use { it.write(body.toByteArray(Charsets.UTF_8)) }
            val status = conn.responseCode
            val stream = if (status in 200..299) conn.inputStream else conn.errorStream
            val text = stream?.bufferedReader(Charsets.UTF_8)?.use { it.readText() }.orEmpty()
            return HttpReply(status, text)
        } finally {
            conn.disconnect()
        }
    }
}

/**
 * Minimal bitcoind JSON-RPC client. Credentials are sent as HTTP basic auth. For cookie
 * authentication use the user `__cookie__` and the cookie text as the password.
 */
class RpcClient(
    private val endpoint: String,
    user: String,
    password: String,
    private val transport: HttpTransport = UrlConnectionTransport(),
) {
    private val authorization: String =
        "Basic " + Base64.getEncoder().encodeToString("$user:$password".toByteArray(Charsets.UTF_8))

    init {
        val verdict = RpcHostPolicy.check(endpoint)
        if (verdict is RpcHostPolicy.Verdict.Rejected) throw RpcException(verdict.reason)
    }

    suspend fun call(method: String, params: JSONArray = JSONArray()): Any? =
        batch(listOf(RpcCall(method, params))).single().getOrThrow()

    /** One HTTP request for several calls. Each result succeeds or fails on its own. */
    suspend fun batch(calls: List<RpcCall>): List<Result<Any?>> = withContext(Dispatchers.IO) {
        val request = JSONArray()
        calls.forEachIndexed { index, call ->
            request.put(
                JSONObject()
                    .put("jsonrpc", "1.0")
                    .put("id", index)
                    .put("method", call.method)
                    .put("params", call.params),
            )
        }
        val reply = try {
            transport.post(endpoint, authorization, request.toString())
        } catch (e: ConnectException) {
            throw RpcException("Connection refused. Is the node running and listening on that address and port?")
        } catch (e: SocketTimeoutException) {
            throw RpcException("Timed out. Check the address, the port and the firewall.")
        } catch (e: UnknownHostException) {
            throw RpcException("Unknown host")
        } catch (e: IOException) {
            throw RpcException("Network error: ${e.message ?: e.javaClass.simpleName}")
        }
        when (reply.status) {
            401 -> throw RpcException("Authentication failed. Check the RPC user and password.", 401)
            403 -> throw RpcException("The node refused this address. Check rpcallowip and rpcbind.", 403)
            404 -> throw RpcException("Not found. The URL may point at the wrong service or port.", 404)
        }
        val parsed = try {
            JSONArray(reply.body)
        } catch (e: JSONException) {
            // Some failures (for example a warming-up node) answer with one JSON object.
            val single = try {
                JSONObject(reply.body)
            } catch (e2: JSONException) {
                throw RpcException("Unexpected answer from the node (HTTP ${reply.status})", reply.status)
            }
            throw errorOf(single) ?: RpcException("Unexpected answer from the node (HTTP ${reply.status})", reply.status)
        }
        val byId = HashMap<Int, JSONObject>()
        for (i in 0 until parsed.length()) {
            val item = parsed.optJSONObject(i) ?: continue
            byId[item.optInt("id", -1)] = item
        }
        calls.indices.map { index ->
            val item = byId[index]
            when {
                item == null -> Result.failure(RpcException("The node did not answer ${calls[index].method}"))
                errorOf(item) != null -> Result.failure(errorOf(item)!!)
                else -> Result.success(item.opt("result").takeUnless { it === JSONObject.NULL })
            }
        }
    }

    private fun errorOf(obj: JSONObject): RpcException? {
        val err = obj.optJSONObject("error") ?: return null
        return RpcException(err.optString("message", "RPC error"), err.optInt("code"))
    }
}
