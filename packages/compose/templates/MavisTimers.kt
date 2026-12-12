package mavis.generated

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * What `setTimeout` and `setInterval` start: work that runs later on the main thread, once or
 * again and again, until it is stopped by its number or the scope of its component ends.
 */
object MvTimers {
    private var next = 0L
    private val running = mutableMapOf<Long, Job>()
    private val everywhere = CoroutineScope(SupervisorJob() + Dispatchers.Main)

    fun start(scope: CoroutineScope?, milliseconds: Double, repeats: Boolean, work: suspend () -> Unit): Long {
        val id = ++next
        val job = (scope ?: everywhere).launch {
            do {
                delay(milliseconds.toLong().coerceAtLeast(0L))
                try {
                    work()
                } catch (error: CancellationException) {
                    throw error
                } catch (error: Exception) {
                    MvLog.error("Mavis", "Unhandled error: " + error.stackTraceToString())
                }
            } while (repeats)
            running.remove(id)
        }
        running[id] = job
        return id
    }

    fun stop(id: Long?) {
        if (id != null) running.remove(id)?.cancel()
    }

    fun stop(id: Double?) = stop(id?.toLong())

    /** What `await new Promise((resolve) => setTimeout(resolve, ms))` waits. */
    suspend fun sleep(milliseconds: Double) = delay(milliseconds.toLong().coerceAtLeast(0L))
}
