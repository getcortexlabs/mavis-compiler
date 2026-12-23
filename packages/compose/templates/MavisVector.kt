package mavis.generated

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.RoundRect
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Matrix
import androidx.compose.ui.graphics.Paint
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.PathFillType
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.DrawStyle
import androidx.compose.ui.graphics.drawscope.Fill
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.drawIntoCanvas
import androidx.compose.ui.graphics.drawscope.withTransform
import androidx.compose.ui.graphics.vector.PathNode
import androidx.compose.ui.graphics.vector.PathParser
import kotlin.math.sqrt

/** What a shape is filled or outlined with. */
sealed interface MvInk {
    class Solid(val color: Color) : MvInk

    /** A color written as text and read as the app runs. Nothing is drawn with `none`. */
    class Written(val text: String) : MvInk

    class Linear(val x1: Float, val y1: Float, val x2: Float, val y2: Float, val stops: List<MvStop>, val inShape: Boolean) : MvInk

    class Radial(val cx: Float, val cy: Float, val r: Float, val stops: List<MvStop>, val inShape: Boolean) : MvInk
}

class MvStop(val offset: Float, val color: MvInk, val opacity: Float = 1f)

class MvPaint(
    val fill: MvInk? = null,
    val stroke: MvInk? = null,
    val width: Float = 1f,
    val cap: StrokeCap = StrokeCap.Butt,
    val join: StrokeJoin = StrokeJoin.Miter,
    val dash: FloatArray? = null,
    val evenOdd: Boolean = false,
    val opacity: Float = 1f,
    val fillOpacity: Float = 1f,
    val strokeOpacity: Float = 1f,
)

enum class MvVectorFit { Meet, Slice, Stretch }

fun mvBox(x: Float, y: Float, width: Float, height: Float): Rect = Rect(x, y, x + width, y + height)

/**
 * A drawing of shapes written in the units of `box`, which is laid in the middle of the size the
 * view has and scaled to it.
 */
@Composable
fun MvVector(modifier: Modifier, box: Rect? = null, fit: MvVectorFit = MvVectorFit.Meet, shapes: MvPen.() -> Unit) {
    Canvas(modifier.clipToBounds()) {
        val frame = box ?: Rect(0f, 0f, size.width / density, size.height / density)
        if (frame.width <= 0f || frame.height <= 0f || size.width <= 0f || size.height <= 0f) return@Canvas
        var across = size.width / frame.width
        var down = size.height / frame.height
        if (fit == MvVectorFit.Meet) {
            across = minOf(across, down)
            down = across
        } else if (fit == MvVectorFit.Slice) {
            across = maxOf(across, down)
            down = across
        }
        withTransform({
            translate((size.width - frame.width * across) / 2f, (size.height - frame.height * down) / 2f)
            scale(across, down, pivot = Offset.Zero)
            translate(-frame.left, -frame.top)
        }) { MvPen(this, frame).shapes() }
    }
}

/** What draws the shapes of a drawing, in the units of its box. */
class MvPen internal constructor(private val scope: DrawScope, val box: Rect) {
    fun path(data: String, paint: MvPaint) {
        val nodes = mvPathNodes.getOrPut(data) {
            try {
                PathParser().parsePathString(mvPathData(data)).toNodes()
            } catch (_: Exception) {
                emptyList()
            }
        }
        if (nodes.isNotEmpty()) draw(PathParser().addPathNodes(nodes).toPath(), paint)
    }

    fun rect(x: Float, y: Float, width: Float, height: Float, rx: Float? = null, ry: Float? = null, paint: MvPaint) {
        if (width <= 0f || height <= 0f) return
        val across = (rx ?: ry ?: 0f).coerceIn(0f, width / 2f)
        val down = (ry ?: rx ?: 0f).coerceIn(0f, height / 2f)
        val frame = Rect(x, y, x + width, y + height)
        draw(Path().apply {
            if (across > 0f && down > 0f) addRoundRect(RoundRect(frame, CornerRadius(across, down))) else addRect(frame)
        }, paint)
    }

    fun circle(cx: Float, cy: Float, r: Float, paint: MvPaint) = ellipse(cx, cy, r, r, paint)

    fun ellipse(cx: Float, cy: Float, rx: Float, ry: Float, paint: MvPaint) {
        if (rx <= 0f || ry <= 0f) return
        draw(Path().apply { addOval(Rect(cx - rx, cy - ry, cx + rx, cy + ry)) }, paint)
    }

    fun line(x1: Float, y1: Float, x2: Float, y2: Float, paint: MvPaint) {
        val outline = Path().apply {
            moveTo(x1, y1)
            lineTo(x2, y2)
        }
        draw(outline, paint, fills = false)
    }

    /** Shapes that are moved, turned around `origin`, scaled and made faint as one. */
    fun group(
        opacity: Float = 1f,
        x: Float = 0f,
        y: Float = 0f,
        scale: Float = 1f,
        rotation: Float = 0f,
        originX: Float = 0f,
        originY: Float = 0f,
        shapes: MvPen.() -> Unit,
    ) {
        val seen = opacity.coerceIn(0f, 1f)
        scope.withTransform({
            translate(x + originX, y + originY)
            rotate(rotation, pivot = Offset.Zero)
            scale(scale, scale, pivot = Offset.Zero)
            translate(-originX, -originY)
        }) {
            if (seen >= 1f) {
                MvPen(this, box).shapes()
            } else {
                drawIntoCanvas { canvas ->
                    canvas.saveLayer(Rect(-1e5f, -1e5f, 1e5f, 1e5f), Paint().apply { alpha = seen })
                    MvPen(this, box).shapes()
                    canvas.restore()
                }
            }
        }
    }

    private fun draw(outline: Path, paint: MvPaint, fills: Boolean = true) {
        val bounds = outline.getBounds()
        val seen = paint.opacity.coerceIn(0f, 1f)
        if (paint.evenOdd) outline.fillType = PathFillType.EvenOdd
        val fill = paint.fill
        if (fills && fill != null) shade(outline, fill, seen * paint.fillOpacity.coerceIn(0f, 1f), bounds, Fill)
        val stroke = paint.stroke
        if (stroke != null && paint.width > 0f) {
            val dash = paint.dash?.takeIf { it.size >= 2 && it.size % 2 == 0 }
            val style = Stroke(paint.width, 4f, paint.cap, paint.join, dash?.let { PathEffect.dashPathEffect(it) })
            shade(outline, stroke, seen * paint.strokeOpacity.coerceIn(0f, 1f), bounds, style)
        }
    }

    private fun stops(written: List<MvStop>, opacity: Float): Array<Pair<Float, Color>> =
        written.mapNotNull { stop ->
            val color = when (val ink = stop.color) {
                is MvInk.Solid -> ink.color
                is MvInk.Written -> mvColor(ink.text)
                else -> null
            } ?: return@mapNotNull null
            stop.offset.coerceIn(0f, 1f) to color.copy(alpha = color.alpha * stop.opacity.coerceIn(0f, 1f) * opacity)
        }.toTypedArray()

    private fun shade(outline: Path, ink: MvInk, opacity: Float, bounds: Rect, style: DrawStyle) {
        when (ink) {
            is MvInk.Solid -> scope.drawPath(outline, ink.color, alpha = opacity, style = style)
            is MvInk.Written -> mvColor(ink.text)?.let { scope.drawPath(outline, it, alpha = opacity, style = style) }
            is MvInk.Linear -> {
                val colors = stops(ink.stops, opacity)
                if (colors.isEmpty()) return
                gradient(outline, bounds, ink.inShape, style) { left, top, across, down, _ ->
                    Brush.linearGradient(
                        colorStops = colors,
                        start = Offset(left + ink.x1 * across, top + ink.y1 * down),
                        end = Offset(left + ink.x2 * across, top + ink.y2 * down),
                    )
                }
            }
            is MvInk.Radial -> {
                val colors = stops(ink.stops, opacity)
                if (colors.isEmpty()) return
                gradient(outline, bounds, ink.inShape, style) { left, top, across, down, around ->
                    Brush.radialGradient(
                        colorStops = colors,
                        center = Offset(left + ink.cx * across, top + ink.cy * down),
                        radius = (ink.r * around).coerceAtLeast(0.0001f),
                    )
                }
            }
        }
    }

    /**
     * A gradient written in fractions of the shape fills it where the shape is one unit wide and
     * tall, so that it is as the shape is. Along an outline, its points are those fractions of the
     * shape.
     */
    private fun gradient(
        outline: Path,
        bounds: Rect,
        inShape: Boolean,
        style: DrawStyle,
        brush: (left: Float, top: Float, across: Float, down: Float, around: Float) -> Brush,
    ) {
        if (!inShape) return scope.drawPath(outline, brush(0f, 0f, 1f, 1f, 1f), style = style)
        val across = bounds.width
        val down = bounds.height
        if (across <= 0f || down <= 0f) return
        if (style !is Fill) {
            val around = sqrt((across * across + down * down) / 2f)
            return scope.drawPath(outline, brush(bounds.left, bounds.top, across, down, around), style = style)
        }
        val unit = Path().apply {
            addPath(outline)
            fillType = outline.fillType
            transform(
                Matrix(
                    floatArrayOf(
                        1f / across, 0f, 0f, 0f,
                        0f, 1f / down, 0f, 0f,
                        0f, 0f, 1f, 0f,
                        -bounds.left / across, -bounds.top / down, 0f, 1f,
                    ),
                ),
            )
        }
        scope.withTransform({
            translate(bounds.left, bounds.top)
            scale(across, down, pivot = Offset.Zero)
        }) { drawPath(unit, brush(0f, 0f, 1f, 1f, 1f), style = Fill) }
    }
}

/** The outlines that were read, the least used of which give way to new ones. */
private val mvPathNodes = object : LinkedHashMap<String, List<PathNode>>(64, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, List<PathNode>>): Boolean = size > 256
}

/**
 * The data of a path with each number of its arcs apart. The two flags of an arc are one digit
 * each, and may be written with nothing between them and the number that follows, as in
 * `a5 5 0 110 10`.
 */
private fun mvPathData(data: String): String {
    if (data.indexOf('a') < 0 && data.indexOf('A') < 0) return data
    val apart = StringBuilder(data.length + 16)
    var command = ' '
    var argument = 0
    var at = 0
    while (at < data.length) {
        val character = data[at]
        if (character.isLetter() && character != 'e' && character != 'E') {
            command = character
            argument = 0
            apart.append(character)
            at++
            continue
        }
        if (character.isWhitespace() || character == ',') {
            at++
            continue
        }
        val isFlag = (command == 'a' || command == 'A') && (argument % 7 == 3 || argument % 7 == 4)
        val start = at
        if (isFlag) {
            at++
        } else {
            if (character == '-' || character == '+') at++
            var hasPoint = false
            while (at < data.length) {
                val next = data[at]
                if (next.isDigit()) {
                    at++
                } else if (next == '.' && !hasPoint) {
                    hasPoint = true
                    at++
                } else if ((next == 'e' || next == 'E') && at > start) {
                    at++
                    if (at < data.length && (data[at] == '-' || data[at] == '+')) at++
                } else {
                    break
                }
            }
            if (at == start) at++
        }
        apart.append(data, start, at).append(' ')
        argument++
    }
    return apart.toString()
}

private val mvNamedColors: Map<String, String> = mapOf(/* named colors */)

/** A color written as CSS writes it: in hexadecimal, as `rgb()` or `rgba()`, or by a name. */
fun mvColor(written: String): Color? {
    val text = written.trim().lowercase()
    val value = mvNamedColors[text] ?: text
    if (value.startsWith("#")) {
        var digits = value.drop(1)
        if (digits.length !in listOf(3, 4, 6, 8) || digits.any { it !in "0123456789abcdef" }) return null
        if (digits.length < 6) digits = digits.map { "$it$it" }.joinToString("")
        val channel = { at: Int -> digits.substring(at, at + 2).toInt(16) / 255f }
        return Color(channel(0), channel(2), channel(4), if (digits.length == 8) channel(6) else 1f)
    }
    if (!value.startsWith("rgb") || !value.endsWith(")") || !value.contains("(")) return null
    val parts = value.substringAfter("(").dropLast(1).split(",").map { it.trim().toFloatOrNull() }
    if (parts.size !in 3..4 || parts.any { it == null }) return null
    val channels = parts.filterNotNull()
    if (channels.take(3).any { it < 0f || it > 255f }) return null
    val alpha = channels.getOrElse(3) { 1f }
    if (alpha < 0f || alpha > 1f) return null
    return Color(channels[0] / 255f, channels[1] / 255f, channels[2] / 255f, alpha)
}
