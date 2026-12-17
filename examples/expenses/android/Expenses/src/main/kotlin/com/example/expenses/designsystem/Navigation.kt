package com.example.expenses.designsystem

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.input.key.*
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.semantics.clearAndSetSemantics

@Composable
internal fun <ID : Any> MvNavigation(
    path: List<ID>,
    onChange: (List<ID>) -> Unit,
    modifier: Modifier,
    shared: ((ID) -> Boolean)? = null,
    root: @Composable () -> Unit,
    destination: @Composable (ID, () -> Unit) -> Unit,
) {
    val goBack = { if (path.isNotEmpty()) onChange(path.dropLast(1)) }
    val active = MvActive.current
    androidx.activity.compose.BackHandler(active && path.isNotEmpty(), goBack)
    val focus = remember { FocusRequester() }
    LaunchedEffect(active, path) { if (active && path.isNotEmpty()) focus.requestFocus() }
    // The screens drawn: the path, and while it slides out, the screen that was left.
    var shown by remember { mutableStateOf(path) }
    val slide = remember { Animatable(0f) }
    var zoom by remember { mutableStateOf(false) }
    LaunchedEffect(path) {
        val before = shown
        zoom = (if (path.size > before.size) path else before).lastOrNull()?.let { shared?.invoke(it) } == true
        if (path.size < before.size && before.take(path.size) == path) {
            slide.animateTo(1f, tween(300))
            shown = path
            slide.snapTo(0f)
        } else {
            shown = path
            if (path.size > before.size && path.take(before.size) == before) {
                slide.snapTo(1f)
                slide.animateTo(0f, tween(300))
            } else slide.snapTo(0f)
        }
    }
    Layout(
        modifier = modifier.onPreviewKeyEvent {
            if (active && path.isNotEmpty() && it.key == Key.Escape && it.type == KeyEventType.KeyDown) {
                goBack()
                true
            } else false
        }.focusRequester(focus).focusable().clipToBounds(),
        content = {
            // Retain local state and scroll positions below the visible screen.
            Box(if (path.isEmpty()) Modifier else Modifier.clearAndSetSemantics {}) { CompositionLocalProvider(MvActive provides (active && path.isEmpty())) { root() } }
            shown.forEachIndexed { index, id ->
                key(shown.take(index + 1)) {
                    Box(if (index == path.lastIndex) Modifier else Modifier.clearAndSetSemantics {}) {
                        CompositionLocalProvider(MvActive provides (active && index == path.lastIndex)) { destination(id, goBack) }
                    }
                }
            }
        },
    ) { entries, constraints ->
        // The screen on top comes in from the trailing edge and pushes the one under it out.
        val progress = slide.value
        val visible = entries.last().measure(constraints)
        val under = if ((progress > 0f || (zoom && shown.size > path.size)) && entries.size > 1) entries[entries.size - 2].measure(constraints) else null
        layout(visible.width, visible.height) {
            val offset = (progress * visible.width).toInt()
            if (zoom && under != null) {
                // Keep both coordinate systems fixed while the shared image flies in the overlay.
                under.placeRelative(0, 0)
                visible.placeRelativeWithLayer(0, 0) { alpha = 1f - progress }
            } else {
                under?.placeRelative(offset - visible.width, 0)
                visible.placeRelative(offset, 0)
            }
        }
    }
}
