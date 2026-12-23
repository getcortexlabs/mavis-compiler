package mavis.generated

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.calculateEndPadding
import androidx.compose.foundation.layout.calculateStartPadding
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import kotlin.math.roundToInt

/**
 * How far a view stands from a side of the box it is laid over: points, and a share of that side
 * of the box, where 1 is all of it, added up.
 */
class MvInset(val points: Dp = 0.dp, val share: Float = 0f)

/** Where a view stands over the box that holds it. */
class MvPin(
    val top: MvInset? = null,
    val bottom: MvInset? = null,
    val start: MvInset? = null,
    val end: MvInset? = null,
    /** Where it stands along an axis with no side: 0 at the start, 1 at the end. */
    val horizontal: Float = 0f,
    val vertical: Float = 0f,
)

/**
 * A view laid over the box of the `MvOverlaid` that holds it, out of the flow of what that holds.
 * One that `covers` keeps a touch on it from what is behind it.
 */
@Composable
fun MvPinned(pin: MvPin, covers: Boolean = false, content: @Composable () -> Unit) {
    val held = if (covers) Modifier.layoutId(pin).pointerInput(Unit) {} else Modifier.layoutId(pin)
    Box(held, propagateMinConstraints = true) { content() }
}

/**
 * What flows in a box, with the views that are laid over the box, each as far from its sides as
 * told. The box is as large as what flows in it and `padding`, which the modifier has taken out
 * already. Along an axis with both sides, a view laid over it is as large as what they leave.
 */
@Composable
fun MvOverlaid(
    modifier: Modifier = Modifier,
    padding: PaddingValues = PaddingValues(0.dp),
    content: @Composable () -> Unit,
) {
    Layout(content, modifier) { measurables, constraints ->
        val flow = measurables.first { it.layoutId !is MvPin }
        val held = flow.measure(constraints)
        val before = padding.calculateStartPadding(layoutDirection).roundToPx()
        val above = padding.calculateTopPadding().roundToPx()
        val width = held.width + before + padding.calculateEndPadding(layoutDirection).roundToPx()
        val height = held.height + above + padding.calculateBottomPadding().roundToPx()
        val length = { inset: MvInset?, side: Int ->
            inset?.let { it.points.roundToPx() + (it.share * side).roundToInt() }
        }
        val placed = measurables.map { measurable ->
            val pin = measurable.layoutId as? MvPin ?: return@map Triple(held, 0, 0)
            val start = length(pin.start, width)
            val end = length(pin.end, width)
            val top = length(pin.top, height)
            val bottom = length(pin.bottom, height)
            val across = if (start != null && end != null) (width - start - end).coerceAtLeast(0) else null
            val down = if (top != null && bottom != null) (height - top - bottom).coerceAtLeast(0) else null
            val room = (width - (start ?: 0) - (end ?: 0)).coerceAtLeast(0)
            val laid = measurable.measure(
                Constraints(
                    minWidth = across ?: 0,
                    maxWidth = across ?: maxOf(room, measurable.minIntrinsicWidth(Constraints.Infinity)),
                    minHeight = down ?: 0,
                    maxHeight = down ?: Constraints.Infinity,
                ),
            )
            val x = start ?: end?.let { width - it - laid.width }
                ?: ((width - laid.width) * pin.horizontal).roundToInt()
            val y = top ?: bottom?.let { height - it - laid.height }
                ?: ((height - laid.height) * pin.vertical).roundToInt()
            Triple(laid, x - before, y - above)
        }
        layout(held.width, held.height) {
            for ((laid, x, y) in placed) laid.placeRelative(x, y)
        }
    }
}
