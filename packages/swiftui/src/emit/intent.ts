import type * as ir from '@rafaelaugusto/mavis-compiler-ir'
import { escaped } from '../swift.js'
import { expression } from './expression.js'
import type { Site } from '../site.js'

/** Keep a login reason out of the URL and the persisted stack. The pending
 * operation lives only for the duration of the result wait on the main actor. */
export function intent(i: NonNullable<ir.Store['routeIntent']>, site: Site) {
  const q = (s: string) => '"' + escaped(s) + '"'
  const read = (e: ir.Expression) => expression(e, site)
  return `
@MainActor
func mvOpenIntent(_ path: String, _ source: String) async {
    guard !${read(i.busy)} else { return }
    ${read(i.busy)} = true
    let router = RouterStore.shared
    defer {
        router.mvIntentReason = nil
        ${read(i.busy)} = false
    }
    guard path.hasPrefix("/"), !path.hasPrefix("//"), !path.contains("\\\\"),
          path.removingPercentEncoding != nil,
          router.mvPatterns.contains(where: { routeMatches(route: path, pattern: $0) }) else {
        await router.mvReport(source == "notification" ? ${q(i.invalid)} : ${q(i.unavailable)})
        return
    }
    let primary = path.hasPrefix(${q(i.prefix)})
    if !${read(i.session)} {
        let started = ProcessInfo.processInfo.systemUptime
        let identity = ${read(i.identity)}
        let login = ${q(i.login)}
        let before = router.mvStack
        guard before.last != login else { return }
        let frame = ${read(i.selected)}
        router.mvIntentReason = primary ? ${q(i.primary.reason)} : ${q(i.other.reason)}
        router.mvStack = before + [login]
        let signedIn = await routeWaitBoolean(frame: router.mvFrame, stack: router.mvStack, previous: before, target: login)
        guard !Task.isCancelled, signedIn == true, ${read(i.session)} else { return }
        guard identity === ${read(i.identity)}, frame == ${read(i.selected)},
              (ProcessInfo.processInfo.systemUptime - started) * 1000 < ${i.maxAge} else {
            await router.mvReport(${q(i.ignored)})
            return
        }
    }
    guard ${read(i.session)} else { return }
    ${read(i.selected)} = primary ? ${q(i.primary.frame)} : ${q(i.other.frame)}
    let next = routeStack(stack: router.mvStack, target: path, action: "push",
                          patterns: router.mvPatterns, parents: [${i.parents.map(q).join(', ')}], clearHistory: false)
    guard next.last == path else { return }
    router.mvStack = next
    if source == "notification" { ${read(i.received)} = true }
}`
}
