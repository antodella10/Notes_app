package com.antodella.notes.ui.editor

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.ArrowBack
import androidx.compose.material.icons.filled.Delete
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material3.AssistChip
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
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
import androidx.compose.ui.unit.dp
import com.antodella.notes.model.Block
import com.antodella.notes.state.AppState

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EditorScreen(
    state: AppState,
    noteId: String,
    onBack: () -> Unit,
) {
    val note = remember(noteId) { state.repo.noteById(noteId) } ?: return
    var title by remember(noteId) { mutableStateOf(note.title) }
    var blocks by remember(noteId) { mutableStateOf(note.blocks()) }
    var penMode by remember { mutableStateOf(false) }
    val fontScale by state.fontScale.collectAsState()

    fun persist() {
        state.saveNote(note.copy(title = title).withBlocks(blocks))
    }

    fun updateBlock(index: Int, block: Block) {
        blocks = blocks.mapIndexed { i, b -> if (i == index) block else b }
        persist()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Nota") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.Default.ArrowBack, contentDescription = "Indietro")
                    }
                },
                actions = {
                    IconButton(onClick = { penMode = !penMode }) {
                        Icon(
                            Icons.Default.Edit,
                            contentDescription = "Modalità penna",
                            tint = if (penMode) MaterialTheme.colorScheme.primary else LocalContentColor.current,
                        )
                    }
                    IconButton(onClick = { state.deleteNote(noteId); onBack() }) {
                        Icon(Icons.Default.Delete, contentDescription = "Elimina nota")
                    }
                },
            )
        },
        bottomBar = {
            Row(
                Modifier
                    .fillMaxWidth()
                    .padding(8.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                AssistChip(
                    onClick = { blocks = blocks + Block.Text("") },
                    label = { Text("Testo") },
                )
                AssistChip(
                    onClick = { blocks = blocks + Block.Ink(); penMode = true },
                    label = { Text("Penna") },
                )
                AssistChip(
                    onClick = { blocks = blocks + Block.Math("x^2") },
                    label = { Text("Math") },
                )
            }
        },
    ) { padding ->
        Column(
            Modifier
                .fillMaxSize()
                .padding(padding)
                .padding(16.dp),
        ) {
            OutlinedTextField(
                value = title,
                onValueChange = {
                    title = it
                    persist()
                },
                modifier = Modifier.fillMaxWidth(),
                placeholder = { Text("Titolo") },
                textStyle = MaterialTheme.typography.headlineSmall.copy(
                    fontSize = MaterialTheme.typography.headlineSmall.fontSize * fontScale,
                ),
            )
            LazyColumn(Modifier.fillMaxSize()) {
                items(blocks.size, key = { it }) { index ->
                    when (val block = blocks[index]) {
                        is Block.Text -> OutlinedTextField(
                            value = block.text,
                            onValueChange = { updateBlock(index, block.copy(text = it)) },
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(vertical = 4.dp),
                            placeholder = { Text("Scrivi…") },
                        )
                        is Block.Ink -> InkBlockEditor(
                            block = block,
                            drawEnabled = penMode,
                            onChange = { updateBlock(index, it) },
                        )
                        is Block.Math -> MathBlockEditor(
                            state = state,
                            block = block,
                            onChange = { updateBlock(index, it) },
                        )
                    }
                }
            }
        }
    }
}
