package app.neop.node.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.neop.node.DashboardState
import kotlinx.coroutines.delay

@Composable
fun DashboardScreen(
    state: DashboardState,
    stagedExports: Int,
    onRefresh: () -> Unit,
    onOpenSettings: () -> Unit,
    onScan: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val nowMs by produceState(System.currentTimeMillis()) {
        while (true) {
            value = System.currentTimeMillis()
            delay(1_000)
        }
    }
    Column(
        modifier.verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        if (!state.configured) {
            Section("No node configured") {
                Text("Point the app at a Knots node on your network to see its peers and chain state.")
                Button(onClick = onScan) { Text("Scan QR from Scoop") }
                OutlinedButton(onClick = onOpenSettings) { Text("Enter it by hand") }
            }
        } else {
            ConnectionCard(state, nowMs, onRefresh)
            state.snapshot?.let { snap ->
                snap.chain?.let { ChainCard(it, nowMs / 1000) }
                snap.network?.let { NetworkCard(it, snap.uptimeSeconds) }
                snap.mempool?.let { MempoolCard(it) }
            }
        }
        LocalNodeCard(stagedExports)
    }
}

@Composable
private fun ConnectionCard(state: DashboardState, nowMs: Long, onRefresh: () -> Unit) {
    val failed = state.error != null
    Section(
        "Connection",
        container = if (failed) MaterialTheme.colorScheme.errorContainer else MaterialTheme.colorScheme.surfaceContainerHigh,
    ) {
        KeyValue("Node", state.label ?: "-", mono = true)
        val status = when {
            failed -> "Disconnected"
            state.updatedAtMs == null -> "Connecting…"
            else -> "Live, updated ${Format.duration((nowMs - state.updatedAtMs) / 1000)} ago"
        }
        KeyValue("Status", status)
        state.error?.let { Text(it, color = MaterialTheme.colorScheme.onErrorContainer) }
        state.snapshot?.failures?.forEach {
            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
        }
        OutlinedButton(onClick = onRefresh) { Text("Refresh now") }
    }
}

@Composable
private fun ChainCard(c: app.neop.node.node.ChainInfo, nowSeconds: Long) {
    Section("Chain") {
        KeyValue("Network", c.chain)
        KeyValue("Blocks", Format.count(c.blocks))
        KeyValue("Headers", Format.count(c.headers))
        KeyValue("Sync", if (c.initialBlockDownload) "Initial block download" else "Caught up")
        LinearProgressIndicator(
            progress = { c.verificationProgress.coerceIn(0.0, 1.0).toFloat() },
            modifier = Modifier.fillMaxWidth(),
        )
        KeyValue("Verification", Format.percent(c.verificationProgress))
        KeyValue("Best block", Format.shortHash(c.bestBlockHash), mono = true)
        KeyValue("Block time", Format.ago(c.blockTime, nowSeconds))
        KeyValue("Difficulty", Format.difficulty(c.difficulty))
        KeyValue("Disk", Format.bytes(c.sizeOnDisk))
        KeyValue(
            "Pruned",
            if (c.pruned) "Yes, from block ${Format.count(c.pruneHeight ?: 0)}" else "No (full archive)",
        )
        c.warnings.forEach { Text(it, color = MaterialTheme.colorScheme.error) }
    }
}

@Composable
private fun NetworkCard(n: app.neop.node.node.NetworkInfo, uptime: Long?) {
    Section("Network") {
        KeyValue("Software", n.subVersion.trim('/'))
        KeyValue("Protocol", n.protocolVersion.toString())
        KeyValue("Peers", "${n.connections} (${n.connectionsOut} out, ${n.connectionsIn} in)")
        KeyValue("Networking", if (n.networkActive) "Active" else "Paused")
        uptime?.let { KeyValue("Uptime", Format.duration(it)) }
        n.warnings.forEach { Text(it, color = MaterialTheme.colorScheme.error) }
    }
}

@Composable
private fun MempoolCard(m: app.neop.node.node.MempoolInfo) {
    Section("Mempool") {
        KeyValue("Transactions", Format.count(m.size))
        KeyValue("Size", Format.bytes(m.bytes))
        KeyValue("Memory", "${Format.bytes(m.usage)} of ${Format.bytes(m.maxMempool)}")
        if (!m.loaded) Text("Still loading from disk", style = MaterialTheme.typography.bodySmall)
    }
}

@Composable
private fun LocalNodeCard(stagedExports: Int) {
    Section("On-device node") {
        Text(
            "Not included in this build. This version reads a node over RPC and verifies pruned exports " +
                "so they are ready when Knots runs on this phone.",
            style = MaterialTheme.typography.bodyMedium,
        )
        KeyValue("Verified exports staged", stagedExports.toString())
    }
}
