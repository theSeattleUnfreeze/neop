package app.neop.node.importer

import java.io.File
import java.io.IOException
import java.io.InputStream
import java.security.MessageDigest
import java.util.zip.ZipException
import java.util.zip.ZipInputStream

data class ImportProgress(val currentFile: String?, val bytesDone: Long, val bytesTotal: Long)

data class StagedExport(val dir: File, val manifest: ExportManifest) {
    val datadir: File get() = File(dir, "datadir")
}

/**
 * Verifies and stages a pruned datadir export. The archive is read as a stream in one pass,
 * so it is never copied whole. Layout:
 *
 * ```
 * manifest.json            must be the first entry
 * datadir/blocks/...
 * datadir/chainstate/...
 * ```
 *
 * Every entry must be listed in the manifest with the declared size and SHA-256. Nothing
 * outside `blocks/` and `chainstate/` is accepted, so a wallet or a config file in the archive
 * is a failure, not something that gets ignored. The result is moved into place only after
 * every file has verified, so a failed import leaves no usable datadir behind.
 */
class ExportImporter(
    private val stagingRoot: File,
    private val allowedChains: Set<String>,
    private val reserveBytes: Long = 1L shl 30,
    private val freeSpace: () -> Long = { stagingRoot.usableSpace },
) {

    fun listStaged(): List<StagedExport> {
        val dirs = stagingRoot.listFiles { f -> f.isDirectory && !f.name.endsWith(PARTIAL) } ?: return emptyList()
        return dirs.mapNotNull { dir ->
            if (!File(dir, READY).isFile) return@mapNotNull null
            try {
                StagedExport(dir, ExportManifest.parse(File(dir, MANIFEST).readText(), allowedChains))
            } catch (e: Exception) {
                null
            }
        }.sortedBy { it.dir.name }
    }

    fun delete(staged: StagedExport) {
        staged.dir.deleteRecursively()
    }

    fun import(
        input: InputStream,
        onProgress: (ImportProgress) -> Unit = {},
        isCancelled: () -> Boolean = { false },
    ): StagedExport {
        stagingRoot.mkdirs()
        var partial: File? = null
        return try {
            ZipInputStream(input.buffered(BUFFER)).use { zip ->
                val first = zip.nextEntry ?: throw ImportException("The archive is empty")
                if (first.name != MANIFEST || first.isDirectory) {
                    throw ImportException("manifest.json must be the first entry in the archive")
                }
                val manifest = ExportManifest.parse(readLimited(zip, MAX_MANIFEST_BYTES), allowedChains)
                val needed = manifest.totalBytes + reserveBytes
                val free = freeSpace()
                if (free < needed) {
                    throw ImportException(
                        "Not enough free space: need ${needed / MIB} MiB including a reserve, have ${free / MIB} MiB",
                    )
                }
                val expected = manifest.files.associateBy { it.path }
                val dir = File(stagingRoot, manifest.id + PARTIAL)
                partial = dir
                dir.deleteRecursively()
                val datadir = File(dir, "datadir")
                datadir.mkdirs()
                val datadirCanonical = datadir.canonicalPath + File.separator

                val seen = HashSet<String>()
                var done = 0L
                while (true) {
                    val entry = zip.nextEntry ?: break
                    val name = entry.name
                    if (name == MANIFEST) throw ImportException("manifest.json appears twice")
                    if (!name.startsWith("datadir/")) throw ImportException("Unexpected entry: $name")
                    if (entry.isDirectory) continue
                    val rel = name.removePrefix("datadir/")
                    val declared = expected[rel]
                        ?: throw ImportException("Not in the manifest, refusing: $rel")
                    if (!seen.add(rel)) throw ImportException("File appears twice: $rel")
                    val target = File(datadir, rel)
                    if (!target.canonicalPath.startsWith(datadirCanonical)) {
                        throw ImportException("Path escapes the datadir: $rel")
                    }
                    target.parentFile?.mkdirs()
                    val digest = MessageDigest.getInstance("SHA-256")
                    var size = 0L
                    target.outputStream().use { out ->
                        val buf = ByteArray(BUFFER)
                        while (true) {
                            if (isCancelled()) throw ImportException("Cancelled")
                            val n = zip.read(buf)
                            if (n < 0) break
                            size += n
                            if (size > declared.size) throw ImportException("$rel is larger than the manifest says")
                            digest.update(buf, 0, n)
                            out.write(buf, 0, n)
                            done += n
                            onProgress(ImportProgress(rel, done, manifest.totalBytes))
                        }
                    }
                    if (size != declared.size) throw ImportException("$rel is smaller than the manifest says")
                    if (digest.digest().toHex() != declared.sha256) throw ImportException("Checksum mismatch: $rel")
                }
                val missing = expected.keys - seen
                if (missing.isNotEmpty()) {
                    throw ImportException("Archive is missing ${missing.size} file(s), for example ${missing.sorted().first()}")
                }
                File(dir, MANIFEST).writeText(manifestText(manifest))
                File(dir, READY).writeText("ok\n")
                val finalDir = File(stagingRoot, manifest.id)
                finalDir.deleteRecursively()
                if (!dir.renameTo(finalDir)) throw ImportException("Could not move the verified export into place")
                partial = null
                StagedExport(finalDir, manifest)
            }
        } catch (e: ImportException) {
            throw e
        } catch (e: ZipException) {
            throw ImportException("Not a readable zip archive: ${e.message}")
        } catch (e: IOException) {
            throw ImportException("Read or write failed: ${e.message ?: e.javaClass.simpleName}")
        } finally {
            partial?.deleteRecursively()
        }
    }

    private fun readLimited(zip: ZipInputStream, limit: Int): String {
        val out = java.io.ByteArrayOutputStream()
        val buf = ByteArray(8192)
        while (true) {
            val n = zip.read(buf)
            if (n < 0) break
            if (out.size() + n > limit) throw ImportException("manifest.json is larger than ${limit / MIB} MiB")
            out.write(buf, 0, n)
        }
        return out.toString(Charsets.UTF_8.name())
    }

    private fun manifestText(m: ExportManifest): String =
        org.json.JSONObject()
            .put("schema", m.schema)
            .put("chain", m.chain)
            .put("knots_version", m.knotsVersion)
            .put("tip", org.json.JSONObject().put("height", m.tipHeight).put("hash", m.tipHash))
            .put("prune_height", m.pruneHeight)
            .put("utxo_hash", m.utxoHash)
            .put(
                "files",
                org.json.JSONArray(
                    m.files.map {
                        org.json.JSONObject().put("path", it.path).put("size", it.size).put("sha256", it.sha256)
                    },
                ),
            )
            .toString()

    companion object {
        const val MANIFEST = "manifest.json"
        private const val READY = "READY"
        private const val PARTIAL = ".partial"
        private const val BUFFER = 1 shl 16
        private const val MIB = 1L shl 20
        private const val MAX_MANIFEST_BYTES = 16 shl 20
    }
}

internal fun ByteArray.toHex(): String {
    val hex = "0123456789abcdef"
    val sb = StringBuilder(size * 2)
    for (b in this) {
        sb.append(hex[(b.toInt() shr 4) and 0xf]).append(hex[b.toInt() and 0xf])
    }
    return sb.toString()
}
