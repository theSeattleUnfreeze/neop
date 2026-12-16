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
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import app.neop.node.ImportUiState
import app.neop.node.importer.StagedExport
import java.io.File

@Composable
fun ImportScreen(
    state: ImportUiState,
    onPick: () -> Unit,
    onImportPushed: (File) -> Unit,
    onCancel: () -> Unit,
    onDelete: (StagedExport) -> Unit,
    onRefresh: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier.verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Section("Receive an export") {
            Text(
                "Receives the pruned datadir zip made on your PC. The app checks every file against " +
                    "manifest.json (size and SHA-256) before it keeps anything. Wallets and config files are refused.",
            )
            Button(onClick = onPick, enabled = !state.busy) { Text("Choose export zip") }
            Text("Or copy it over USB with adb:", style = MaterialTheme.typography.bodySmall)
            Text(
                "adb push export.zip ${state.importDirPath.ifBlank { "<app files>/import" }}/",
                style = MaterialTheme.typography.bodySmall,
                fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
            )
            OutlinedButton(onClick = onRefresh, enabled = !state.busy) { Text("Look for pushed files") }
            state.pushedArchives.forEach { file ->
                KeyValue(file.name, Format.bytes(file.length()))
                OutlinedButton(onClick = { onImportPushed(file) }, enabled = !state.busy) { Text("Verify and stage ${file.name}") }
            }
        }

        if (state.busy) {
            Section("Verifying") {
                val p = state.progress
                if (p != null && p.bytesTotal > 0) {
                    LinearProgressIndicator(
                        progress = { (p.bytesDone.toDouble() / p.bytesTotal).coerceIn(0.0, 1.0).toFloat() },
                        modifier = Modifier.fillMaxWidth(),
                    )
                    KeyValue("Done", "${Format.bytes(p.bytesDone)} of ${Format.bytes(p.bytesTotal)}")
                    p.currentFile?.let { KeyValue("File", it, mono = true) }
                } else {
                    LinearProgressIndicator(Modifier.fillMaxWidth())
                    Text("Reading the manifest…")
                }
                OutlinedButton(onClick = onCancel) { Text("Cancel") }
            }
        }

        state.error?.let {
            Section("Import failed", container = MaterialTheme.colorScheme.errorContainer) {
                Text(it, color = MaterialTheme.colorScheme.onErrorContainer)
                Text("Nothing was kept from this attempt.", style = MaterialTheme.typography.bodySmall)
            }
        }
        state.message?.let { Section("Done") { Text(it) } }

        Section("Staged exports") {
            if (state.staged.isEmpty()) Text("None yet.")
            state.staged.forEach { staged ->
                val m = staged.manifest
                KeyValue("Network", m.chain)
                KeyValue("Tip", "${Format.count(m.tipHeight)}  ${Format.shortHash(m.tipHash)}", mono = true)
                KeyValue("Pruned from", Format.count(m.pruneHeight))
                KeyValue("Knots", m.knotsVersion)
                KeyValue("UTXO hash", Format.shortHash(m.utxoHash), mono = true)
                KeyValue("Files", "${m.files.size}, ${Format.bytes(m.totalBytes)}")
                OutlinedButton(onClick = { onDelete(staged) }, enabled = !state.busy) { Text("Delete") }
            }
        }
    }
}
