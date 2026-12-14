package mavis.generated

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily

@Composable
internal fun mvBundledFont(file: String): FontFamily {
    val assets = LocalContext.current.assets
    return remember(assets, file) { FontFamily(Font("mavis/$file", assets)) }
}
