package mavis.generated

import android.view.Window
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.core.view.WindowCompat

private val LocalStatus = staticCompositionLocalOf<MutableState<Boolean?>?> { null }

/** Own the status inset outside safeDrawingPadding, where the window still has it. */
@Composable
internal fun MvStatusHost(window: Window, content: @Composable () -> Unit) {
    val request = remember { mutableStateOf<Boolean?>(null) }
    Box {
        CompositionLocalProvider(LocalStatus provides request, content = content)
        request.value?.let { light ->
            val decor = window.decorView
            DisposableEffect(window, light) {
                val controller = WindowCompat.getInsetsController(window, decor)
                val original = controller.isAppearanceLightStatusBars
                controller.isAppearanceLightStatusBars = !light
                onDispose { controller.isAppearanceLightStatusBars = original }
            }
            Spacer(Modifier.fillMaxWidth().windowInsetsTopHeight(WindowInsets.statusBars)
                .background(if (light) Color.Black else Color.White))
        }
    }
}

@Composable
internal fun MvStatusBar(lightIcons: Boolean) {
    val request = LocalStatus.current ?: return
    if (MvActive.current) DisposableEffect(request, lightIcons) {
        request.value = lightIcons
        onDispose { request.value = null }
    }
}
