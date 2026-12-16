package app.neop.node.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.neop.node.DashboardState
import app.neop.node.node.PeerInfo

@Composable
fun PeersScreen(state: DashboardState, modifier: Modifier = Modifier) {
    val peers = state.snapshot?.peers
    when {
        !state.configured -> Message("Configure a node connection first.", modifier)
        peers == null -> Message(state.error ?: "Waiting for the first answer from the node…", modifier)
        peers.isEmpty() -> Message("The node has no peers.", modifier)
        else -> LazyColumn(
            modifier,
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            items(peers, key = { it.id }) { PeerCard(it) }
        }
    }
}

@Composable
private fun Message(text: String, modifier: Modifier) {
    Column(modifier.padding(16.dp)) { Text(text, style = MaterialTheme.typography.bodyLarge) }
}

@Composable
private fun PeerCard(p: PeerInfo) {
    Section(p.address.ifBlank { "Peer ${p.id}" }) {
        KeyValue("Software", p.subVersion.trim('/').ifBlank { "-" })
        val kind = p.connectionType.ifBlank { if (p.inbound) "inbound" else "outbound" }
        KeyValue("Link", "$kind · ${p.network}")
        KeyValue("Ping", p.pingMs?.let { "$it ms" } ?: "-")
        KeyValue("Traffic", "${Format.bytes(p.bytesReceived)} in, ${Format.bytes(p.bytesSent)} out")
        if (p.syncedHeaders >= 0) {
            KeyValue("Peer has", "headers ${Format.count(p.syncedHeaders)}, blocks ${Format.count(p.syncedBlocks)}")
        }
    }
}
