package mavis.generated

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableDoubleStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.unit.dp
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.exp
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** What ends a motion early: a number it was moving was taken by another motion, or stilled. */
class MvStilled : RuntimeException() {
    override fun fillInStackTrace(): Throwable = this
}

/** How a number gets where it goes: over a time, eased, or as a weight on a spring would. */
sealed interface MvCurve

class MvTween(val milliseconds: Double, val easing: (Double) -> Double) : MvCurve

class MvSpring(
    val stiffness: Double,
    val damping: Double,
    val mass: Double,
    val velocity: Double = 0.0,
    val clamped: Boolean = false,
) : MvCurve

/**
 * A number that a view shows as it is moved, frame after frame. Only what reads it is drawn
 * again, so a view that reads it in its pose is not laid out again as it moves.
 */
class MvMotion(initial: Double) {
    var value by mutableDoubleStateOf(initial)

    /** Which move has the number: a move that finds another one here ends early. */
    private var turn = 0

    /** How often the number was stilled, which ends the motions that wait to move it. */
    private var stills = 0

    /** How fast the spring that moves it goes, in units a second, which the next spring starts at. */
    private var speed = 0.0
    private var isSprung = false

    /** Stops what moves the number, which stays as it is. */
    fun still() {
        turn += 1
        stills += 1
        speed = 0.0
        isSprung = false
    }

    /** Moves the number to another, and returns once it is there. */
    suspend fun move(to: Double, curve: MvCurve) {
        turn += 1
        val mine = turn
        val from = value
        when (curve) {
            is MvTween -> {
                speed = 0.0
                isSprung = false
                val duration = max(0.0, curve.milliseconds) * 1_000_000
                val start = System.nanoTime()
                while (true) {
                    withFrameNanos { }
                    if (turn != mine) throw MvStilled()
                    val elapsed = (System.nanoTime() - start).toDouble()
                    if (elapsed >= duration) break
                    value = from + (to - from) * curve.easing(elapsed / duration)
                }
                value = to
            }
            is MvSpring -> {
                val initial = -(if (isSprung) speed else curve.velocity)
                isSprung = true
                val zeta = curve.damping / (2 * sqrt(curve.stiffness * curve.mass))
                val omega0 = sqrt(curve.stiffness / curve.mass)
                val omega1 = omega0 * sqrt(max(0.0, 1 - zeta * zeta))
                val x0 = to - from
                var time = 0.0
                var last = System.nanoTime()
                while (true) {
                    withFrameNanos { }
                    if (turn != mine) throw MvStilled()
                    val now = System.nanoTime()
                    time += min((now - last) / 1_000_000_000.0, 0.064)
                    last = now
                    val position: Double
                    if (zeta < 1) {
                        val envelope = exp(-zeta * omega0 * time)
                        val swing = (initial + zeta * omega0 * x0) / omega1
                        position = to - envelope * (swing * sin(omega1 * time) + x0 * cos(omega1 * time))
                        speed = zeta * omega0 * envelope * (sin(omega1 * time) * swing + x0 * cos(omega1 * time)) -
                            envelope * (cos(omega1 * time) * (initial + zeta * omega0 * x0) - omega1 * x0 * sin(omega1 * time))
                    } else {
                        val envelope = exp(-omega0 * time)
                        position = to - envelope * (x0 + (initial + omega0 * x0) * time)
                        speed = envelope * (initial * (time * omega0 - 1) + time * x0 * omega0 * omega0)
                    }
                    val isPast = curve.clamped && (if (from < to) position > to else position < to)
                    if (isPast || (abs(speed) <= 0.001 && abs(to - position) <= 0.001)) break
                    value = position
                }
                value = to
                speed = 0.0
                isSprung = false
            }
        }
    }

    companion object {
        /** Waits in a motion, which ends early when one of the numbers it goes on to move is stilled. */
        suspend fun wait(milliseconds: Double, vararg heeding: MvMotion) {
            if (heeding.isEmpty()) {
                delay(max(1.0, milliseconds).toLong())
                return
            }
            val before = heeding.map { it.stills }
            val end = System.nanoTime() + max(0.0, milliseconds) * 1_000_000
            do {
                withFrameNanos { }
                if (heeding.indices.any { heeding[it].stills != before[it] }) throw MvStilled()
            } while (System.nanoTime() < end)
        }

        /** Starts a motion, which goes on by itself until it ends or its component leaves the screen. */
        fun run(
            scope: CoroutineScope,
            work: suspend () -> Unit,
            ended: (suspend (Boolean) -> Unit)? = null,
        ) {
            scope.launch {
                var finished = true
                try {
                    work()
                } catch (stilled: MvStilled) {
                    finished = false
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Exception) {
                    MvLog.error("Mavis", "Unhandled error: " + error.stackTraceToString())
                    return@launch
                }
                try {
                    ended?.invoke(finished)
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Exception) {
                    MvLog.error("Mavis", "Unhandled error: " + error.stackTraceToString())
                }
            }
        }

        /** Runs the parts of a motion at the same time. When one ends early, all of them do. */
        suspend fun atOnce(vararg parts: suspend () -> Unit) {
            coroutineScope { for (part in parts) launch { part() } }
        }
    }
}

/** How far along a number is, from 0 to 1, at each fraction of its time. */
object MvEasing {
    val linear: (Double) -> Double = { it }
    val sine: (Double) -> Double = { 1 - cos(it * PI / 2) }
    val circle: (Double) -> Double = { 1 - sqrt(1 - it * it) }
    val exponential: (Double) -> Double = { 2.0.pow(10 * (it - 1)) }
    val bounce: (Double) -> Double = { t ->
        if (t < 1 / 2.75) {
            7.5625 * t * t
        } else if (t < 2 / 2.75) {
            val u = t - 1.5 / 2.75
            7.5625 * u * u + 0.75
        } else if (t < 2.5 / 2.75) {
            val u = t - 2.25 / 2.75
            7.5625 * u * u + 0.9375
        } else {
            val u = t - 2.625 / 2.75
            7.5625 * u * u + 0.984375
        }
    }

    fun power(exponent: Double): (Double) -> Double = { it.pow(exponent) }

    fun back(overshoot: Double): (Double) -> Double = { it * it * ((overshoot + 1) * it - overshoot) }

    fun elastic(bounciness: Double): (Double) -> Double =
        { 1 - cos(it * PI / 2).pow(3) * cos(it * bounciness * PI) }

    fun bezier(x1: Double, y1: Double, x2: Double, y2: Double): (Double) -> Double = { t ->
        fun curve(s: Double, a: Double, b: Double): Double {
            val r = 1 - s
            return 3 * r * r * s * a + 3 * r * s * s * b + s * s * s
        }
        var low = 0.0
        var high = 1.0
        var s = t
        for (step in 0 until 24) {
            val x = curve(s, x1, x2)
            if (abs(x - t) < 0.00001) break
            if (x < t) low = s else high = s
            s = (low + high) / 2
        }
        curve(s, y1, y2)
    }

    fun out(shape: (Double) -> Double): (Double) -> Double = { 1 - shape(1 - it) }

    fun inOut(shape: (Double) -> Double): (Double) -> Double =
        { if (it < 0.5) shape(it * 2) / 2 else 1 - shape((1 - it) * 2) / 2 }
}

/** How a view is drawn apart from where it is laid: scaled, then turned, then moved. */
class MvPose(
    val opacity: Double = 1.0,
    val x: Double = 0.0,
    val y: Double = 0.0,
    val scaleX: Double = 1.0,
    val scaleY: Double = 1.0,
    val rotation: Double = 0.0,
)

/**
 * Draws a view in a pose that is worked out where it is drawn, so that a number that moves
 * draws the view again without composing or laying out anything.
 */
fun Modifier.mvPose(pose: () -> MvPose): Modifier = graphicsLayer {
    val drawn = pose()
    alpha = drawn.opacity.toFloat().coerceIn(0f, 1f)
    scaleX = drawn.scaleX.toFloat()
    scaleY = drawn.scaleY.toFloat()
    rotationZ = drawn.rotation.toFloat()
    translationX = drawn.x.dp.toPx()
    translationY = drawn.y.dp.toPx()
}
