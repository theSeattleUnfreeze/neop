package app.neop.node.importer

import org.json.JSONException
import org.json.JSONObject

class ImportException(message: String) : Exception(message)

data class ManifestFile(val path: String, val size: Long, val sha256: String)

/**
 * Describes a pruned datadir export. The PC-side export tool writes it, and this app refuses
 * an archive that does not match it byte for byte. The format is documented in
 * `android/README.md`.
 */
data class ExportManifest(
    val schema: Int,
    val chain: String,
    val knotsVersion: String,
    val tipHeight: Long,
    val tipHash: String,
    val pruneHeight: Long,
    val utxoHash: String,
    val files: List<ManifestFile>,
) {
    val totalBytes: Long get() = files.sumOf { it.size }
    val id: String get() = "$chain-$tipHeight-${tipHash.take(8)}"

    companion object {
        const val SCHEMA = 1
        private val HEX64 = Regex("^[0-9a-f]{64}$")

        /** Only these top-level directories are ever restored. Wallets and config never are. */
        private val PATH = Regex("^(blocks|chainstate)/[A-Za-z0-9._-]+(/[A-Za-z0-9._-]+)*$")

        fun isAllowedPath(path: String): Boolean =
            PATH.matches(path) && path.split('/').none { it == "." || it == ".." }

        fun parse(text: String, allowedChains: Set<String>): ExportManifest {
            val o = try {
                JSONObject(text)
            } catch (e: JSONException) {
                throw ImportException("manifest.json is not valid JSON")
            }
            val schema = o.optInt("schema", -1)
            if (schema != SCHEMA) throw ImportException("Unsupported manifest schema $schema (this app reads $SCHEMA)")
            val chain = o.optString("chain")
            if (chain !in allowedChains) {
                throw ImportException("Chain \"$chain\" is not allowed in this build (allowed: ${allowedChains.sorted().joinToString()})")
            }
            val knots = o.optString("knots_version")
            if (knots.isBlank()) throw ImportException("manifest.json has no knots_version")
            val tip = o.optJSONObject("tip") ?: throw ImportException("manifest.json has no tip")
            val tipHeight = tip.optLong("height", -1)
            if (tipHeight < 0) throw ImportException("manifest.json tip height is missing")
            val tipHash = tip.optString("hash")
            if (!HEX64.matches(tipHash)) throw ImportException("manifest.json tip hash is not 64 lowercase hex characters")
            val pruneHeight = o.optLong("prune_height", -1)
            if (pruneHeight < 0 || pruneHeight > tipHeight) throw ImportException("manifest.json prune_height is missing or above the tip")
            val utxo = o.optString("utxo_hash")
            if (!HEX64.matches(utxo)) throw ImportException("manifest.json utxo_hash is not 64 lowercase hex characters")
            val array = o.optJSONArray("files") ?: throw ImportException("manifest.json has no files list")
            val files = ArrayList<ManifestFile>(array.length())
            val seen = HashSet<String>()
            for (i in 0 until array.length()) {
                val f = array.optJSONObject(i) ?: throw ImportException("files[$i] is not an object")
                val path = f.optString("path")
                if (!isAllowedPath(path)) throw ImportException("Path not allowed in an export: \"$path\"")
                if (!seen.add(path)) throw ImportException("Duplicate path in manifest: $path")
                val size = f.optLong("size", -1)
                if (size < 0) throw ImportException("files[$i] has no size")
                val sha = f.optString("sha256")
                if (!HEX64.matches(sha)) throw ImportException("files[$i] sha256 is not 64 lowercase hex characters")
                files += ManifestFile(path, size, sha)
            }
            if (files.none { it.path.startsWith("blocks/") }) throw ImportException("Export has no blocks/ files")
            if (files.none { it.path.startsWith("chainstate/") }) throw ImportException("Export has no chainstate/ files")
            return ExportManifest(schema, chain, knots, tipHeight, tipHash, pruneHeight, utxo, files)
        }
    }
}
