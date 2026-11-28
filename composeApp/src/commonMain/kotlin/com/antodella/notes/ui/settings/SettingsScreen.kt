package com.antodella.notes.ui.settings

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.weight
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import com.antodella.notes.state.AppState
import com.antodella.notes.sync.SyncEngine

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    state: AppState,
    onBack: () -> Unit,
) {
    var serverUrl by remember { mutableStateOf(state.settings.get(SyncEngine.KEY_SERVER_URL) ?: "") }
    var token by remember { mutableStateOf(state.settings.get(SyncEngine.KEY_TOKEN) ?: "") }
    var accentInput by remember { mutableStateOf(state.accentHex.value) }
    val themeMode by state.themeMode.collectAsState()
    val fontScale by state.fontScale.collectAsState()
    val syncInfo by state.syncInfo.collectAsState()

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Impostazioni") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "Indietro")
                    }
                },
            )
        },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp)
                .verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            OutlinedTextField(
                value = serverUrl,
                onValueChange = {
                    serverUrl = it
                    state.settings.put(SyncEngine.KEY_SERVER_URL, it)
                },
                label = { Text("URL server (Worker Cloudflare)") },
                placeholder = { Text("https://notes-app-sync.<tuo-account>.workers.dev") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            OutlinedTextField(
                value = token,
                onValueChange = {
                    token = it
                    state.settings.put(SyncEngine.KEY_TOKEN, it)
                },
                label = { Text("Token di sincronizzazione") },
                singleLine = true,
                visualTransformation = PasswordVisualTransformation(),
                modifier = Modifier.fillMaxWidth(),
            )
            Row(verticalAlignment = Alignment.CenterVertically) {
                Text("Tema: $themeMode")
                Spacer(Modifier.weight(1f))
                Button(onClick = { state.setTheme(cycleTheme(themeMode)) }) { Text("Cambia") }
            }
            OutlinedTextField(
                value = accentInput,
                onValueChange = {
                    accentInput = it
                    if (it.matches(Regex("^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$"))) {
                        state.setAccent(it.uppercase())
                    }
                },
                label = { Text("Colore accento (RRGGBB)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth(),
            )
            Text("Dimensione testo: ${"%.1f".format(fontScale)}x")
            Slider(
                value = fontScale,
                onValueChange = { state.setFontScale(it) },
                valueRange = 0.8f..1.6f,
            )
            Button(
                onClick = { state.syncNow() },
                modifier = Modifier.fillMaxWidth(),
            ) { Text("Sincronizza ora") }
            if (syncInfo.isNotBlank()) {
                Text(syncInfo, style = MaterialTheme.typography.bodySmall)
            }
            Text(
                "ID dispositivo: ${state.deviceId()}",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
    }
}

private fun cycleTheme(mode: String) = when (mode) {
    "system" -> "light"
    "light" -> "dark"
    else -> "system"
}
