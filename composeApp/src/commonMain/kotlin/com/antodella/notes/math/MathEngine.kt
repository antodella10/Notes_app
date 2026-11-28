package com.antodella.notes.math

interface MathEngine {
    fun compile(expression: String): Result<(Double) -> Double>
    fun evaluate(expression: String, x: Double): Result<Double>
}

class BasicMathEngine : MathEngine {
    override fun compile(expression: String): Result<(Double) -> Double> =
        runCatching { ExpressionParser.parse(expression) }

    override fun evaluate(expression: String, x: Double): Result<Double> =
        runCatching { ExpressionParser.parse(expression)(x) }
}
