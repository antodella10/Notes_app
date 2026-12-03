package com.antodella.notes.model

import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json

@Serializable
sealed class Block {
    @Serializable
    data class Text(val text: String = "") : Block()

    @Serializable
    data class Ink(val strokes: List<List<Pair<Float, Float>>> = emptyList()) : Block()

    @Serializable
    data class Math(val expression: String = "") : Block()
}

val blocksJson = Json {
    ignoreUnknownKeys = true
    encodeDefaults = true
}

fun List<Block>.encodeBlocks(): String = blocksJson.encodeToString(this)

fun String.decodeBlocks(): List<Block> =
    runCatching { blocksJson.decodeFromString<List<Block>>(this) }.getOrDefault(emptyList())

fun List<Block>.previewText(max: Int = 140): String =
    filterIsInstance<Block.Text>()
        .joinToString(" ") { it.text }
        .replace(Regex("\\s+"), " ")
        .trim()
        .take(max)
