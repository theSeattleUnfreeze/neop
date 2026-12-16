package app.neop.node.importer

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.security.MessageDigest
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder

class ExportImporterTest {
    @get:Rule val tmp = TemporaryFolder()
    private lateinit var root: File

    private val tipHash = "0000000000000000000000000000000000000000000000000000000000000abc"
    private val utxoHash = "1111111111111111111111111111111111111111111111111111111111111111"

    @Before fun setUp() {
        root = tmp.newFolder("staging")
    }

    private fun sha(b: ByteArray) = MessageDigest.getInstance("SHA-256").digest(b).toHex()

    private fun importer(free: Long = Long.MAX_VALUE, reserve: Long = 0) =
        ExportImporter(root, setOf("testnet4"), reserve, { free })

    private val defaultFiles = linkedMapOf(
        "blocks/blk00000.dat" to "block bytes".toByteArray(),
        "blocks/index/000001.ldb" to "index bytes".toByteArray(),
        "chainstate/CURRENT" to "MANIFEST-000004\n".toByteArray(),
    )

    private fun manifestJson(
        files: Map<String, ByteArray>,
        chain: String = "testnet4",
        mutate: (JSONObject) -> Unit = {},
    ): String {
        val o = JSONObject()
            .put("schema", 1).put("chain", chain).put("knots_version", "v29.5.1.knots20260508")
            .put("tip", JSONObject().put("height", 169000).put("hash", tipHash))
            .put("prune_height", 168000).put("utxo_hash", utxoHash)
            .put(
                "files",
                JSONArray(files.map { (p, b) -> JSONObject().put("path", p).put("size", b.size).put("sha256", sha(b)) }),
            )
        mutate(o)
        return o.toString()
    }

    private fun zip(
        manifest: String?,
        entries: Map<String, ByteArray>,
        manifestFirst: Boolean = true,
        entryPrefix: String = "datadir/",
    ): ByteArray {
        val out = ByteArrayOutputStream()
        ZipOutputStream(out).use { z ->
            fun man() {
                if (manifest != null) {
                    z.putNextEntry(ZipEntry("manifest.json")); z.write(manifest.toByteArray()); z.closeEntry()
                }
            }
            if (manifestFirst) man()
            entries.forEach { (p, b) -> z.putNextEntry(ZipEntry(entryPrefix + p)); z.write(b); z.closeEntry() }
            if (!manifestFirst) man()
        }
        return out.toByteArray()
    }

    private fun run(archive: ByteArray, imp: ExportImporter = importer()) = imp.import(ByteArrayInputStream(archive))

    private fun fails(message: String, block: () -> Unit) {
        val e = runCatching(block).exceptionOrNull()
        assertTrue("expected ImportException, got $e", e is ImportException)
        assertTrue("'${e!!.message}' should contain '$message'", e.message!!.contains(message))
        assertTrue("no leftovers", root.listFiles().orEmpty().isEmpty())
    }

    @Test
    fun stagesAVerifiedExport() {
        val staged = run(zip(manifestJson(defaultFiles), defaultFiles))
        assertEquals("testnet4-169000-00000000", staged.manifest.id)
        assertEquals("block bytes", File(staged.datadir, "blocks/blk00000.dat").readText())
        assertTrue(File(staged.dir, "READY").isFile)
        assertEquals(3, staged.manifest.files.size)
        val listed = importer().listStaged()
        assertEquals(1, listed.size)
        assertEquals(staged.manifest.tipHash, listed[0].manifest.tipHash)
        assertTrue(root.listFiles().orEmpty().none { it.name.endsWith(".partial") })
    }

    @Test
    fun reportsProgress() {
        var last = 0L
        importer().import(ByteArrayInputStream(zip(manifestJson(defaultFiles), defaultFiles)), onProgress = { last = it.bytesDone })
        assertEquals(defaultFiles.values.sumOf { it.size }.toLong(), last)
    }

    @Test
    fun rejectsATamperedFileAndKeepsNothing() {
        val tampered = defaultFiles.toMutableMap().also { it["blocks/blk00000.dat"] = "block byteX".toByteArray() }
        fails("Checksum mismatch") { run(zip(manifestJson(defaultFiles), tampered)) }
    }

    @Test
    fun rejectsSizeDisagreement() {
        val bigger = defaultFiles.toMutableMap().also { it["blocks/blk00000.dat"] = "block bytes plus more".toByteArray() }
        fails("larger than the manifest") { run(zip(manifestJson(defaultFiles), bigger)) }
        val smaller = defaultFiles.toMutableMap().also { it["blocks/blk00000.dat"] = "blk".toByteArray() }
        fails("smaller than the manifest") { run(zip(manifestJson(defaultFiles), smaller)) }
    }

    @Test
    fun rejectsMissingFiles() {
        val partial = defaultFiles.toMutableMap().also { it.remove("chainstate/CURRENT") }
        fails("missing 1 file") { run(zip(manifestJson(defaultFiles), partial)) }
    }

    @Test
    fun rejectsFilesNotInTheManifest() {
        val extra = defaultFiles + ("blocks/blk00001.dat" to "x".toByteArray())
        fails("Not in the manifest") { run(zip(manifestJson(defaultFiles), extra)) }
    }

    @Test
    fun refusesWalletsAndConfigEvenIfListed() {
        listOf("wallets/w/wallet.dat", "bitcoin.conf", "settings.json", ".cookie", "blocks/../wallet.dat", "/etc/passwd", "blocks//x", "chainstate/a b").forEach { bad ->
            val files = defaultFiles + (bad to "x".toByteArray())
            fails("not allowed") { run(zip(manifestJson(files), files)) }
        }
    }

    @Test
    fun refusesZipSlipEntries() {
        val evil = mapOf("../../escape.txt" to "x".toByteArray())
        fails("Not in the manifest") { run(zip(manifestJson(defaultFiles), defaultFiles + evil)) }
        assertFalse(File(root.parentFile, "escape.txt").exists())
    }

    @Test
    fun requiresManifestFirst() {
        fails("first entry") { run(zip(manifestJson(defaultFiles), defaultFiles, manifestFirst = false)) }
        fails("first entry") { run(zip(null, defaultFiles)) }
    }

    @Test
    fun rejectsEntriesOutsideDatadir() {
        fails("Unexpected entry") { run(zip(manifestJson(defaultFiles), defaultFiles, entryPrefix = "other/")) }
    }

    @Test
    fun rejectsWrongChainAndBadManifestFields() {
        fails("not allowed in this build") { run(zip(manifestJson(defaultFiles, chain = "main"), defaultFiles)) }
        fails("tip hash") { run(zip(manifestJson(defaultFiles) { it.getJSONObject("tip").put("hash", "ABC") }, defaultFiles)) }
        fails("prune_height") { run(zip(manifestJson(defaultFiles) { it.put("prune_height", 999999) }, defaultFiles)) }
        fails("schema") { run(zip(manifestJson(defaultFiles) { it.put("schema", 2) }, defaultFiles)) }
        fails("not valid JSON") { run(zip("{nope", defaultFiles)) }
        fails("no blocks/") { val f = mapOf("chainstate/CURRENT" to "x".toByteArray()); run(zip(manifestJson(f), f)) }
    }

    @Test
    fun refusesWhenThereIsNotEnoughSpace() {
        fails("Not enough free space") { run(zip(manifestJson(defaultFiles), defaultFiles), importer(free = 5, reserve = 0)) }
    }

    @Test
    fun cancelLeavesNothingBehind() {
        val e = runCatching {
            importer().import(ByteArrayInputStream(zip(manifestJson(defaultFiles), defaultFiles)), isCancelled = { true })
        }.exceptionOrNull()
        assertTrue(e is ImportException)
        assertTrue(root.listFiles().orEmpty().isEmpty())
    }

    @Test
    fun rejectsGarbage() {
        fails("archive is empty") { importer().import(ByteArrayInputStream(ByteArray(0))) }
    }

    @Test
    fun reimportReplacesThePreviousStage() {
        run(zip(manifestJson(defaultFiles), defaultFiles))
        run(zip(manifestJson(defaultFiles), defaultFiles))
        assertEquals(1, importer().listStaged().size)
    }
}
