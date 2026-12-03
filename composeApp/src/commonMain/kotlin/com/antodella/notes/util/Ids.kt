package com.antodella.notes.util

import kotlin.random.Random

fun newId(): String {
    val chars = "0123456789abcdef"
    return buildString { repeat(32) { append(chars[Random.nextInt(chars.length)]) } }
}
