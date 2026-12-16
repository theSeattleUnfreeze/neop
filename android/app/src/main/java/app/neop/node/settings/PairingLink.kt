package app.neop.node.settings

import app.neop.node.rpc.RpcHostPolicy
import java.net.URLDecoder

/**
 * What a Scoop pairing QR carries: `neop://pair?v=1&url=…&user=…&pass=…`.
 *
 * Reading one never connects or saves anything. It only fills the Settings form, so a
 * stray link or QR cannot repoint the app without the person tapping Save on a
 * screen that shows the address.
 */
class PairingLink(val url: String, val user: String, val password: String) {

    // No data class: its generated toString would print the password.
    override fun toString() = "PairingLink(url=$url, user=$user, password=***)"

    sealed interface Parsed {
        data class Ok(val link: PairingLink) : Parsed
        data class Invalid(val reason: String) : Parsed
    }

    companion object {
        private const val PREFIX = "neop://pair?"
        private const val MAX_LENGTH = 2_000

        fun parse(text: String): Parsed {
            val raw = text.trim()
            if (raw.length > MAX_LENGTH) return Parsed.Invalid("That code is too long to be a neop pairing code.")
            if (!raw.startsWith(PREFIX, ignoreCase = true)) return Parsed.Invalid("That is not a neop pairing code.")
            val params = HashMap<String, String>()
            try {
                for (pair in raw.substring(PREFIX.length).split('&')) {
                    if (pair.isEmpty()) continue
                    val eq = pair.indexOf('=')
                    val key = URLDecoder.decode(if (eq < 0) pair else pair.substring(0, eq), "UTF-8")
                    val value = if (eq < 0) "" else URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
                    if (params.put(key, value) != null) return Parsed.Invalid("The pairing code repeats \"$key\".")
                }
            } catch (e: IllegalArgumentException) {
                return Parsed.Invalid("The pairing code is damaged. Show it again and rescan.")
            }
            when (val version = params["v"]) {
                "1" -> Unit
                null -> return Parsed.Invalid("The pairing code has no version.")
                else -> return Parsed.Invalid("This code is version $version. Update the app to read it.")
            }
            val url = params["url"]?.trim().orEmpty()
            val verdict = RpcHostPolicy.check(url)
            if (verdict is RpcHostPolicy.Verdict.Rejected) return Parsed.Invalid(verdict.reason)
            val user = params["user"]?.trim().orEmpty()
            if (user.isEmpty()) return Parsed.Invalid("The pairing code has no RPC user.")
            val password = params["pass"].orEmpty()
            if (password.isEmpty()) return Parsed.Invalid("The pairing code has no RPC password.")
            return Parsed.Ok(PairingLink(url, user, password))
        }
    }
}
