package com.antodella.notes.ui.editor

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.Stroke
import androidx.compose.ui.unit.dp
import com.antodella.notes.model.Block
import com.antodella.notes.state.AppState

@Composable
fun MathBlockEditor(
    state: AppState,
    block: Block.Math,
    onChange: (Block.Math) -> Unit,
) {
    var expr by remember(block.expression) { mutableStateOf(block.expression) }
    val compiled = remember(expr) { state.math.compile(expr) }

    Column(Modifier.fillMaxWidth().padding(vertical = 4.dp)) {
        OutlinedTextField(
            value = expr,
            onValueChange = {
                expr = it
                onChange(block.copy(expression = it))
            },
            modifier = Modifier.fillMaxWidth(),
            label = { Text("f(x) =") },
            singleLine = true,
            placeholder = { Text("es. sin(x) / x, x^2 - 3*x + 2") },
        )
        when (val f = compiled.getOrNull()) {
            null -> Text(
                "Espressione non valida: ${compiled.exceptionOrNull()?.message}",
                color = MaterialTheme.colorScheme.error,
                style = MaterialTheme.typography.bodySmall,
            )
            else -> {
                PlotCanvas(f)
                val sample = remember(expr) { state.math.evaluate(expr, 0.0) }
                Text(
                    "f(0) = ${sample.getOrElse { "non definito" }}",
                    style = MaterialTheme.typography.bodySmall,
                )
            }
        }
    }
}

@Composable
fun PlotCanvas(
    f: (Double) -> Double,
    modifier: Modifier = Modifier,
) {
    val accent = MaterialTheme.colorScheme.primary
    Canvas(
        modifier = modifier
            .fillMaxWidth()
            .height(220.dp)
            .padding(vertical = 8.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant),
    ) {
        val w = size.width
        val h = size.height
        val n = 200
        val xMin = -10.0
        val xMax = 10.0
        val xs = List(n + 1) { xMin + (xMax - xMin) * it / n }
        val ys = xs.map { runCatching { f(it) }.getOrElse { Double.NaN } }
        val valid = ys.filter { !it.isNaN() && it.isFinite() }
        if (valid.isEmpty()) return@Canvas
        var yMin = valid.minOrNull() ?: -1.0
        var yMax = valid.maxOrNull() ?: 1.0
        if (yMax - yMin < 1e-6) {
            yMin -= 1.0
            yMax += 1.0
        }
        val yRange = yMax - yMin
        fun px(x: Double) = w * ((x - xMin) / (xMax - xMin)).toFloat()
        fun py(y: Double) = h - (h * ((y - yMin) / yRange)).toFloat()

        if (yMin < 0 && yMax > 0) drawLine(Color.Gray, Offset(0f, py(0.0)), Offset(w, py(0.0)), 1.5f)
        if (xMin < 0 && xMax > 0) drawLine(Color.Gray, Offset(px(0.0), 0f), Offset(px(0.0), h), 1.5f)

        val path = Path()
        var pen = false
        xs.forEachIndexed { i, x ->
            val y = ys[i]
            if (y.isNaN() || !y.isFinite()) {
                pen = false
                return@forEachIndexed
            }
            if (!pen) {
                path.moveTo(px(x), py(y))
                pen = true
            } else {
                path.lineTo(px(x), py(y))
            }
        }
        drawPath(path, accent, style = Stroke(3f))
    }
}
