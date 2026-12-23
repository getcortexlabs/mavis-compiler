package mavis.generated

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.runtime.*
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.draw.dropShadow
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.shadow.Shadow
import androidx.compose.ui.graphics.takeOrElse
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.DpOffset
import androidx.compose.ui.unit.LayoutDirection
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.isSpecified
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathParser
import androidx.compose.ui.layout.layout
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

internal val MvActive = compositionLocalOf { true }
internal val MvTextStyle = compositionLocalOf { TextStyle(color = Color(0xFF191B20), fontSize = 16.sp) }

/** The color of what can be pressed, lighter when the system is dark. */
internal val MvAccent: Color
    @Composable @ReadOnlyComposable get() = if (isSystemInDarkTheme()) Color(0xFF7AA7E6) else Color(0xFF2563A8)

/** What a screen shows behind its views: white, or black when the system is dark. */
internal val MvBackground: Color
    @Composable @ReadOnlyComposable get() = if (isSystemInDarkTheme()) Color.Black else Color.White

/** The surface of a glass that has no tint of its own. */
internal val MvGlass: Color
    @Composable @ReadOnlyComposable get() = if (isSystemInDarkTheme()) Color(0xFF2C2C2E) else Color.White

/**
 * The look of the app as the system has it, light or dark: its text, and what is behind its
 * views, which change with the system without the app starting again.
 */
@Composable
internal fun MvTheme(content: @Composable () -> Unit) {
    val dark = isSystemInDarkTheme()
    val text = MvTextStyle.current.copy(color = if (dark) Color(0xFFE8EAED) else Color(0xFF191B20))
    CompositionLocalProvider(MvTextStyle provides text) {
        Box(Modifier.fillMaxSize().background(MvBackground)) { content() }
    }
}

@Composable
internal fun MvButton(text: String, modifier: Modifier, style: TextStyle, enabled: Boolean = true, hint: String? = null, onClick: () -> Unit) {
    Box(Modifier.mvTouchTarget().then(modifier).alpha(if (enabled) 1f else 0.38f).clickable(enabled = enabled, onClickLabel = hint, role = Role.Button, onClick = onClick).heightIn(min = 44.dp).padding(horizontal = 8.dp), contentAlignment = Alignment.Center) {
        BasicText(text, style = style)
    }
}

/** The least a control is each way to touch: 48 dp in the hand, as Material asks. */
private val MvTouchSize = /* touch size */.dp

/**
 * Keeps room for a control to be touched, MvTouchSize each way, without changing what is drawn of
 * it: it stands in the middle of that room, and a touch anywhere in it reaches it.
 */
/**
 * A view that is not seen while a condition holds keeps its place and what it holds, and is out
 * of reach of touches and of who cannot see the screen, as a view with no opacity is in SwiftUI.
 */
internal fun Modifier.mvUnseen(unseen: Boolean): Modifier = if (!unseen) this else layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    layout(placeable.width, placeable.height) {}
}

internal fun Modifier.mvTouchTarget(): Modifier = layout { measurable, constraints ->
    val placeable = measurable.measure(constraints)
    val least = MvTouchSize.roundToPx()
    val width = maxOf(placeable.width, minOf(least, constraints.maxWidth))
    val height = maxOf(placeable.height, minOf(least, constraints.maxHeight))
    layout(width, height) { placeable.place((width - placeable.width) / 2, (height - placeable.height) / 2) }
}

/** What TalkBack reads of a view, where it is told more than the view says of itself. */
internal fun Modifier.mvAccess(
    label: String? = null,
    hint: String? = null,
    role: String? = null,
    merge: Boolean = false,
    live: Boolean = false,
    hidden: Boolean = false,
): Modifier = if (hidden) clearAndSetSemantics { } else semantics(mergeDescendants = merge) {
    if (label != null) contentDescription = label
    if (hint != null) stateDescription = hint
    when (role) {
        "header" -> heading()
        "button", "link" -> this.role = Role.Button
        "image" -> this.role = Role.Image
    }
    if (live) liveRegion = LiveRegionMode.Polite
}

/** What it holds keeps its text at the size it is written at, whatever text size the person chose. */
@Composable
internal fun MvFixedText(content: @Composable () -> Unit) {
    val density = LocalDensity.current
    CompositionLocalProvider(LocalDensity provides Density(density.density, 1f), content = content)
}

@Composable
internal fun MvInput(value: String, onValueChange: (String) -> Unit, hint: String, modifier: Modifier, style: TextStyle, multiline: Boolean = false, minLines: Int = if (multiline) 3 else 1, maxLines: Int = if (multiline) Int.MAX_VALUE else 1, hintColor: Color = Color.Unspecified, dismissOnDone: Boolean = false, bare: Boolean = false) {
    val focus = LocalFocusManager.current
    BasicTextField(
        keyboardOptions = if (dismissOnDone) KeyboardOptions(imeAction = ImeAction.Done) else KeyboardOptions.Default,
        keyboardActions = if (dismissOnDone) KeyboardActions(onDone = { focus.clearFocus() }) else KeyboardActions.Default,
        value = value, onValueChange = { next ->
            // Multiline IMEs and physical keyboards can send a newline instead of an action.
            val at = if (dismissOnDone && next.length == value.length + 1) next.commonPrefixWith(value).length else -1
            if (at >= 0 && next[at] == '\n' && next.removeRange(at, at + 1) == value) focus.clearFocus()
            else onValueChange(next)
        }, singleLine = !multiline, minLines = minLines, maxLines = maxLines, textStyle = style,
        cursorBrush = SolidColor(MvAccent),
        modifier = modifier.heightIn(min = if (bare) 0.dp else 44.dp).semantics { if (hint.isNotEmpty()) contentDescription = hint },
        decorationBox = { field ->
            Box(contentAlignment = if (multiline) Alignment.TopStart else Alignment.CenterStart) {
                if (value.isEmpty()) BasicText(hint, style = style.copy(color = hintColor.takeOrElse { if (isSystemInDarkTheme()) Color.LightGray else Color.DarkGray }))
                field()
            }
        }
    )
}

@Composable
internal fun MvToggle(on: Boolean, onChange: (Boolean) -> Unit, modifier: Modifier) {
    Box(modifier.toggleable(value = on, role = Role.Switch, onValueChange = onChange).heightIn(min = 44.dp), contentAlignment = Alignment.Center) {
        Box(
            Modifier.size(44.dp, 26.dp).background(if (on) MvAccent else Color.Gray, CircleShape).padding(3.dp),
            contentAlignment = if (on) Alignment.CenterEnd else Alignment.CenterStart
        ) { Spacer(Modifier.size(20.dp).background(Color.White, CircleShape)) }
    }
}

// Vector outlines in a 24-unit square keep icon names portable across the two Compose hosts.
private val symbols = mapOf(
    "add" to "M10.5,3h3v7.5H21v3h-7.5V21h-3v-7.5H3v-3h7.5z",
    "close" to "M5,3l7,7 7,-7 2,2 -7,7 7,7 -2,2 -7,-7 -7,7 -2,-2 7,-7 -7,-7z",
    "edit" to "M3,17.5V21h3.5l12,-12 -3.5,-3.5z M16.5,4l2,-2 3.5,3.5 -2,2z",
    "bookmark" to "M5,3h14v18l-7,-4 -7,4z",
    "star" to "M12,2l3.1,6.3 6.9,1 -5,4.9 1.2,6.8 -6.2,-3.2 -6.2,3.2 1.2,-6.8 -5,-4.9 6.9,-1z",
    "circle" to "M12,2a10,10 0,1 1,0 20a10,10 0,1 1,0 -20z M12,4a8,8 0,1 0,0 16a8,8 0,1 0,0 -16z",
    "check-circle" to "M12,2a10,10 0,1 1,0 20a10,10 0,1 1,0 -20z M10,16.8l8,-8 -1.6,-1.6 -6.4,6.4 -2.9,-2.9 -1.6,1.6z",
    "trash" to "M9,3h6v2h5v2H4V5h5z M6,8h12l-1,13H7z",
)

@Composable
internal fun MvIcon(name: String, modifier: Modifier, tint: Color, description: String?) {
    val path = remember(name) { PathParser().parsePathString(symbols.getValue(name)).toPath() }
    Canvas(modifier.semantics { if (description != null) contentDescription = description }) {
        val factor = size.minDimension / 24f
        withTransform({
            translate((size.width - size.minDimension) / 2f, (size.height - size.minDimension) / 2f)
            scale(factor, factor, Offset.Zero)
        }) { drawPath(path, tint) }
    }
}

@Composable
internal fun MvAction(label: String, icon: String?, onClick: () -> Unit) = MvAction(label, icon, true, onClick)

@Composable
internal fun MvAction(label: String, icon: String?, enabled: Boolean, onClick: () -> Unit) {
    if (icon == null || !symbols.containsKey(icon)) {
        MvButton(label, Modifier, MvTextStyle.current.copy(color = MvAccent), enabled, onClick = onClick)
    } else {
        Box(Modifier.size(48.dp).alpha(if (enabled) 1f else 0.38f).clickable(enabled = enabled, role = Role.Button, onClick = onClick).semantics { contentDescription = label }, contentAlignment = Alignment.Center) {
            MvIcon(icon, Modifier.size(24.dp), MvAccent, null)
        }
    }
}

/** A line along each edge that has a width, drawn over the background. */
internal fun Modifier.mvEdges(top: Dp, topColor: Color, end: Dp, endColor: Color, bottom: Dp, bottomColor: Color, start: Dp, startColor: Color): Modifier = drawBehind {
    val rtl = layoutDirection == LayoutDirection.Rtl
    val left = if (rtl) end else start
    val right = if (rtl) start else end
    if (top > 0.dp) drawRect(topColor, size = Size(size.width, top.toPx()))
    if (bottom > 0.dp) drawRect(bottomColor, topLeft = Offset(0f, size.height - bottom.toPx()), size = Size(size.width, bottom.toPx()))
    if (left > 0.dp) drawRect(if (rtl) endColor else startColor, size = Size(left.toPx(), size.height))
    if (right > 0.dp) drawRect(if (rtl) startColor else endColor, topLeft = Offset(size.width - right.toPx(), 0f), size = Size(right.toPx(), size.height))
}

/** A shadow as CSS writes one: its offsets, its blur and its color. */
internal fun Modifier.mvShadow(x: Float, y: Float, blur: Float, color: Color, shape: Shape): Modifier =
    if (color.alpha == 0f) this else dropShadow(shape, Shadow(blur.dp, color, 0.dp, DpOffset(x.dp, y.dp)))

/** The height of a line of text of a size, with the points that NativeScript's line-height adds. */
@Composable
internal fun mvLineHeight(size: TextUnit, extra: Float): TextUnit {
    val font = if (size.isSpecified) size else MvTextStyle.current.fontSize
    return if (font.isSp) (font.value * 1.2f + extra).sp else TextUnit.Unspecified
}
