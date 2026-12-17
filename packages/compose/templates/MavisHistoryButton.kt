package mavis.generated

import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.text.BasicText
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import mavis.generated.platform.*

/** Pick by position, so visiting the same destination twice keeps two back entries. */
@Composable
internal fun MvHistoryButton(text: String, modifier: Modifier, style: TextStyle, enabled: Boolean,
    hint: String?, hold: Boolean, title: String, cancel: String, rules: List<Triple<Boolean, String, String>>,
    param: String, entries: List<Pair<String, String>>, fallback: String, stack: List<String>,
    patterns: List<String>, update: (List<String>) -> Unit) {
    var open by remember(stack) { mutableStateOf(false) }
    fun label(route: String): String {
        val path = routePath(route)
        for ((suffix, value, name) in rules) {
            if (if (suffix) path.endsWith(value) else path == value) return name
        }
        val pattern = patterns.firstOrNull { routeMatches(path, it) } ?: return fallback
        val key = routeParam(path, pattern, param)
        return entries.firstOrNull { it.first == key }?.second ?: fallback
    }
    val click = Modifier.combinedClickable(enabled = enabled && stack.size > 1, role = Role.Button,
        onClickLabel = hint, onLongClickLabel = if (hold) title else null,
        onLongClick = if (hold) ({ open = true }) else null,
        onClick = { if (!hold) open = true else if (!open) update(stack.dropLast(1)) })
    Box(Modifier.mvTouchTarget().then(modifier).alpha(if (enabled) 1f else 0.38f).then(click)
        .heightIn(min = 44.dp).padding(horizontal = 8.dp), contentAlignment = Alignment.Center) {
        BasicText(text, style = style)
    }
    if (open) AlertDialog(onDismissRequest = { open = false }, title = { Text(title) }, text = {
        Column(Modifier.verticalScroll(rememberScrollState())) {
            for (index in stack.lastIndex - 1 downTo 0) {
                TextButton(onClick = { open = false; update(stack.take(index + 1)) }) {
                    Text(label(stack[index]))
                }
            }
        }
    }, confirmButton = { TextButton(onClick = { open = false }) { Text(cancel) } })
}
