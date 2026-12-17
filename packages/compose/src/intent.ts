import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import { expr, quote as q, type Context } from './kotlin.js'

export function intent(i: NonNullable<ir.Store['routeIntent']>, ctx: Context) {
  const read = (e: ir.Expression) => expr(e, ctx)
  return `
internal suspend fun mvOpenIntent(path: String, source: String) {
    if (${read(i.busy)}) return
    ${read(i.busy)} = true
    val router = RouterStore
    try {
        if (!path.startsWith("/") || path.startsWith("//") || path.contains('\\\\') ||
            runCatching { java.net.URLDecoder.decode(path, "UTF-8") }.isFailure ||
            router.mvPatterns.none { routeMatches(path, it) }) {
            router.mvReport(if (source == "notification") ${q(i.invalid)} else ${q(i.unavailable)})
            return
        }
        val primary = path.startsWith(${q(i.prefix)})
        if (!${read(i.session)}) {
            val started = System.nanoTime()
            val identity = ${read(i.identity)}
            val login = ${q(i.login)}
            val before = router.mvStack
            if (before.lastOrNull() == login) return
            val frame = ${read(i.selected)}
            router.mvIntentReason = if (primary) ${q(i.primary.reason)} else ${q(i.other.reason)}
            router.mvStack = before + login
            val signedIn = routeWaitBoolean(router.mvFrame, router.mvStack, before, login)
            if (signedIn != true || !${read(i.session)}) return
            if (identity !== ${read(i.identity)} || frame != ${read(i.selected)} ||
                (System.nanoTime() - started) / 1_000_000 >= ${i.maxAge}L) {
                router.mvReport(${q(i.ignored)})
                return
            }
        }
        if (!${read(i.session)}) return
        ${read(i.selected)} = if (primary) ${q(i.primary.frame)} else ${q(i.other.frame)}
        val next = routeStack(router.mvStack, path, "push", router.mvPatterns, listOf(${i.parents.map((p) => q(p)).join(', ')}), false)
        if (next.lastOrNull() != path) return
        router.mvStack = next
        if (source == "notification") ${read(i.received)} = true
    } finally {
        router.mvIntentReason = null
        ${read(i.busy)} = false
    }
}`
}
