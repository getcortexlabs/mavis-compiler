package mavis.generated

import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.platform.Font

@Composable
internal fun mvBundledFont(file: String): FontFamily =
    remember(file) { FontFamily(Font("mavis/$file")) }
