package com.antodella.notes.model

import kotlinx.serialization.Serializable

@Serializable
data class Note(
    val id: String,
    val folderId: String,
    val title: String,
    val content: String,
    val updatedAt: Long,
    val deviceId: String,
    val deleted: Boolean = false,
) {
    fun blocks(): List<Block> = content.decodeBlocks()

    fun withBlocks(blocks: List<Block>): Note = copy(content = blocks.encodeBlocks())
}

@Serializable
data class Folder(
    val id: String,
    val name: String,
    val updatedAt: Long,
    val deleted: Boolean = false,
)
