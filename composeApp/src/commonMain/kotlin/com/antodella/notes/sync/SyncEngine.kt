package com.antodella.notes.sync

import com.antodella.notes.data.NotesRepository
import com.antodella.notes.data.SettingsRepository
import com.antodella.notes.util.newId
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.request.get
import io.ktor.client.request.header
import io.ktor.client.request.put
import io.ktor.client.request.setBody
import io.ktor.http.ContentType
import io.ktor.http.HttpHeaders
import io.ktor.http.contentType
import kotlinx.datetime.Clock

class SyncEngine(
    private val client: HttpClient,
    private val repo: NotesRepository,
    private val settings: SettingsRepository,
) {
    fun deviceId(): String =
        settings.get(KEY_DEVICE_ID) ?: newId().also { settings.put(KEY_DEVICE_ID, it) }

    suspend fun syncNow(): Result<String> = runCatching {
        val base = settings.get(KEY_SERVER_URL)?.trim()?.trimEnd('/')
            ?: error("URL server non configurato (Impostazioni)")
        val token = settings.get(KEY_TOKEN)?.trim()
            ?: error("Token non configurato (Impostazioni)")

        val since = settings.get(KEY_LAST_SYNC)?.toLongOrNull() ?: 0L
        val response = client.get(ApiRoutes.sync(base, since)) {
            header(HttpHeaders.Authorization, "Bearer $token")
        }.body<SyncResponse>()
        response.folders.forEach { repo.saveFolder(it.toModel()) }
        response.notes.forEach { repo.save(it.toModel()) }
        settings.put(KEY_LAST_SYNC, now().toString())

        val lastPush = settings.get(KEY_LAST_PUSH)?.toLongOrNull() ?: 0L
        val outgoingNotes = repo.notesChangedSince(lastPush)
        for (note in outgoingNotes) {
            client.put(ApiRoutes.note(base, note.id)) {
                header(HttpHeaders.Authorization, "Bearer $token")
                contentType(ContentType.Application.Json)
                setBody(note.toDto())
            }
        }
        val outgoingFolders = repo.foldersChangedSince(lastPush)
        for (folder in outgoingFolders) {
            client.put(ApiRoutes.folder(base, folder.id)) {
                header(HttpHeaders.Authorization, "Bearer $token")
                contentType(ContentType.Application.Json)
                setBody(folder.toDto())
            }
        }
        settings.put(KEY_LAST_PUSH, now().toString())

        "OK: ricevute ${response.notes.size} note e ${response.folders.size} cartelle, inviate ${outgoingNotes.size} note"
    }

    private fun now() = Clock.System.now().toEpochMilliseconds()

    companion object {
        const val KEY_SERVER_URL = "server_url"
        const val KEY_TOKEN = "token"
        const val KEY_DEVICE_ID = "device_id"
        const val KEY_LAST_SYNC = "last_sync"
        const val KEY_LAST_PUSH = "last_push"
    }
}
