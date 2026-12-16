package app.neop.node.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import app.neop.node.settings.PairingLink
import app.neop.node.settings.RpcSettings

@Composable
fun SettingsScreen(
    current: RpcSettings,
    storeError: String?,
    onSave: (RpcSettings) -> String?,
    onForget: () -> Unit,
    pairing: PairingLink?,
    pairingError: String?,
    onPairingConsumed: () -> Unit,
    onDismissPairingError: () -> Unit,
    onScan: () -> Unit,
    modifier: Modifier = Modifier,
) {
    var url by rememberSaveable(current.url) { mutableStateOf(current.url) }
    var user by rememberSaveable(current.user) { mutableStateOf(current.user) }
    // The password is not saved in instance state, only in the encrypted store.
    var password by remember(current.password) { mutableStateOf(current.password) }
    var error by remember { mutableStateOf<String?>(null) }
    var fromCode by remember { mutableStateOf(false) }

    // A code only fills the form. The person checks the address and taps Save.
    LaunchedEffect(pairing) {
        if (pairing != null) {
            url = pairing.url
            user = pairing.user
            password = pairing.password
            error = null
            fromCode = true
            onPairingConsumed()
        }
    }

    Column(
        modifier.verticalScroll(rememberScrollState()).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Section("Pair with Scoop") {
            Text("Scoop's Stack page can show a QR with this node's address and login. Scan it, check the address below, then save.")
            Button(onClick = {
                onDismissPairingError()
                onScan()
            }) { Text("Scan QR") }
            pairingError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            if (fromCode) Text("Filled from a pairing code. Check the address, then tap Save and connect.")
        }
        Section("Node RPC") {
            Text("The node to read from. Use your PC's LAN address now, or 127.0.0.1 once Knots runs on this phone.")
            OutlinedTextField(
                value = url,
                onValueChange = { url = it; fromCode = false },
                label = { Text("Node URL") },
                placeholder = { Text("http://192.168.1.20:48332") },
                singleLine = true,
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri),
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = user,
                onValueChange = { user = it },
                label = { Text("RPC user") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = password,
                onValueChange = { password = it },
                label = { Text("RPC password") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                modifier = Modifier.fillMaxWidth(),
            )
            error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            storeError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
            Button(onClick = { error = onSave(RpcSettings(url, user, password)) }) { Text("Save and connect") }
            OutlinedButton(onClick = {
                onForget()
                url = ""
                user = ""
                password = ""
                error = null
            }) { Text("Forget credentials") }
        }
        Section("On the node's machine") {
            Text("Set these in the node's config, then restart it:", style = MaterialTheme.typography.bodyMedium)
            Text(
                "server=1\nrpcbind=<LAN address of that machine>\nrpcallowip=<this phone's LAN address>/32",
                fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace,
                style = MaterialTheme.typography.bodySmall,
            )
            Text(
                "Cookie login also works: user __cookie__, password is the text after the colon in the .cookie file. " +
                    "Plain http is accepted only on a LAN, loopback or .local address.",
                style = MaterialTheme.typography.bodySmall,
            )
        }
    }
}
