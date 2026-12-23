package mavis.generated

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.EnterTransition
import androidx.compose.animation.ExitTransition
import androidx.compose.animation.core.MutableTransitionState
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties

/**
 * What is shown over the whole screen while `open` holds, in a window of its own. It takes no
 * room where it is written. Nothing closes it but the app: Back asks it to, with `dismiss`.
 * It comes and goes at once, up from the bottom (`slide`) or by fading (`fade`), and stays
 * until it has gone.
 */
@Composable
internal fun MvCover(open: Boolean, clear: Boolean, arrives: String, dismiss: () -> Unit, content: @Composable () -> Unit) {
    val seen = remember { MutableTransitionState(false) }
    seen.targetState = open
    if (!open && seen.isIdle && !seen.currentState) return
    Dialog(onDismissRequest = dismiss, properties = mvCoverProperties()) {
        MvCoverWindow()
        AnimatedVisibility(
            visibleState = seen,
            enter = when (arrives) {
                "slide" -> slideInVertically { it }
                "fade" -> fadeIn()
                else -> EnterTransition.None
            },
            exit = when (arrives) {
                "slide" -> slideOutVertically { it }
                "fade" -> fadeOut()
                else -> ExitTransition.None
            },
        ) {
            Box(Modifier.fillMaxSize().then(if (clear) Modifier else Modifier.background(Color.White))) { content() }
        }
    }
}
