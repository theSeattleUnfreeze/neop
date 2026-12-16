package app.neop.node.node

import org.json.JSONArray
import org.json.JSONObject

data class ChainInfo(
    val chain: String,
    val blocks: Long,
    val headers: Long,
    val bestBlockHash: String,
    val difficulty: Double,
    val blockTime: Long,
    val verificationProgress: Double,
    val initialBlockDownload: Boolean,
    val sizeOnDisk: Long,
    val pruned: Boolean,
    val pruneHeight: Long?,
    val warnings: List<String>,
) {
    companion object {
        fun parse(o: JSONObject) = ChainInfo(
            chain = o.optString("chain"),
            blocks = o.optLong("blocks"),
            headers = o.optLong("headers"),
            bestBlockHash = o.optString("bestblockhash"),
            difficulty = o.optDouble("difficulty", 0.0),
            blockTime = o.optLong("time"),
            verificationProgress = o.optDouble("verificationprogress", 0.0),
            initialBlockDownload = o.optBoolean("initialblockdownload"),
            sizeOnDisk = o.optLong("size_on_disk"),
            pruned = o.optBoolean("pruned"),
            pruneHeight = if (o.has("pruneheight")) o.optLong("pruneheight") else null,
            warnings = parseWarnings(o.opt("warnings")),
        )
    }
}

data class NetworkInfo(
    val version: Long,
    val subVersion: String,
    val protocolVersion: Long,
    val networkActive: Boolean,
    val connections: Int,
    val connectionsIn: Int,
    val connectionsOut: Int,
    val warnings: List<String>,
) {
    companion object {
        fun parse(o: JSONObject) = NetworkInfo(
            version = o.optLong("version"),
            subVersion = o.optString("subversion"),
            protocolVersion = o.optLong("protocolversion"),
            networkActive = o.optBoolean("networkactive", true),
            connections = o.optInt("connections"),
            connectionsIn = o.optInt("connections_in"),
            connectionsOut = o.optInt("connections_out"),
            warnings = parseWarnings(o.opt("warnings")),
        )
    }
}

data class PeerInfo(
    val id: Long,
    val address: String,
    val network: String,
    val subVersion: String,
    val inbound: Boolean,
    val connectionType: String,
    val pingMs: Long?,
    val bytesSent: Long,
    val bytesReceived: Long,
    val syncedHeaders: Long,
    val syncedBlocks: Long,
) {
    companion object {
        fun parse(o: JSONObject) = PeerInfo(
            id = o.optLong("id"),
            address = o.optString("addr"),
            network = o.optString("network"),
            subVersion = o.optString("subver"),
            inbound = o.optBoolean("inbound"),
            connectionType = o.optString("connection_type"),
            pingMs = if (o.has("pingtime")) Math.round(o.optDouble("pingtime") * 1000.0) else null,
            bytesSent = o.optLong("bytessent"),
            bytesReceived = o.optLong("bytesrecv"),
            syncedHeaders = o.optLong("synced_headers", -1),
            syncedBlocks = o.optLong("synced_blocks", -1),
        )

        fun parseAll(a: JSONArray): List<PeerInfo> =
            (0 until a.length()).mapNotNull { a.optJSONObject(it)?.let(::parse) }.sortedBy { it.id }
    }
}

data class MempoolInfo(
    val loaded: Boolean,
    val size: Long,
    val bytes: Long,
    val usage: Long,
    val maxMempool: Long,
    val minFeeBtcPerKvB: Double,
) {
    companion object {
        fun parse(o: JSONObject) = MempoolInfo(
            loaded = o.optBoolean("loaded", true),
            size = o.optLong("size"),
            bytes = o.optLong("bytes"),
            usage = o.optLong("usage"),
            maxMempool = o.optLong("maxmempool"),
            minFeeBtcPerKvB = o.optDouble("mempoolminfee", 0.0),
        )
    }
}

/** One poll of the node. A field is null when that single call failed. */
data class NodeSnapshot(
    val chain: ChainInfo?,
    val network: NetworkInfo?,
    val peers: List<PeerInfo>?,
    val mempool: MempoolInfo?,
    val uptimeSeconds: Long?,
    val failures: List<String>,
)

/** `warnings` is a string on older nodes and an array of strings on newer ones. */
internal fun parseWarnings(value: Any?): List<String> = when (value) {
    is String -> if (value.isBlank()) emptyList() else listOf(value)
    is JSONArray -> (0 until value.length()).map { value.optString(it) }.filter { it.isNotBlank() }
    else -> emptyList()
}
