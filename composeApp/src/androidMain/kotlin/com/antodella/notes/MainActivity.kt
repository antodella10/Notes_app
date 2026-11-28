package com.antodella.notes

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.remember
import app.cash.sqldelight.driver.android.AndroidSqliteDriver
import com.antodella.notes.db.NotesDatabase
import com.antodella.notes.state.AppState
import com.antodella.notes.ui.App

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val driver = AndroidSqliteDriver(NotesDatabase.Schema, this, "notes.db")
        setContent {
            val state = remember { AppState(driver) }
            App(state)
        }
    }
}
