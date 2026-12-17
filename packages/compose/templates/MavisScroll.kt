package mavis.generated

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collectLatest
import kotlinx.coroutines.flow.first
import kotlin.math.roundToInt

/** Store offsets in device-independent units. A delayed layout can have less
 * content than the saved position. Don't overwrite it with a temporary zero. */
@Composable
internal fun MvScroll(modifier: Modifier, vertical: Boolean, indicators: Boolean,
                      statusBoundary: Double? = null,
                      entry: String? = null, read: () -> Double? = { null },
                      write: (Double) -> Unit = {}, persist: () -> Unit = {},
                      content: @Composable BoxScope.() -> Unit) {
    val density = LocalDensity.current.density
    val state = rememberScrollState()
    /* status */
    if (entry != null) LaunchedEffect(entry, density, state) {
        val target = ((read() ?: 0.0) * density).roundToInt()
        if (target > 0) {
            snapshotFlow { state.maxValue }.first { it != Int.MAX_VALUE && it >= target }
            state.scrollTo(target)
        }
        var last = target
        snapshotFlow { state.value }.collectLatest { pixels ->
            if (pixels != last) {
                last = pixels
                write(pixels.toDouble() / density)
                delay(180)
                persist()
            }
        }
    }
    val color = if (isSystemInDarkTheme()) Color.White else Color.Black
    val viewport = if (!indicators) modifier else modifier.drawWithContent {
        drawContent()
        val max = state.maxValue
        if (max > 0 && max != Int.MAX_VALUE && state.isScrollInProgress) {
            val sizeAlong = if (vertical) size.height else size.width
            val extent = (sizeAlong * sizeAlong / (sizeAlong + max)).coerceAtLeast(16.dp.toPx()).coerceAtMost(sizeAlong)
            val start = (sizeAlong - extent) * state.value / max
            val width = 3.dp.toPx()
            drawRect(color.copy(alpha = 0.45f),
                if (vertical) Offset(size.width - width, start) else Offset(start, size.height - width),
                if (vertical) Size(width, extent) else Size(extent, width))
        }
    }
    Box(if (vertical) viewport.verticalScroll(state) else viewport.horizontalScroll(state), content = content)
}
