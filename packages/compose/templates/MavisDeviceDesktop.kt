package mavis.generated

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import java.awt.Desktop
import java.awt.Toolkit
import java.awt.datatransfer.DataFlavor
import java.awt.datatransfer.StringSelection
import kotlinx.coroutines.delay

/** Opens a link in the app that handles it, as the browser does a web address. Gives whether it opened. */
@Suppress("RedundantSuspendModifier")
suspend fun openUrl(url: String): Boolean = runCatching { Desktop.getDesktop().browse(java.net.URI(url)) }.isSuccess

/** A computer has no sheet to share with: the text is put on the clipboard, to paste where it goes. */
fun share(text: String) = copyToClipboard(text)

/** Puts a text on the clipboard. */
fun copyToClipboard(text: String) {
    runCatching { Toolkit.getDefaultToolkit().systemClipboard.setContents(StringSelection(text), null) }
}

/** The text on the clipboard, when there is one. */
@Suppress("RedundantSuspendModifier")
suspend fun readClipboard(): String? =
    runCatching { Toolkit.getDefaultToolkit().systemClipboard.getData(DataFlavor.stringFlavor) as? String }.getOrNull()

/** A computer has nothing to feel a tap with. */
@Suppress("UNUSED_PARAMETER")
fun haptic(kind: String) {}

/** A computer has no biometrics that an app is given: nobody is confirmed. */
@Suppress("RedundantSuspendModifier", "UNUSED_PARAMETER")
suspend fun confirmWithBiometrics(reason: String): Boolean = false

/** A computer does not tell an app where it is. */
@Suppress("RedundantSuspendModifier", "UNUSED_PARAMETER")
suspend fun currentLocation(reason: String): List<Double>? = null

internal object MvToasts {
    var message by mutableStateOf<String?>(null)
    var shown by mutableStateOf(0)
}

/** A screen reader on a computer reads the window as it is, and has nothing read out from Compose. */
@Suppress("UNUSED_PARAMETER")
fun announce(message: String) {}

/** Shows a short message over the app, which goes away by itself. */
fun showToast(message: String) {
    MvToasts.message = message
    MvToasts.shown++
}

/** Where the toasts of the app show, at the bottom of its window. */
@Composable
fun MvToastHost() {
    val message = MvToasts.message
    LaunchedEffect(MvToasts.shown) {
        delay(2500)
        MvToasts.message = null
    }
    Box(Modifier.fillMaxSize().padding(bottom = 32.dp), contentAlignment = Alignment.BottomCenter) {
        AnimatedVisibility(message != null, enter = fadeIn(), exit = fadeOut()) {
            BasicText(
                message ?: "",
                Modifier.background(Color(0xE6303030), RoundedCornerShape(50)).padding(horizontal = 16.dp, vertical = 10.dp),
                style = TextStyle(color = Color.White),
            )
        }
    }
}
