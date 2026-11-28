package com.antodella.notes.sync

import com.antodella.notes.model.Folder
import com.antodella.notes.model.Note
import kotlinx.serialization.Serializable

object ApiRoutes {
    fun sync(baseUrl: String, since: Long) = "$baseUrl/api/sync?since=$since"
    fun note(baseUrl: String, id: String) = "$baseUrl/api/notes/$id"
    fun folder(baseUrl: String, id: String) = "$baseUrl/api/folders/$id"
}

@Serializable
data class NoteDto(
    val id: String,
    val folder_id: String,
    val title: String,
    val content: String,
    val updated_at: Long,
    val device_id: String,
    val deleted: Boolean,
) {
    fun toModel() = Note(id, folderId, title, content, updatedAt, deviceId, deleted)
}

fun Note.toDto() = NoteDto(id, folderId, title, content, updatedAt, deviceId, deleted)

@Serializable
data class FolderDto(
    val id: String,
    val name: String,
    val updated_at: Long,
    val deleted: Boolean,
) {
    fun toModel() = Folder(id, name, updatedAt, deleted)
}

fun Folder.toDto() = FolderDto(id, name, updatedAt, deleted)

@Serializable
data class SyncResponse(
    val notes: List<NoteDto> = emptyList(),
    val folders: List<FolderDto> = emptyList(),
)
