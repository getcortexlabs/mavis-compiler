package mavis.generated

import androidx.compose.foundation.clickable
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.*
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.semantics.*
import kotlin.math.roundToInt

@Composable
internal fun MvPressable(modifier: Modifier, label: String?, hint: String?, enabled: Boolean, padding: Modifier,
                         click: () -> Unit, dims: Boolean = true, content: @Composable ColumnScope.() -> Unit) {
    Column(Modifier.mvTouchTarget().then(modifier).alpha(if (enabled || !dims) 1f else 0.38f)
        .clickable(enabled = enabled, onClickLabel = hint, role = Role.Button, onClick = click)
        .then(if (label != null) Modifier.clearAndSetSemantics { contentDescription = label } else Modifier)
        .then(padding), content = content)
}

@Composable
internal fun Modifier.mvFocus(requested: Boolean?, onFocus: () -> Unit, onBlur: () -> Unit): Modifier {
    val requester = remember { FocusRequester() }
    val manager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    val active = MvActive.current
    var focused by remember { mutableStateOf(false) }
    LaunchedEffect(requested, active) {
        if (active && requested == true && !focused) {
            requester.requestFocus()
            keyboard?.show()
        } else if (active && requested == false && focused) {
            manager.clearFocus()
            keyboard?.hide()
        }
    }
    return focusRequester(requester).onFocusChanged { state ->
        if (focused != state.isFocused) {
            focused = state.isFocused
            if (focused) onFocus() else onBlur()
        }
    }
}

internal fun Modifier.mvMaxWidth(fraction: Float): Modifier = layout { measurable, available ->
    val width = if (available.hasBoundedWidth) (available.maxWidth * fraction).roundToInt() else available.maxWidth
    val child = measurable.measure(available.copy(minWidth = minOf(width, available.minWidth), maxWidth = width))
    layout(child.width, child.height) { child.placeRelative(0, 0) }
}

@Composable
internal fun Modifier.mvNavigationFocus(): Modifier {
    val requester = remember { FocusRequester() }
    val active = MvActive.current
    LaunchedEffect(active) { if (active) requester.requestFocus() }
    return focusRequester(requester).focusable()
}
