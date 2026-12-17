package mavis.generated

import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.LocalContentColor
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp

/** Android system icons may be state lists, not just vector or bitmap resources. */
@Composable
internal fun MvTabIcon(name: String, tint: Color) {
    val context = LocalContext.current
    val image = remember(context, name) {
        val id = context.resources.getIdentifier(name, "drawable", "android")
        if (id == 0) return@remember null
        val icon = context.getDrawable(id) ?: return@remember null
        val size = (24 * context.resources.displayMetrics.density).toInt().coerceAtLeast(1)
        val bitmap = android.graphics.Bitmap.createBitmap(size, size, android.graphics.Bitmap.Config.ARGB_8888)
        icon.setBounds(0, 0, size, size)
        icon.draw(android.graphics.Canvas(bitmap))
        bitmap.asImageBitmap()
    }
    if (image != null) Icon(image, null, Modifier.size(24.dp),
        if (tint == Color.Unspecified) LocalContentColor.current else tint)
}
