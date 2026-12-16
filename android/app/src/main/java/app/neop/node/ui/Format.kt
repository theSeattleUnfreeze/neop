package app.neop.node.ui

import java.util.Locale

object Format {
    fun bytes(value: Long): String {
        if (value < 1024) return "$value B"
        val units = arrayOf("KiB", "MiB", "GiB", "TiB")
        var v = value.toDouble()
        var i = -1
        while (v >= 1024 && i < units.lastIndex) {
            v /= 1024
            i++
        }
        return String.format(Locale.US, if (v >= 100) "%.0f %s" else "%.1f %s", v, units[i])
    }

    fun duration(totalSeconds: Long): String {
        if (totalSeconds < 0) return "-"
        val d = totalSeconds / 86_400
        val h = (totalSeconds % 86_400) / 3_600
        val m = (totalSeconds % 3_600) / 60
        val s = totalSeconds % 60
        return when {
            d > 0 -> "${d}d ${h}h"
            h > 0 -> "${h}h ${m}m"
            m > 0 -> "${m}m ${s}s"
            else -> "${s}s"
        }
    }

    fun ago(epochSeconds: Long, nowSeconds: Long): String =
        if (epochSeconds <= 0) "-" else duration((nowSeconds - epochSeconds).coerceAtLeast(0)) + " ago"

    fun percent(fraction: Double): String = String.format(Locale.US, "%.2f%%", fraction.coerceIn(0.0, 1.0) * 100.0)

    fun shortHash(hash: String): String = if (hash.length <= 16) hash else hash.take(8) + "…" + hash.takeLast(8)

    fun count(value: Long): String = String.format(Locale.US, "%,d", value)

    fun difficulty(value: Double): String = when {
        value >= 1e12 -> String.format(Locale.US, "%.2f T", value / 1e12)
        value >= 1e9 -> String.format(Locale.US, "%.2f G", value / 1e9)
        value >= 1e6 -> String.format(Locale.US, "%.2f M", value / 1e6)
        value >= 1e3 -> String.format(Locale.US, "%.2f k", value / 1e3)
        else -> String.format(Locale.US, "%.4f", value)
    }
}
