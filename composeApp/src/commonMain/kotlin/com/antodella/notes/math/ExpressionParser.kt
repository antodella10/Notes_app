package com.antodella.notes.math

object ExpressionParser {

    private val functions: Map<String, (Double) -> Double> = mapOf(
        "sin" to { Math.sin(it) },
        "cos" to { Math.cos(it) },
        "tan" to { Math.tan(it) },
        "asin" to { Math.asin(it) },
        "acos" to { Math.acos(it) },
        "atan" to { Math.atan(it) },
        "sinh" to { Math.sinh(it) },
        "cosh" to { Math.cosh(it) },
        "tanh" to { Math.tanh(it) },
        "exp" to { Math.exp(it) },
        "ln" to { Math.log(it) },
        "log" to { Math.log10(it) },
        "log2" to { Math.log(it) / Math.log(2.0) },
        "sqrt" to { Math.sqrt(it) },
        "abs" to { Math.abs(it) },
        "floor" to { Math.floor(it) },
        "ceil" to { Math.ceil(it) },
        "sign" to { Math.signum(it) },
    )

    fun parse(input: String): (Double) -> Double {
        val tokens = tokenize(input)
        val output = mutableListOf<Token>()
        val ops = ArrayDeque<Token>()
        var expectOperand = true

        for (t in tokens) {
            when (t) {
                is Token.Number -> {
                    output.add(t)
                    expectOperand = false
                }
                is Token.Variable -> {
                    output.add(t)
                    expectOperand = false
                }
                is Token.Function -> ops.addLast(t)
                is Token.Operator -> {
                    var op = t
                    if (op.symbol == "-" && expectOperand) op = Token.Operator("u-")
                    while (ops.isNotEmpty()) {
                        val top = ops.last()
                        if (top is Token.Operator &&
                            (top.precedence > op.precedence ||
                                (top.precedence == op.precedence && op.leftAssoc))
                        ) {
                            output.add(ops.removeLast())
                        } else {
                            break
                        }
                    }
                    ops.addLast(op)
                    expectOperand = true
                }
                is Token.LParen -> {
                    ops.addLast(t)
                    expectOperand = true
                }
                is Token.RParen -> {
                    while (ops.isNotEmpty() && ops.last() !is Token.LParen) {
                        output.add(ops.removeLast())
                    }
                    if (ops.isEmpty()) throw IllegalArgumentException("Parentesi non bilanciate")
                    ops.removeLast()
                    if (ops.isNotEmpty() && ops.last() is Token.Function) {
                        output.add(ops.removeLast())
                    }
                    expectOperand = false
                }
            }
        }
        while (ops.isNotEmpty()) {
            val op = ops.removeLast()
            if (op is Token.LParen) throw IllegalArgumentException("Parentesi non bilanciate")
            output.add(op)
        }
        if (output.isEmpty()) throw IllegalArgumentException("Espressione vuota")
        return { x -> eval(output, x) }
    }

    private fun eval(rpn: List<Token>, x: Double): Double {
        val stack = ArrayDeque<Double>()
        for (t in rpn) {
            when (t) {
                is Token.Number -> stack.addLast(t.value)
                is Token.Variable -> stack.addLast(x)
                is Token.Function -> {
                    val a = stack.removeLastOrNull() ?: throw IllegalArgumentException("Espressione non valida")
                    stack.addLast(applyFunction(t.name, a))
                }
                is Token.Operator -> {
                    if (t.symbol == "u-") {
                        val a = stack.removeLastOrNull() ?: throw IllegalArgumentException("Espressione non valida")
                        stack.addLast(-a)
                    } else {
                        val b = stack.removeLastOrNull() ?: throw IllegalArgumentException("Espressione non valida")
                        val a = stack.removeLastOrNull() ?: throw IllegalArgumentException("Espressione non valida")
                        stack.addLast(applyOperator(t.symbol, a, b))
                    }
                }
                else -> throw IllegalArgumentException("Espressione non valida")
            }
        }
        if (stack.size != 1) throw IllegalArgumentException("Espressione non valida")
        return stack.first()
    }

    private fun applyOperator(symbol: String, a: Double, b: Double): Double = when (symbol) {
        "+" -> a + b
        "-" -> a - b
        "*" -> a * b
        "/" -> a / b
        "^" -> Math.pow(a, b)
        else -> throw IllegalArgumentException("Operatore sconosciuto: $symbol")
    }

    private fun applyFunction(name: String, a: Double): Double =
        functions[name]?.invoke(a) ?: throw IllegalArgumentException("Funzione sconosciuta: $name")

    private sealed class Token {
        data class Number(val value: Double) : Token()
        data object Variable : Token()
        data class Function(val name: String) : Token()
        data class Operator(val symbol: String) : Token() {
            val precedence: Int
                get() = when (symbol) {
                    "+", "-" -> 2
                    "*", "/" -> 3
                    "u-" -> 4
                    "^" -> 5
                    else -> 0
                }
            val leftAssoc: Boolean
                get() = symbol != "^" && symbol != "u-"
        }
        data object LParen : Token()
        data object RParen : Token()
    }

    private fun tokenize(input: String): List<Token> {
        val tokens = mutableListOf<Token>()
        var i = 0
        while (i < input.length) {
            val c = input[i]
            when {
                c.isWhitespace() -> i++
                c.isDigit() || c == '.' -> {
                    var j = i
                    while (j < input.length && (input[j].isDigit() || input[j] == '.')) j++
                    val s = input.substring(i, j)
                    tokens.add(Token.Number(s.toDoubleOrNull() ?: throw IllegalArgumentException("Numero non valido: $s")))
                    i = j
                }
                c.isLetter() -> {
                    var j = i
                    while (j < input.length && input[j].isLetter()) j++
                    val name = input.substring(i, j).lowercase()
                    when (name) {
                        "x" -> tokens.add(Token.Variable)
                        "pi" -> tokens.add(Token.Number(Math.PI))
                        "e" -> tokens.add(Token.Number(Math.E))
                        "tau" -> tokens.add(Token.Number(2 * Math.PI))
                        else -> if (name in functions) {
                            tokens.add(Token.Function(name))
                        } else {
                            throw IllegalArgumentException("Simbolo sconosciuto: $name")
                        }
                    }
                    i = j
                }
                c in "+-*/^" -> {
                    tokens.add(Token.Operator(c.toString()))
                    i++
                }
                c == '(' -> {
                    tokens.add(Token.LParen)
                    i++
                }
                c == ')' -> {
                    tokens.add(Token.RParen)
                    i++
                }
                else -> throw IllegalArgumentException("Carattere non valido: '$c'")
            }
        }
        return tokens
    }
}
