package app.neop.node

import android.app.Application
import android.net.Uri
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import app.neop.node.importer.ExportImporter
import app.neop.node.importer.ImportException
import app.neop.node.importer.ImportProgress
import app.neop.node.importer.StagedExport
import java.io.File
import java.io.InputStream
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class ImportUiState(
    val busy: Boolean = false,
    val progress: ImportProgress? = null,
    val message: String? = null,
    val error: String? = null,
    val staged: List<StagedExport> = emptyList(),
    val pushedArchives: List<File> = emptyList(),
    val importDirPath: String = "",
)

class ImportViewModel(private val app: Application) : AndroidViewModel(app) {

    private val importer = ExportImporter(File(app.filesDir, "node/staging"), AppConfig.ALLOWED_CHAINS)
    private val importDir: File? = app.getExternalFilesDir("import")

    private val _state = MutableStateFlow(ImportUiState(importDirPath = importDir?.absolutePath.orEmpty()))
    val state: StateFlow<ImportUiState> = _state.asStateFlow()

    @Volatile private var cancelled = false
    private var job: Job? = null

    init {
        refresh()
    }

    fun refresh() {
        viewModelScope.launch {
            val (staged, pushed) = withContext(Dispatchers.IO) {
                importer.listStaged() to
                    (importDir?.listFiles { f -> f.isFile && f.name.endsWith(".zip") }?.sortedBy { it.name } ?: emptyList())
            }
            _state.value = _state.value.copy(staged = staged, pushedArchives = pushed)
        }
    }

    fun importFromUri(uri: Uri) = startImport {
        app.contentResolver.openInputStream(uri) ?: throw ImportException("Could not open the selected file")
    }

    fun importFromFile(file: File) = startImport { file.inputStream() }

    fun cancel() {
        cancelled = true
    }

    fun delete(staged: StagedExport) {
        viewModelScope.launch(Dispatchers.IO) {
            importer.delete(staged)
            refresh()
        }
    }

    private fun startImport(opener: () -> InputStream) {
        if (_state.value.busy) return
        cancelled = false
        _state.value = _state.value.copy(busy = true, progress = null, message = null, error = null)
        job = viewModelScope.launch(Dispatchers.IO) {
            try {
                val staged = opener().use { stream ->
                    importer.import(
                        stream,
                        onProgress = { p -> _state.value = _state.value.copy(progress = p) },
                        isCancelled = { cancelled },
                    )
                }
                _state.value = _state.value.copy(
                    busy = false,
                    progress = null,
                    message = "Verified and staged ${staged.manifest.chain} at height ${staged.manifest.tipHeight}. " +
                        "${staged.manifest.files.size} files match the manifest.",
                )
            } catch (e: CancellationException) {
                throw e
            } catch (e: ImportException) {
                _state.value = _state.value.copy(busy = false, progress = null, error = e.message)
            } catch (e: Exception) {
                _state.value = _state.value.copy(busy = false, progress = null, error = e.message ?: e.javaClass.simpleName)
            }
            refresh()
        }
    }
}
