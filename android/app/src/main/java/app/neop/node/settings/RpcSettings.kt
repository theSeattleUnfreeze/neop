package app.neop.node.settings

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

data class RpcSettings(
    val url: String = "",
    val user: String = "",
    val password: String = "",
) {
    val isComplete: Boolean get() = url.isNotBlank() && user.isNotBlank()
}

interface RpcSettingsStore {
    fun load(): RpcSettings
    fun save(settings: RpcSettings)
    fun clear()
}

/**
 * Keeps the RPC credentials in Keystore-backed encrypted preferences. They never leave the
 * device: backups and device transfer are disabled in the manifest.
 */
class EncryptedRpcSettingsStore(context: Context) : RpcSettingsStore {
    private val prefs: SharedPreferences = run {
        val appContext = context.applicationContext
        val masterKey = MasterKey.Builder(appContext)
            .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
            .build()
        EncryptedSharedPreferences.create(
            appContext,
            "rpc_settings",
            masterKey,
            EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
            EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM,
        )
    }

    override fun load() = RpcSettings(
        url = prefs.getString(KEY_URL, "").orEmpty(),
        user = prefs.getString(KEY_USER, "").orEmpty(),
        password = prefs.getString(KEY_PASSWORD, "").orEmpty(),
    )

    override fun save(settings: RpcSettings) {
        prefs.edit()
            .putString(KEY_URL, settings.url.trim())
            .putString(KEY_USER, settings.user.trim())
            .putString(KEY_PASSWORD, settings.password)
            .apply()
    }

    override fun clear() {
        prefs.edit().clear().apply()
    }

    private companion object {
        const val KEY_URL = "url"
        const val KEY_USER = "user"
        const val KEY_PASSWORD = "password"
    }
}
