package app.neop.node.rpc

import java.net.InetAddress
import java.net.URI

/**
 * Decides whether the app may talk to an RPC endpoint.
 *
 * bitcoind speaks plain HTTP, so the platform allows cleartext traffic. This policy narrows that:
 * `https` is always allowed, and `http` only to loopback, private, link-local and CGNAT
 * addresses and to `.local` / `localhost` names. Hostnames are never resolved here, so the check
 * cannot be steered by DNS.
 */
object RpcHostPolicy {

    sealed interface Verdict {
        data object Allowed : Verdict
        data class Rejected(val reason: String) : Verdict
    }

    fun check(rawUrl: String): Verdict {
        val url = rawUrl.trim()
        if (url.isEmpty()) return Verdict.Rejected("Enter the RPC URL, for example http://192.168.1.20:48332")
        val uri = try {
            URI(url)
        } catch (e: Exception) {
            return Verdict.Rejected("Not a valid URL")
        }
        val scheme = uri.scheme?.lowercase()
        if (scheme != "http" && scheme != "https") return Verdict.Rejected("Use an http:// or https:// URL")
        if (uri.userInfo != null) return Verdict.Rejected("Put the user and password in their own fields, not in the URL")
        val host = uri.host?.removePrefix("[")?.removeSuffix("]")?.lowercase()
            ?: return Verdict.Rejected("The URL has no host")
        if (uri.port == -1) return Verdict.Rejected("Include the RPC port, for example :48332")
        if (scheme == "https") return Verdict.Allowed
        return if (isLocalHost(host)) {
            Verdict.Allowed
        } else {
            Verdict.Rejected("Plain http is only allowed to a LAN, loopback or .local address. Use https or a LAN address.")
        }
    }

    internal fun isLocalHost(host: String): Boolean {
        if (host == "localhost" || host.endsWith(".local")) return true
        parseIpLiteral(host)?.let { return isPrivateAddress(it) }
        return false
    }

    private fun parseIpLiteral(host: String): ByteArray? {
        if (host.matches(Regex("""\d{1,3}(\.\d{1,3}){3}"""))) {
            val octets = host.split('.').map { it.toInt() }
            if (octets.any { it > 255 }) return null
            return ByteArray(4) { octets[it].toByte() }
        }
        if (host.contains(':') && host.matches(Regex("""[0-9a-f:.%]+"""))) {
            // An IPv6 literal. InetAddress does not query DNS for a literal.
            return try {
                InetAddress.getByName(host.substringBefore('%')).address
            } catch (e: Exception) {
                null
            }
        }
        return null
    }

    private fun isPrivateAddress(bytes: ByteArray): Boolean {
        fun u(i: Int) = bytes[i].toInt() and 0xff
        return when (bytes.size) {
            4 -> u(0) == 127 ||
                u(0) == 10 ||
                (u(0) == 172 && u(1) in 16..31) ||
                (u(0) == 192 && u(1) == 168) ||
                (u(0) == 169 && u(1) == 254) ||
                (u(0) == 100 && u(1) in 64..127)
            16 -> {
                val loopback = bytes.copyOfRange(0, 15).all { it == 0.toByte() } && bytes[15] == 1.toByte()
                val ula = (u(0) and 0xfe) == 0xfc
                val linkLocal = u(0) == 0xfe && (u(1) and 0xc0) == 0x80
                loopback || ula || linkLocal
            }
            else -> false
        }
    }
}
