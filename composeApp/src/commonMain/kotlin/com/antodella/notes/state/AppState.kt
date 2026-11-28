package com.antodella.notes.state

import app.cash.sqldelight.api.SqlDriver
import com.antodella.notes.data.NotesRepository
import com.antodella.notes.data.SettingsRepository
import com.antodella.notes.data.SqlNotesRepository
import com.antodella.notes.db.NotesDatabase
import com.antodella.notes.math.BasicMathEngine
import com.antodella.notes.math.MathEngine
import com.antodella.notes.model.Folder
import com.antodella.notes.model.Note
import com.antodella.notes.sync.SyncEngine
import com.antodella.notes.util.newId
import io.ktor.client.HttpClient
import io.ktor.client.engine.cio.CIO
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch
import kotlinx.datetime.Clock
import kotlinx.serialization.json.Json

class AppState(driver: SqlDriver) {
    private val db = NotesDatabase(driver)
    val settings = SettingsRepository(db)
    val repo: NotesRepository = SqlNotesRepository(db)
    private val http = HttpClient(CIO) {
        install(ContentNegotiation) {
            json(Json { ignoreUnknownKeys = true })
        }
    }
    val sync = SyncEngine(http, repo, settings)
    val math: MathEngine = BasicMathEngine()

    val notes = MutableStateFlow<List<Note>>(emptyList())
    val folders = MutableStateFlow<List<Folder>>(emptyList())
    val themeMode = MutableStateFlow(settings.get("theme") ?: "system")
    val accentHex = MutableStateFlow(settings.get("accent") ?: "FF6750A4")
    val fontScale = MutableStateFlow(settings.get("font_scale")?.toFloatOrNull() ?: 1f)
    val syncInfo = MutableStateFlow("")

    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    fun now(): Long = Clock.System.now().toEpochMilliseconds()

    fun deviceId(): String = sync.deviceId()

    fun refresh() {
        notes.value = repo.allNotes()
        folders.value = repo.allFolders()
    }

    fun createNote(folderId: String): String {
        val id = newId()
        repo.save(
            Note(
                id = id,
                folderId = folderId,
                title = "",
                content = "",
                updatedAt = now(),
                deviceId = deviceId(),
            )
        )
        refresh()
        return id
    }

    fun saveNote(note: Note) {
        repo.save(note.copy(updatedAt = now(), deviceId = deviceId()))
        refresh()
    }

    fun deleteNote(id: String) {
        repo.delete(id, deviceId(), now())
        refresh()
    }

    fun createFolder(name: String): String {
        val id = newId()
        repo.saveFolder(Folder(id, name, now()))
        refresh()
        return id
    }

    fun syncNow() {
        scope.launch {
            syncInfo.value = "Sincronizzazione in corso…"
            syncInfo.value = sync.syncNow().getOrElse { e -> "Errore sync: ${e.message}" }
            refresh()
        }
    }

    fun setTheme(mode: String) {
        themeMode.value = mode
        settings.put("theme", mode)
    }

    fun setAccent(hex: String) {
        accentHex.value = hex
        settings.put("accent", hex)
    }

    fun setFontScale(scale: Float) {
        fontScale.value = scale
        settings.put("font_scale", scale.toString())
    }
}
