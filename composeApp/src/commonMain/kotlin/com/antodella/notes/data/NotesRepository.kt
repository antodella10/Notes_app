package com.antodella.notes.data

import app.cash.sqldelight.coroutines.executeAsList
import app.cash.sqldelight.coroutines.executeAsOneOrNull
import com.antodella.notes.db.Folder as DbFolder
import com.antodella.notes.db.Note as DbNote
import com.antodella.notes.db.NotesDatabase
import com.antodella.notes.model.Folder
import com.antodella.notes.model.Note

interface NotesRepository {
    fun allNotes(): List<Note>
    fun noteById(id: String): Note?
    fun notesChangedSince(ts: Long): List<Note>
    fun save(note: Note)
    fun delete(id: String, deviceId: String, now: Long)
    fun allFolders(): List<Folder>
    fun foldersChangedSince(ts: Long): List<Folder>
    fun saveFolder(folder: Folder)
}

class SqlNotesRepository(private val db: NotesDatabase) : NotesRepository {

    override fun allNotes(): List<Note> =
        db.noteQueries.selectAllNotes().executeAsList().map { it.toModel() }

    override fun noteById(id: String): Note? =
        db.noteQueries.selectNoteById(id).executeAsOneOrNull()?.toModel()

    override fun notesChangedSince(ts: Long): List<Note> =
        db.noteQueries.selectNotesChangedSince(ts).executeAsList().map { it.toModel() }

    override fun save(note: Note) {
        val existing = db.noteQueries.selectNoteById(note.id).executeAsOneOrNull()
        if (existing == null || note.updatedAt >= existing.updatedAt) {
            db.noteQueries.insertOrReplaceNote(
                id = note.id,
                folder_id = note.folderId,
                title = note.title,
                content = note.content,
                updated_at = note.updatedAt,
                device_id = note.deviceId,
                deleted = note.deleted,
            )
        }
    }

    override fun delete(id: String, deviceId: String, now: Long) {
        db.noteQueries.deleteNoteById(updated_at = now, id = id)
    }

    override fun allFolders(): List<Folder> =
        db.folderQueries.selectAllFolders().executeAsList().map { it.toModel() }

    override fun foldersChangedSince(ts: Long): List<Folder> =
        db.folderQueries.selectFoldersChangedSince(ts).executeAsList().map { it.toModel() }

    override fun saveFolder(folder: Folder) {
        db.folderQueries.insertOrReplaceFolder(
            id = folder.id,
            name = folder.name,
            updated_at = folder.updatedAt,
            deleted = folder.deleted,
        )
    }

    private fun DbNote.toModel() = Note(id, folderId, title, content, updatedAt, deviceId, deleted)

    private fun DbFolder.toModel() = Folder(id, name, updatedAt, deleted)
}
