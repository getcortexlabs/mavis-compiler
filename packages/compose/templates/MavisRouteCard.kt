package mavis.generated

import androidx.compose.foundation.*
import androidx.compose.foundation.gestures.*
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.*
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp
import androidx.compose.ui.window.Dialog
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Observe the initial pass so scrolling can win without ever consuming a drag. */
@Composable
private fun Modifier.preparing(route: String, threshold: Double, timeout: Long, start: () -> Unit, release: () -> Unit): Modifier {
    val scope = rememberCoroutineScope()
    val begin by rememberUpdatedState(start)
    val cancel by rememberUpdatedState(release)
    var job by remember(route) { mutableStateOf<Job?>(null) }
    DisposableEffect(route) {
        onDispose { job?.cancel(); release() }
    }
    return pointerInput(route) {
        awaitEachGesture {
            val first = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
            job?.cancel()
            begin()
            while (true) {
                val event = awaitPointerEvent(PointerEventPass.Initial)
                val point = event.changes.firstOrNull { it.id == first.id }
                if (point == null || (point.position - first.position).getDistance() > threshold.dp.toPx()) {
                    cancel()
                    break
                }
                if (!point.pressed) {
                    job = scope.launch { delay(timeout); cancel() }
                    break
                }
            }
        }
    }
}

@OptIn(ExperimentalFoundationApi::class)
@Composable
internal fun MvRouteCard(modifier: Modifier, route: String, threshold: Double, timeout: Long,
    title: String, open: String, width: Int, height: Int, start: () -> Unit, release: () -> Unit,
    navigate: () -> Unit, runAction: () -> Unit, preview: @Composable () -> Unit,
    content: @Composable ColumnScope.() -> Unit) {
    var visible by remember(route) { mutableStateOf(false) }
    Column(modifier.preparing(route, threshold, timeout, start, release)
        .combinedClickable(role = Role.Button, onClick = navigate, onLongClick = { visible = true }), content = content)
    if (visible) Dialog(onDismissRequest = { visible = false }) {
        Surface(shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surface) {
            Column(Modifier.widthIn(max = width.dp)) {
                Box(Modifier.fillMaxWidth().height(height.dp)) { preview() }
                TextButton(onClick = { visible = false; navigate() }, modifier = Modifier.fillMaxWidth()) { Text(open) }
                TextButton(onClick = { visible = false; runAction() }, modifier = Modifier.fillMaxWidth()) { Text(title) }
            }
        }
    }
}
