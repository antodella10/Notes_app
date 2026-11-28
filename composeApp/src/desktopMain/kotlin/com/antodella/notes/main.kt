package com.antodella.notes

import androidx.compose.runtime.remember
import androidx.compose.ui.window.Window
import androidx.compose.ui.window.application
import app.cash.sqldelight.driver.jdbc.sqlite.JdbcSqliteDriver
import com.antodella.notes.db.NotesDatabase
import com.antodella.notes.state.AppState
import com.antodella.notes.ui.App

fun main() = application {
    val driver = JdbcSqliteDriver("jdbc:sqlite:notes.db")
    NotesDatabase.Schema.create(driver)
    Window(onCloseRequest = ::exitApplication, title = "Notes") {
        val state = remember { AppState(driver) }
        App(state)
    }
}
