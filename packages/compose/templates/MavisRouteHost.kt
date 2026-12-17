package mavis.generated

import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.*
import mavis.generated.platform.routeMatches

/** Split at each modal boundary. Keep every presenting stack mounted during dismissal. */
@Composable
internal fun MvRouteHost(stack: List<String>, update: (List<String>) -> Unit, modifier: Modifier,
                         routes: List<Pair<String, String?>>, offset: Int = 0,
                         page: @Composable (String, (() -> Unit)?, Int) -> Unit) {
    if (stack.isEmpty()) return
    fun style(route: String) = routes.firstOrNull { routeMatches(route, it.first) }?.second
    val boundary = (1 until stack.size).firstOrNull { style(stack[it]) != null } ?: stack.size
    val visible = stack.take(boundary)
    val active = MvActive.current
    CompositionLocalProvider(MvActive provides (active && boundary == stack.size)) {
        val steps = visible.drop(1).mapIndexed { index, route -> (offset + index + 1) to route }
        MvZoomHost(enabled = /* zoom */ false) { links ->
            MvNavigation(steps, { next -> update(visible.take(1) + next.map { it.second }) }, modifier,
                shared = links?.let { it::matches }, root = {
                    key(visible.first()) {
                        MvZoomPage(offset, visible.first()) { page(visible.first(), null, offset) }
                    }
                }) { step, back ->
                MvZoomPage(step.first, step.second) { page(step.second, back, step.first) }
            }
        }
    }
    if (active && boundary < stack.size) {
        val modal = stack.drop(boundary)
        key(modal.first()) {
            MvRouteDialog(style(modal.first()) == "sheet", { update(visible) }) {
                MvRouteHost(modal, { update(visible + it) }, Modifier.fillMaxSize(), routes, offset + boundary, page)
            }
        }
    }
}
