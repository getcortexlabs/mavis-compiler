package mavis.generated

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.*
import androidx.compose.ui.semantics.*
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.input.*
import androidx.compose.ui.unit.dp

@Composable
internal fun MvForm(modifier: Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth().verticalScroll(rememberScrollState()).padding(16.dp),
           verticalArrangement = Arrangement.spacedBy(12.dp), content = content)
}

@Composable
internal fun MvSection(title: String, modifier: Modifier, content: @Composable ColumnScope.() -> Unit) {
    Column(modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(title, Modifier.semantics { heading() }, style = MaterialTheme.typography.titleMedium)
        content()
    }
}

@Composable
internal fun MvProgress(label: String, modifier: Modifier) {
    Row(modifier.semantics(mergeDescendants = true) {}, verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        CircularProgressIndicator(Modifier.size(24.dp), strokeWidth = 2.dp)
        if (label.isNotEmpty()) Text(label)
    }
}

@Composable
internal fun MvFormInput(value: String, change: (String) -> Unit, hint: String, modifier: Modifier,
                         style: TextStyle, secure: Boolean, keyboard: KeyboardType, action: ImeAction,
                         errorText: String, hintColor: Color, styled: Boolean, submit: (() -> Unit)?) {
    val keys = if (submit == null) modifier else modifier.onPreviewKeyEvent {
        if (it.key == Key.Enter || it.key == Key.NumPadEnter) {
            if (it.type == KeyEventType.KeyUp) submit()
            true
        } else false
    }
    val transformation = if (secure) PasswordVisualTransformation() else VisualTransformation.None
    val options = KeyboardOptions(keyboardType = keyboard, imeAction = action,
        autoCorrectEnabled = if (secure || keyboard == KeyboardType.Email) false else null)
    val actions = if (submit == null) KeyboardActions.Default else KeyboardActions { submit() }
    // An authored border and padding already frame the editor. Keep the IME
    // and password behavior without nesting another Material outline inside it.
    if (styled && errorText.isEmpty()) {
        BasicTextField(value, change, modifier = keys.semantics {
            if (hint.isNotEmpty()) contentDescription = hint
        }, singleLine = true, textStyle = style, visualTransformation = transformation,
            keyboardOptions = options, keyboardActions = actions, decorationBox = { field ->
                Box(contentAlignment = Alignment.CenterStart) {
                    if (value.isEmpty()) Text(hint, style = style, color = hintColor)
                    field()
                }
            })
        return
    }
    OutlinedTextField(value, change, modifier = keys.semantics {
        if (errorText.isNotEmpty()) error(errorText)
    }, singleLine = true, textStyle = style, label = { Text(hint, color = hintColor) },
        visualTransformation = transformation, keyboardOptions = options, keyboardActions = actions,
        isError = errorText.isNotEmpty(),
        supportingText = if (errorText.isEmpty()) null else ({ Text(errorText) }))
}
