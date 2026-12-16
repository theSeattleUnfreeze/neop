package app.neop.node

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.neop.node.ui.DashboardScreen
import app.neop.node.ui.ImportScreen
import app.neop.node.ui.NeopTheme
import app.neop.node.ui.PeersScreen
import app.neop.node.ui.SettingsScreen

private enum class Tab(val label: String) {
    Dashboard("Node"),
    Peers("Peers"),
    Import("Import"),
    Settings("Settings"),
}

class MainActivity : ComponentActivity() {
    private val nodeVm: NodeViewModel by viewModels()
    private val importVm: ImportViewModel by viewModels()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            NeopTheme { App(nodeVm, importVm) }
        }
    }
}

@Composable
private fun App(nodeVm: NodeViewModel, importVm: ImportViewModel) {
    var tab by rememberSaveable { mutableStateOf(Tab.Dashboard) }
    val dashboard by nodeVm.state.collectAsStateWithLifecycle()
    val settings by nodeVm.settings.collectAsStateWithLifecycle()
    val imports by importVm.state.collectAsStateWithLifecycle()

    // Poll only while the app is on screen.
    LifecycleEventEffect(Lifecycle.Event.ON_START) { nodeVm.start() }
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) { nodeVm.stop() }

    val picker = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) importVm.importFromUri(uri)
    }

    Scaffold(
        bottomBar = {
            NavigationBar {
                Tab.entries.forEach { t ->
                    NavigationBarItem(
                        selected = tab == t,
                        onClick = { tab = t },
                        icon = {},
                        label = { Text(t.label) },
                        alwaysShowLabel = true,
                    )
                }
            }
        },
    ) { padding ->
        val modifier = Modifier.padding(padding)
        when (tab) {
            Tab.Dashboard -> DashboardScreen(
                state = dashboard,
                stagedExports = imports.staged.size,
                onRefresh = nodeVm::refreshNow,
                onOpenSettings = { tab = Tab.Settings },
                modifier = modifier,
            )
            Tab.Peers -> PeersScreen(dashboard, modifier)
            Tab.Import -> ImportScreen(
                state = imports,
                onPick = { picker.launch(arrayOf("application/zip", "application/octet-stream")) },
                onImportPushed = importVm::importFromFile,
                onCancel = importVm::cancel,
                onDelete = importVm::delete,
                onRefresh = importVm::refresh,
                modifier = modifier,
            )
            Tab.Settings -> SettingsScreen(
                current = settings,
                storeError = nodeVm.storeError,
                onSave = { s ->
                    nodeVm.save(s).also { err -> if (err == null) tab = Tab.Dashboard }
                },
                onForget = nodeVm::forget,
                modifier = modifier,
            )
        }
    }
}
