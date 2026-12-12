package mavis.generated

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SwipeToDismissBox
import androidx.compose.material3.Text
import androidx.compose.material3.rememberSwipeToDismissBoxState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.isSecondaryPressed
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import kotlinx.coroutines.launch

/** A row that is swiped toward its start to delete it, and held for the actions it offers. */
@Composable
internal fun MvListItem(
    onDelete: (() -> Unit)?,
    actions: List<String>,
    onAction: (String) -> Unit,
    content: @Composable () -> Unit,
) {
    var open by remember { mutableStateOf(false) }
    val held = if (actions.isEmpty()) Modifier else Modifier.mvHeld { open = true }
    val row: @Composable () -> Unit = {
        Box(held) {
            content()
            DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
                for (name in actions)
                    DropdownMenuItem(text = { Text(name) }, onClick = { open = false; onAction(name) })
            }
        }
    }
    if (onDelete == null) return row()
    val state = rememberSwipeToDismissBoxState()
    val scope = rememberCoroutineScope()
    SwipeToDismissBox(
        state = state,
        enableDismissFromStartToEnd = false,
        onDismiss = {
            onDelete()
            scope.launch { state.reset() }
        },
        backgroundContent = {
            Box(
                Modifier.fillMaxSize().background(MaterialTheme.colorScheme.error).padding(horizontal = 24.dp),
                contentAlignment = Alignment.CenterEnd,
            ) {
                MvIcon("trash", Modifier.size(24.dp).alpha(if (state.progress > 0f) 1f else 0f), MaterialTheme.colorScheme.onError, "Delete")
            }
        },
    ) {
        Box(Modifier.background(MaterialTheme.colorScheme.surface)) { row() }
    }
}

/**
 * Runs `onHold` when the row is pressed and held without moving, or clicked with the secondary
 * button. It looks before what the row holds does, so a button in it does not keep it from a hold.
 */
internal fun Modifier.mvHeld(onHold: () -> Unit): Modifier = pointerInput(Unit) {
    awaitEachGesture {
        val down = awaitFirstDown(requireUnconsumed = false, pass = PointerEventPass.Initial)
        if (currentEvent.buttons.isSecondaryPressed) {
            onHold()
            return@awaitEachGesture
        }
        val finished = withTimeoutOrNull(viewConfiguration.longPressTimeoutMillis) {
            var going = true
            while (going) {
                val change = awaitPointerEvent(PointerEventPass.Initial).changes.firstOrNull { it.id == down.id }
                going = change != null && change.pressed &&
                    (change.position - down.position).getDistance() <= viewConfiguration.touchSlop
            }
            true
        }
        if (finished == null) onHold()
    }
}

/** Which row is being dragged, and how far from where the list puts it. */
internal class MvReorder(val list: LazyListState, val onMove: (Int, Int) -> Unit) {
    var dragged by mutableStateOf<Any?>(null)
    var offset by mutableFloatStateOf(0f)

    fun drag(by: Float) {
        offset += by
        val items = list.layoutInfo.visibleItemsInfo
        val current = items.firstOrNull { it.key == dragged } ?: return
        val middle = current.offset + offset + current.size / 2f
        val target = items.firstOrNull { it.key != dragged && middle >= it.offset && middle <= it.offset + it.size } ?: return
        onMove(current.index, target.index)
        offset += current.offset - target.offset
    }

    fun end() {
        dragged = null
        offset = 0f
    }
}

/** A lazy column whose rows are held and dragged to move them, which `onMove` is told of. */
@Composable
internal fun MvReorderList(modifier: Modifier, onMove: (Int, Int) -> Unit, content: LazyListScope.(MvReorder) -> Unit) {
    val list = rememberLazyListState()
    val moved by rememberUpdatedState(onMove)
    val reorder = remember(list) { MvReorder(list) { from, to -> moved(from, to) } }
    LazyColumn(modifier, state = list) { content(reorder) }
}

/** The row of `key` in a list that reorders: held, it follows the finger over the others. */
internal fun Modifier.mvReorderable(reorder: MvReorder, key: Any): Modifier {
    val dragging = reorder.dragged == key
    return this
        .zIndex(if (dragging) 1f else 0f)
        .graphicsLayer { translationY = if (reorder.dragged == key) reorder.offset else 0f; shadowElevation = if (reorder.dragged == key) 8f else 0f }
        .pointerInput(key) {
            detectDragGesturesAfterLongPress(
                onDragStart = { reorder.dragged = key },
                onDrag = { change, amount ->
                    change.consume()
                    reorder.drag(amount.y)
                },
                onDragEnd = { reorder.end() },
                onDragCancel = { reorder.end() },
            )
        }
}

/** The list with the element at `from` moved to `to`, which counts after it is taken out. */
internal fun <T> List<T>.mvMove(from: Int, to: Int): List<T> =
    toMutableList().apply { add(to, removeAt(from)) }
