package mavis.generated

import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.viewinterop.AndroidView

/** A web page, which loads again when its address changes. */
@Composable
internal fun MvWebView(source: String, modifier: Modifier) {
    AndroidView(
        factory = { context ->
            WebView(context).apply {
                webViewClient = WebViewClient()
                settings.javaScriptEnabled = true
                settings.domStorageEnabled = true
            }
        },
        update = { view ->
            if (view.tag != source) {
                view.tag = source
                view.loadUrl(source)
            }
        },
        modifier = modifier,
    )
}
