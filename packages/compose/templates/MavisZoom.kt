@file:OptIn(androidx.compose.animation.ExperimentalSharedTransitionApi::class)
package mavis.generated

import androidx.compose.animation.SharedTransitionLayout
import androidx.compose.animation.SharedTransitionScope
import androidx.compose.animation.core.tween
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier

private data class ZoomPage(val depth: Int, val location: String)
private data class ZoomImage(val page: ZoomPage, val tag: String)

internal class MvZoom {
    private val sources = mutableMapOf<ZoomPage, Int>()
    fun matches(step: Pair<Int, String>) = sources.containsKey(ZoomPage(step.first, step.second))
    fun register(depth: Int, route: String, delta: Int) {
        val key = ZoomPage(depth, route)
        val count = (sources[key] ?: 0) + delta
        if (count > 0) sources[key] = count else sources.remove(key)
    }
}

private val LocalZoom = staticCompositionLocalOf<Pair<SharedTransitionScope, MvZoom>?> { null }
private val LocalPage = staticCompositionLocalOf<ZoomPage?> { null }

@Composable
internal fun MvZoomHost(enabled: Boolean, content: @Composable (MvZoom?) -> Unit) {
    if (!enabled) { content(null); return }
    val links = remember { MvZoom() }
    SharedTransitionLayout {
        CompositionLocalProvider(LocalZoom provides (this to links)) { content(links) }
    }
}

@Composable
internal fun MvZoomPage(depth: Int, location: String, content: @Composable () -> Unit) {
    CompositionLocalProvider(LocalPage provides ZoomPage(depth, location), content = content)
}

@Composable
internal fun Modifier.mvSharedImage(tag: String, route: String?): Modifier {
    val (scope, links) = LocalZoom.current ?: return this
    val page = LocalPage.current ?: return this
    if (tag.isEmpty()) return this
    val target = if (route == null) page else ZoomPage(page.depth + 1, route)
    if (route != null) DisposableEffect(links, target) {
        links.register(target.depth, route, 1)
        onDispose { links.register(target.depth, route, -1) }
    }
    val active = MvActive.current
    return with(scope) {
        this@mvSharedImage.sharedElementWithCallerManagedVisibility(
            rememberSharedContentState(ZoomImage(target, tag)),
            active,
            boundsTransform = { _, _ -> tween(300) }
        )
    }
}
