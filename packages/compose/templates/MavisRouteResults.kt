package mavis.generated

import kotlinx.coroutines.CompletableDeferred

/** A continuation belongs to the pushed stack prefix in one frame. */
internal object MvRouteResults {
    private class Pending(val frame: String, val stack: List<String>) {
        val result = CompletableDeferred<Any?>()
        var answer: Any? = null
    }
    private val pending = mutableSetOf<Pending>()

    suspend fun waitFor(frame: String, stack: List<String>, previous: List<String>, target: String): Any? {
        if (stack != previous + target) return null
        val entry = Pending(frame, stack)
        pending.add(entry)
        return try { entry.result.await() } finally { pending.remove(entry) }
    }

    fun reply(frame: String, stack: List<String>, value: Any) {
        pending.firstOrNull { it.frame == frame && it.stack == stack }?.answer = value
    }

    fun changed(frame: String, stack: List<String>) {
        val closed = pending.filter { it.frame == frame && stack.take(it.stack.size) != it.stack }
        pending.removeAll(closed.toSet())
        for (entry in closed) entry.result.complete(entry.answer)
    }
}

internal suspend fun routeWaitBoolean(frame: String, stack: List<String>, previous: List<String>, target: String): Boolean? =
    MvRouteResults.waitFor(frame, stack, previous, target) as? Boolean

internal fun routeReplyBoolean(frame: String, stack: List<String>, value: Boolean) =
    MvRouteResults.reply(frame, stack, value)

internal suspend fun routeWaitString(frame: String, stack: List<String>, previous: List<String>, target: String): String? =
    MvRouteResults.waitFor(frame, stack, previous, target) as? String

internal fun routeReplyString(frame: String, stack: List<String>, value: String) =
    MvRouteResults.reply(frame, stack, value)

internal suspend fun routeWaitDouble(frame: String, stack: List<String>, previous: List<String>, target: String): Double? =
    MvRouteResults.waitFor(frame, stack, previous, target) as? Double

internal fun routeReplyDouble(frame: String, stack: List<String>, value: Double) =
    MvRouteResults.reply(frame, stack, value)
