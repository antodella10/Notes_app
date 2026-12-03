package com.antodella.notes.ui

import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import com.antodella.notes.state.AppState
import com.antodella.notes.theme.NotesTheme
import com.antodella.notes.ui.editor.EditorScreen
import com.antodella.notes.ui.home.HomeScreen
import com.antodella.notes.ui.settings.SettingsScreen
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectAsState

sealed interface Screen {
    data object Home : Screen
    data class Editor(val noteId: String) : Screen
    data object Settings : Screen
}

@Composable
fun App(state: AppState) {
    var screen by remember { mutableStateOf<Screen>(Screen.Home) }

    LaunchedEffect(Unit) {
        state.refresh()
        state.syncNow()
        while (true) {
            delay(60_000)
            state.syncNow()
        }
    }

    val themeMode by state.themeMode.collectAsState()
    val accentHex by state.accentHex.collectAsState()

    NotesTheme(themeMode, accentHex) {
        Surface(modifier = Modifier.fillMaxSize()) {
            when (val s = screen) {
                Screen.Home -> HomeScreen(
                    state = state,
                    onOpenNote = { screen = Screen.Editor(it) },
                    onOpenSettings = { screen = Screen.Settings },
                )
                is Screen.Editor -> EditorScreen(
                    state = state,
                    noteId = s.noteId,
                    onBack = { screen = Screen.Home },
                )
                Screen.Settings -> SettingsScreen(
                    state = state,
                    onBack = { screen = Screen.Home },
                )
            }
        }
    }
}
