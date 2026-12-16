package app.neop.node

/**
 * Build-time limits for the spike.
 *
 * The Knots chain is validated on Testnet4 before anything touches mainnet, so only
 * Testnet4 exports are accepted. Adding "main" here is a deliberate, reviewed change.
 */
object AppConfig {
    val ALLOWED_CHAINS: Set<String> = setOf("testnet4")
    const val POLL_INTERVAL_MS: Long = 5_000
}
