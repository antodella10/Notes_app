package com.antodella.notes.theme

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

fun parseColor(hex: String, fallback: Color): Color = runCatching {
    val h = hex.trim().removePrefix("#")
    val v = if (h.length == 6) "FF$h" else h
    Color(v.toULong(16))
}.getOrElse { fallback }

@Composable
fun NotesTheme(
    themeMode: String,
    accentHex: String,
    content: @Composable () -> Unit,
) {
    val dark = when (themeMode) {
        "light" -> false
        "dark" -> true
        else -> isSystemInDarkTheme()
    }
    val accent = parseColor(accentHex, Color(0xFF6750A4u))
    val scheme = if (dark) {
        darkColorScheme(primary = accent, secondary = accent)
    } else {
        lightColorScheme(primary = accent, secondary = accent)
    }
    MaterialTheme(colorScheme = scheme, content = content)
}
