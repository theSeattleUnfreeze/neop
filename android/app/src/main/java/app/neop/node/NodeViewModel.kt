package app.neop.node

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.neop.node.node.NodeBackend
import app.neop.node.node.NodeSnapshot
import app.neop.node.node.RemoteRpcBackend
import app.neop.node.rpc.RpcClient
import app.neop.node.rpc.RpcException
import app.neop.node.rpc.RpcHostPolicy
import app.neop.node.settings.EncryptedRpcSettingsStore
import app.neop.node.settings.PairingLink
import app.neop.node.settings.RpcSettings
import app.neop.node.settings.RpcSettingsStore
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

data class DashboardState(
    val configured: Boolean = false,
    val label: String? = null,
    val snapshot: NodeSnapshot? = null,
    val updatedAtMs: Long? = null,
    val error: String? = null,
)

class NodeViewModel(app: Application) : AndroidViewModel(app) {

    private val store: RpcSettingsStore? = try {
        EncryptedRpcSettingsStore(app)
    } catch (e: Exception) {
        null
    }

    private val _settings = MutableStateFlow(store?.load() ?: RpcSettings())
    val settings: StateFlow<RpcSettings> = _settings.asStateFlow()

    private val _state = MutableStateFlow(DashboardState(configured = _settings.value.isComplete))
    val state: StateFlow<DashboardState> = _state.asStateFlow()

    val storeError: String? =
        if (store == null) "Secure storage is unavailable on this device, so credentials are not saved." else null

    private var backend: NodeBackend? = null
    private var pollJob: Job? = null

    init {
        rebuildBackend()
    }

    fun start() {
        if (pollJob?.isActive == true) return
        pollJob = viewModelScope.launch {
            while (isActive) {
                pollOnce()
                delay(AppConfig.POLL_INTERVAL_MS)
            }
        }
    }

    fun stop() {
        pollJob?.cancel()
        pollJob = null
    }

    private val _pairing = MutableStateFlow<PairingLink?>(null)

    /** A scanned or opened pairing code waiting to fill the Settings form. Never saved on its own. */
    val pairing: StateFlow<PairingLink?> = _pairing.asStateFlow()

    private val _pairingError = MutableStateFlow<String?>(null)
    val pairingError: StateFlow<String?> = _pairingError.asStateFlow()

    /** Takes the text of a QR or a neop:// link. Only offers it to the form; connecting needs a tap on Save. */
    fun offerPairing(text: String) {
        when (val parsed = PairingLink.parse(text)) {
            is PairingLink.Parsed.Ok -> {
                _pairing.value = parsed.link
                _pairingError.value = null
            }
            is PairingLink.Parsed.Invalid -> {
                _pairing.value = null
                _pairingError.value = parsed.reason
            }
        }
    }

    fun pairingConsumed() {
        _pairing.value = null
    }

    fun clearPairingError() {
        _pairingError.value = null
    }

    /** Returns an error message, or null when the settings were accepted. */
    fun save(settings: RpcSettings): String? {
        val verdict = RpcHostPolicy.check(settings.url)
        if (verdict is RpcHostPolicy.Verdict.Rejected) return verdict.reason
        if (settings.user.isBlank()) return "Enter the RPC user. For cookie login use __cookie__ and paste the cookie as the password."
        store?.save(settings)
        _settings.value = settings.copy(url = settings.url.trim(), user = settings.user.trim())
        rebuildBackend()
        _state.value = DashboardState(configured = true, label = backend?.label)
        refreshNow()
        return null
    }

    fun forget() {
        store?.clear()
        _settings.value = RpcSettings()
        backend = null
        _state.value = DashboardState()
    }

    fun refreshNow() {
        viewModelScope.launch { pollOnce() }
    }

    private fun rebuildBackend() {
        val s = _settings.value
        backend = if (s.isComplete) {
            try {
                RemoteRpcBackend(RpcClient(s.url, s.user, s.password), s.url)
            } catch (e: RpcException) {
                null
            }
        } else {
            null
        }
        _state.value = _state.value.copy(configured = backend != null, label = backend?.label)
    }

    private suspend fun pollOnce() {
        val b = backend ?: return
        try {
            val snapshot = b.snapshot()
            _state.value = DashboardState(
                configured = true,
                label = b.label,
                snapshot = snapshot,
                updatedAtMs = System.currentTimeMillis(),
                error = null,
            )
        } catch (e: CancellationException) {
            throw e
        } catch (e: RpcException) {
            _state.value = _state.value.copy(configured = true, label = b.label, error = e.message)
        } catch (e: Exception) {
            _state.value = _state.value.copy(configured = true, label = b.label, error = e.message ?: e.javaClass.simpleName)
        }
    }
}
