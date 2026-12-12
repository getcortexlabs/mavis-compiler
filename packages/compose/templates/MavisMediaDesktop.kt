package mavis.generated

import androidx.compose.foundation.layout.Box
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier

/** Opens an address in the browser of the computer. */
internal fun mvBrowse(address: String) {
    runCatching { java.awt.Desktop.getDesktop().browse(java.net.URI(address)) }
}

/** Where a desktop has no view of its own for something, a button that opens it in the browser. */
@Composable
private fun MvOpen(label: String, address: String, modifier: Modifier) {
    Box(modifier, contentAlignment = Alignment.Center) {
        MvButton(label, Modifier, MvTextStyle.current.copy(color = MvAccent), true) { mvBrowse(address) }
    }
}

@Composable
internal fun MvWebView(source: String, modifier: Modifier) = MvOpen("Open in browser", source, modifier)

@Composable
internal fun MvVideo(source: String, modifier: Modifier) = MvOpen("Play video", source, modifier)

@Composable
internal fun MvMapView(latitude: Double, longitude: Double, zoom: Double, title: String?, modifier: Modifier) {
    val level = zoom.toInt().coerceIn(1, 20)
    MvOpen(title ?: "Open map", "https://www.openstreetmap.org/?mlat=$latitude&mlon=$longitude#map=$level/$latitude/$longitude", modifier)
}
