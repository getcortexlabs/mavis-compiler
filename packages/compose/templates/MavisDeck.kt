package mavis.generated

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.semantics.clearAndSetSemantics

/**
 * Views of which one is shown at a time. Each is composed when it is first shown and stays as it
 * was left after that: while another is shown it is not measured, so it is not drawn and takes no
 * touches, and nothing reads it.
 */
@Composable
internal fun MvDeck(shown: String, modifier: Modifier, ids: List<String>, item: @Composable (String) -> Unit) {
    val visited = remember { mutableStateListOf<String>() }
    SideEffect { if (shown !in visited) visited.add(shown) }
    Layout(modifier = modifier, content = {
        for (id in ids) if (id == shown || id in visited) key(id) {
            Box(Modifier.layoutId(id).then(if (id == shown) Modifier else Modifier.clearAndSetSemantics {}), propagateMinConstraints = true) {
                item(id)
            }
        }
    }) { entries, constraints ->
        val visible = entries.firstOrNull { it.layoutId == shown }?.measure(constraints)
        val width = if (constraints.hasBoundedWidth) constraints.maxWidth else visible?.width ?: 0
        val height = if (constraints.hasBoundedHeight) constraints.maxHeight else visible?.height ?: 0
        layout(width, height) { visible?.placeRelative(0, 0) }
    }
}
