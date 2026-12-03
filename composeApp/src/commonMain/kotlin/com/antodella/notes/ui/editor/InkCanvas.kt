package com.antodella.notes.ui.editor

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import com.antodella.notes.model.Block

@Composable
fun InkBlockEditor(
    block: Block.Ink,
    drawEnabled: Boolean,
    onChange: (Block.Ink) -> Unit,
) {
    Column {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("Blocco disegno", style = MaterialTheme.typography.labelMedium)
            Spacer(Modifier.weight(1f))
            Text(
                if (drawEnabled) "Tocca e trascina per disegnare" else "Attiva la penna per disegnare",
                style = MaterialTheme.typography.labelSmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
        }
        InkCanvas(
            strokes = block.strokes,
            onChange = { onChange(block.copy(strokes = it)) },
            drawEnabled = drawEnabled,
        )
    }
}

@Composable
fun InkCanvas(
    strokes: List<List<Pair<Float, Float>>>,
    onChange: (List<List<Pair<Float, Float>>>) -> Unit,
    drawEnabled: Boolean,
    modifier: Modifier = Modifier,
) {
    var current by remember { mutableStateOf<List<Pair<Float, Float>>>(emptyList()) }

    Canvas(
        modifier = modifier
            .fillMaxWidth()
            .height(260.dp)
            .padding(vertical = 4.dp)
            .clip(RoundedCornerShape(12.dp))
            .background(MaterialTheme.colorScheme.surfaceVariant)
            .pointerInput(drawEnabled) {
                if (!drawEnabled) return@pointerInput
                val w = size.width
                val h = size.height
                fun norm(p: Offset) = (p.x / w) to (p.y / h)
                detectDragGestures(
                    onDragStart = { offset -> current = listOf(norm(offset)) },
                    onDrag = { change, _ ->
                        current = current + norm(change.position)
                        onChange(strokes + current)
                    },
                    onDragEnd = { current = emptyList() },
                )
            },
    ) {
        val w = size.width
        val h = size.height
        strokes.forEach { stroke -> drawStrokePath(stroke, w, h) }
        if (current.isNotEmpty()) drawStrokePath(current, w, h)
    }
}

private fun DrawScope.drawStrokePath(stroke: List<Pair<Float, Float>>, w: Float, h: Float) {
    if (stroke.isEmpty()) return
    if (stroke.size == 1) {
        val p = stroke[0]
        drawCircle(Color.Black, radius = 3f, center = Offset(p.first * w, p.second * h))
        return
    }
    val path = Path().apply {
        stroke.forEachIndexed { i, p ->
            val o = Offset(p.first * w, p.second * h)
            if (i == 0) moveTo(o.x, o.y) else lineTo(o.x, o.y)
        }
    }
    drawPath(
        path,
        Color.Black,
        style = Stroke(width = 5f, cap = StrokeCap.Round, join = StrokeJoin.Round),
    )
}
