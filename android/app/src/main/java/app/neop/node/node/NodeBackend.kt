package app.neop.node.node

import app.neop.node.rpc.RpcCall
import app.neop.node.rpc.RpcClient
import org.json.JSONArray
import org.json.JSONObject

/**
 * Where the dashboard gets its numbers. Today the only implementation talks to a node
 * somewhere else over RPC. A later `LocalKnotsBackend` will point the same calls at a Knots
 * process on this phone, and the screens will not change.
 */
interface NodeBackend {
    val label: String
    suspend fun snapshot(): NodeSnapshot
}

class RemoteRpcBackend(
    private val client: RpcClient,
    override val label: String,
) : NodeBackend {

    override suspend fun snapshot(): NodeSnapshot {
        val results = client.batch(
            listOf(
                RpcCall("getblockchaininfo"),
                RpcCall("getnetworkinfo"),
                RpcCall("getpeerinfo"),
                RpcCall("getmempoolinfo"),
                RpcCall("uptime"),
            ),
        )
        val failures = ArrayList<String>()
        fun <T> pick(index: Int, name: String, parse: (Any) -> T?): T? {
            val result = results[index]
            result.exceptionOrNull()?.let {
                failures += "$name: ${it.message}"
                return null
            }
            val value = result.getOrNull() ?: return null
            return parse(value)
        }
        return NodeSnapshot(
            chain = pick(0, "getblockchaininfo") { (it as? JSONObject)?.let(ChainInfo::parse) },
            network = pick(1, "getnetworkinfo") { (it as? JSONObject)?.let(NetworkInfo::parse) },
            peers = pick(2, "getpeerinfo") { (it as? JSONArray)?.let(PeerInfo::parseAll) },
            mempool = pick(3, "getmempoolinfo") { (it as? JSONObject)?.let(MempoolInfo::parse) },
            uptimeSeconds = pick(4, "uptime") { (it as? Number)?.toLong() },
            failures = failures,
        )
    }
}
