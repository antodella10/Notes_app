package com.antodella.notes.data

import app.cash.sqldelight.coroutines.executeAsOneOrNull
import com.antodella.notes.db.NotesDatabase

class SettingsRepository(private val db: NotesDatabase) {
    fun get(key: String): String? = db.metaQueries.selectMeta(key).executeAsOneOrNull()

    fun put(key: String, value: String) {
        db.metaQueries.putMeta(key, value)
    }
}
