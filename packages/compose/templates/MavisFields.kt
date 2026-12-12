package mavis.generated

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import java.text.SimpleDateFormat
import java.util.*

internal object MvCivilDay {
    private val isoDay = Regex("[0-9]{4}-[0-9]{2}-[0-9]{2}")

    private fun formatter(zone: TimeZone = TimeZone.getTimeZone("UTC")) =
        SimpleDateFormat("yyyy-MM-dd", Locale.ROOT).apply {
            calendar = GregorianCalendar(zone, Locale.ROOT).apply { gregorianChange = Date(Long.MIN_VALUE) }
            isLenient = false
        }

    fun format(millis: Long): String = formatter().format(Date(millis))
    fun parse(value: String): Long? {
        if (!isoDay.matches(value)) return null
        val date = try { formatter().parse(value) } catch (_: java.text.ParseException) { null }
        return date?.time?.takeIf { format(it) == value }
    }
    fun today(): Long = parse(formatter(TimeZone.getDefault()).format(Date()))!!
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MvDatePicker(value: String, change: (String) -> Unit, label: String, modifier: Modifier) {
    var open by remember { mutableStateOf(false) }
    TextButton(onClick = { open = true }, modifier = modifier) { Text("$label  $value") }
    if (open && MvActive.current) {
        val state = rememberDatePickerState(initialSelectedDateMillis = MvCivilDay.parse(value) ?: MvCivilDay.today(), yearRange = 1..9999)
        DatePickerDialog(onDismissRequest = { open = false }, confirmButton = {
            TextButton(enabled = state.selectedDateMillis != null, onClick = {
                state.selectedDateMillis?.let { change(MvCivilDay.format(it)) }
                open = false
            }) { Text("Done") }
        }, dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel") } }) {
            DatePicker(state = state)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MvSearch(value: String, change: (String) -> Unit, hint: String) {
    val focus = LocalFocusManager.current
    SearchBarDefaults.InputField(query = value, onQueryChange = change, onSearch = { focus.clearFocus() },
        expanded = false, onExpandedChange = {}, placeholder = { Text(hint) },
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = hint },
        trailingIcon = if (value.isEmpty()) null else { { TextButton(onClick = { change("") }) { Text("Clear") } } })
}

/** A time of day kept as `09:30`, picked in a dialog with the platform's clock. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
internal fun MvTimePicker(value: String, change: (String) -> Unit, label: String, modifier: Modifier) {
    var open by remember { mutableStateOf(false) }
    TextButton(onClick = { open = true }, modifier = modifier) { Text("$label  $value") }
    if (open && MvActive.current) {
        val parts = value.split(":").mapNotNull { it.toIntOrNull() }
        val now = Calendar.getInstance()
        val given = parts.size == 2 && parts[0] in 0..23 && parts[1] in 0..59
        val state = rememberTimePickerState(
            initialHour = if (given) parts[0] else now.get(Calendar.HOUR_OF_DAY),
            initialMinute = if (given) parts[1] else now.get(Calendar.MINUTE),
        )
        AlertDialog(
            onDismissRequest = { open = false },
            confirmButton = {
                TextButton(onClick = {
                    change(String.format(Locale.ROOT, "%02d:%02d", state.hour, state.minute))
                    open = false
                }) { Text("Done") }
            },
            dismissButton = { TextButton(onClick = { open = false }) { Text("Cancel") } },
            text = { TimePicker(state = state) },
        )
    }
}

/** A number dragged between `min` and `max`, by `step` when it is above zero. */
@Composable
internal fun MvSlider(value: Double, change: (Double) -> Unit, min: Double, max: Double, step: Double, modifier: Modifier) {
    val steps = if (step > 0 && max > min) (((max - min) / step).toInt() - 1).coerceAtLeast(0) else 0
    Slider(
        value = value.toFloat(),
        onValueChange = { change(it.toDouble()) },
        valueRange = min.toFloat()..max.toFloat(),
        steps = steps,
        modifier = modifier,
    )
}

@Composable
internal fun MvSlider(value: Long, change: (Long) -> Unit, min: Double, max: Double, step: Double, modifier: Modifier) =
    MvSlider(value.toDouble(), { change(Math.round(it)) }, min, max, step, modifier)

/** A button that opens a menu of the names given, and gives the one chosen. */
@Composable
internal fun MvMenu(label: String, actions: List<String>, onAction: (String) -> Unit, modifier: Modifier) {
    var open by remember { mutableStateOf(false) }
    Box(modifier) {
        TextButton(onClick = { open = true }) { Text(label) }
        DropdownMenu(expanded = open, onDismissRequest = { open = false }) {
            for (name in actions)
                DropdownMenuItem(text = { Text(name) }, onClick = { open = false; onAction(name) })
        }
    }
}
