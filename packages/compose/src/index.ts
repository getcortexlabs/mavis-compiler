import { intent } from './intent.js'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import { listBuilders, motionName } from './kotlin.js'
import { readFileSync } from 'node:fs'
import {
  changeName,
  eventName,
  expr,
  name,
  quote,
  reject,
  statements,
  type,
  type Context,
  type Helper,
} from './kotlin.js'
import { scoped, view } from './view.js'
import { slotSignature } from './slots.js'
import { codec, modelCodec } from './storage.js'
import { packaged } from './project.js'
import { kotlinPackage, VIEWS_PACKAGE, type Layer } from './layout.js'
import { nativeFiles } from './native.js'
import { permissionsSource } from './permissions.js'
import { pushSource } from './push.js'

const COMPOSE_IMPORTS = `import androidx.compose.runtime.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.*
import androidx.compose.foundation.text.BasicText
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.*
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.*
import androidx.compose.ui.unit.*`

/** What the file of a component imports: animation for a transition, and coroutines to launch. */
function uiImports(component: ir.Component): string {
  let animates = false
  let identified = false
  let selected = false
  let overlap = false
  ir.visit(component, {
    view(node) {
      if (node.kind === 'when' && node.transition) animates = true
      if ('access' in node && node.access?.identifier) identified = true
      if ('access' in node && node.access?.selected) selected = true
      if ('style' in node && ((node.style.margin?.top ?? 0) < 0 || node.style.measured?.marginTop))
        overlap = true
    },
  })
  return [
    COMPOSE_IMPORTS,
    ...(selected
      ? [
          'import androidx.compose.ui.semantics.semantics',
          'import androidx.compose.ui.semantics.selected',
        ]
      : []),
    ...(overlap ? ['import androidx.compose.ui.layout.layout'] : []),
    ...(animates ? ['import androidx.compose.animation.*'] : []),
    ...(identified ? ['import androidx.compose.ui.platform.testTag'] : []),
    ...(component.functions.some((f) => f.async) ? ['import kotlinx.coroutines.launch'] : []),
  ].join('\n')
}

const PREVIEW_IMPORT = 'import androidx.compose.ui.tooling.preview.Preview'

/**
 * A preview of the composable for Android Studio, with a sample of each prop that has no default
 * value, which a release build leaves out as nothing calls it.
 */
function preview(c: ir.Component, module: ir.Module, ctx: Context): string {
  if (!ir.previewable(c)) return ''
  const models = [...module.models, ...c.models]
  const model = (wanted: string) => models.find((m) => m.name === wanted)
  const given = c.props
    .filter((p) => !p.default)
    .flatMap((p) => {
      const value = expr(ir.sample(p.type, p.name, model), { ...ctx, span: p.span })
      const passed = `${name(p.name)} = ${value}`
      return p.bound ? [passed, `${name(changeName(p.name))} = {}`] : [passed]
    })
  const out = new ir.Writer()
  out.line()
  out.line('@Preview(showBackground = true)')
  out.line('@Composable')
  out.block(`private fun ${c.name}Preview() {`, () =>
    out.line(`${name(c.name)}(${given.join(', ')})`),
  )
  return out.toString()
}

/** The start of a file in one of the layers of an app, which sees the layers that it uses. */
function header(base: string, layer: Layer, uses: Layer[], imports: string): string {
  const own = uses.filter((used) => used !== layer).map((used) => `import ${base}.${used}.*`)
  return `package ${base}.${layer}\n\n${[imports, ...own].filter(Boolean).join('\n')}\n`
}

function model(
  m: ir.Model,
  out: ir.Writer,
  ctx: Context,
  local: boolean,
  persistent: boolean,
  writtenFields?: ReadonlySet<ir.Field>,
): void {
  const klass = type({ kind: 'object', name: m.name }, ctx)
  out.line(`${local ? 'private ' : ''}class ${klass}(`)
  const mutable = (f: ir.Field) => writtenFields?.has(f) ?? true
  out.indent(() =>
    m.fields.forEach((f) =>
      out.line(`${mutable(f) ? '' : 'val '}${name(f.name)}: ${type(f.type, ctx)},`),
    ),
  )
  out.line(') {')
  out.indent(() =>
    m.fields
      .filter(mutable)
      .forEach((f) =>
        out.line(`var ${name(f.name)}: ${type(f.type, ctx)} by mutableStateOf(${name(f.name)})`),
      ),
  )
  if (persistent) out.indent(() => modelCodec(m, klass, ctx, out))
  out.line('}')
}
/**
 * A component is a composable and the state holder behind it, as Google's guide to app
 * architecture has them: the holder keeps the state, the values computed from it and the logic
 * that changes it, and the composable lays out what it reads and runs its effects.
 */
function component(
  c: ir.Component,
  components: Map<string, ir.Component>,
  ctx: Context,
  pushed: boolean,
  storedModels: ReadonlySet<ir.Model>,
  stateName: string,
  writtenFields?: ReadonlySet<ir.Field>,
): string {
  const out = new ir.Writer()
  for (const m of c.models) {
    model(m, out, ctx, true, storedModels.has(m), writtenFields)
    out.line()
  }
  const params = [
    ...c.props.flatMap((p) => {
      const value = { name: p.name, type: type(p.type, ctx), fallback: '' }
      if (p.default) value.fallback = ` = ${expr(p.default, { ...ctx, span: p.span })}`
      if (!p.bound) return [value]
      return [value, { name: changeName(p.name), type: `(${value.type}) -> Unit`, fallback: '' }]
    }),
    ...c.events.map((e) => ({
      name: eventName(e.name),
      type: `(${e.parameters.map((p) => type(p.type, ctx)).join(', ')}) -> Unit`,
      fallback:
        ' = {' +
        (e.parameters.length ? ' ' + e.parameters.map(() => '_').join(', ') + ' ->' : '') +
        ' }',
    })),
  ]
  const members = [...c.state, ...c.computed, ...c.functions, ...c.props].map((n) => n.name)
  const seen = new Set(members)
  for (const p of c.props.filter((p) => p.bound)) {
    const n = changeName(p.name)
    if (seen.has(n))
      reject({ ...ctx, span: p.span }, 'reserved-name', `The ${p.name} model collides with ${n}`)
    seen.add(n)
  }
  for (const e of c.events) {
    const n = eventName(e.name)
    if (seen.has(n))
      reject({ ...ctx, span: e.span }, 'reserved-name', `The ${e.name} event collides with ${n}`)
    seen.add(n)
  }
  const stored = c.state.filter((s) => s.storageKey)
  const slots = ir.httpSlots(c)
  const timers = startsTimers(c)
  const moved = ir.movedStates(c)
  const launches = c.functions.some((f) => f.async) || timers
  const awaitable = ctx.awaitable ?? new Set<string>()
  const launching =
    awaitable.size > 0 ||
    c.functions.some((f) => f.async && !awaitable.has(f.name) && ir.mayFail(f.body))
  const watchers = c.watchers.map((w, i) => ({
    ...w,
    method: `__mvWatch${i}`,
    captured: capturedIn(w.body, c),
    early:
      w.immediate &&
      !w.sources.some((s) => s.previous) &&
      runsAtCreation(
        w.body,
        w.sources.map((s) => s.source),
        c,
      ),
  }))
  const effects = c.effects.map((e, i) => ({
    ...e,
    method: `__mvEffect${i}`,
    captured: capturedIn(e.body, c),
    trace: ir.trace(e.body, c),
    early: runsAtCreation(e.body, [], c),
  }))
  const early = [...watchers, ...effects].filter((run) => run.early)
  if (
    early.length > 1 &&
    !runsAtCreation(
      early.flatMap((run) => run.body),
      early.flatMap((run) => ('sources' in run ? run.sources.map((s) => s.source) : [])),
      c,
    )
  )
    for (const run of early) run.early = false
  const given = [
    ...(slots.size || launches
      ? [
          `${timers ? 'val ' : launches ? 'private val ' : ''}__mvScope: kotlinx.coroutines.CoroutineScope`,
        ]
      : []),
    ...(stored.length ? ['__mvStore: MvStore'] : []),
    ...params.map((p, i) => `private val __mvArg${i}: State<${p.type}>`),
  ]
  if (given.length) {
    out.line(`private class ${stateName}(`)
    out.indent(() => given.forEach((each) => out.line(each + ',')))
    out.line(') {')
  } else out.line(`private class ${stateName} {`)
  out.indent(() => {
    for (const slot of slots) out.line(`val ${slot} = MvRequestOwner(__mvScope)`)
    for (const [i, p] of params.entries())
      out.line(`val ${name(p.name)}: ${p.type} get() = __mvArg${i}.value`)
    for (const s of c.state) {
      const seed = expr(s.initial, { ...ctx, span: s.span })
      const initial = s.storageKey
        ? `__mvStore.read(${quote(s.storageKey)}, ${codec(s.type, ctx)}${s.secure ? ', secure = true' : ''}) { ${seed} }`
        : seed
      if (moved.has(s.name)) {
        const kept = motionName(s.name)
        out.line(`val ${kept} = MvMotion(${initial})`)
        out.line(`var ${name(s.name)}: Double`)
        out.indent(() => {
          out.line(`get() = ${kept}.value`)
          out.block('set(value) {', () => out.line(`${kept}.value = value`))
        })
        continue
      }
      out.line(`var ${name(s.name)}: ${type(s.type, ctx)} by mutableStateOf(${initial})`)
    }
    if (c.computed.some((p) => p.dependencies)) {
      out.block('private class Memo<T : Any> {', () => {
        out.line('private var keys: List<Any?>? = null')
        out.line('private var cached: T? = null')
        out.block('fun read(next: List<Any?>, calculate: () -> T): T {', () => {
          out.line('if (keys == next) cached?.let { return it }')
          out.line('val value = calculate()')
          out.line('keys = next')
          out.line('cached = value')
          out.line('return value')
        })
      })
    }
    for (const [i, p] of c.computed.entries()) {
      const value = expr(p.value, { ...ctx, span: p.span })
      const declared = `val ${name(p.name)}: ${type(p.type, ctx)}`
      if (p.dependencies) {
        const keys = p.dependencies.map((dep) => dependencyKey(dep, ctx))
        out.line(`private val __mvMemo${i} = Memo<${type(p.type, ctx)}>()`)
        out.line(`${declared} get() = __mvMemo${i}.read(listOf(${keys.join(', ')})) { ${value} }`)
      } else out.line(`${declared} by derivedStateOf(structuralEqualityPolicy()) { ${value} }`)
    }
    if (early.some((run) => run.early)) {
      out.line()
      out.block('init {', () => {
        for (const run of early.filter((each) => each.early))
          out.line(
            `${run.method}(${
              'sources' in run
                ? run.sources
                    .filter((s) => s.value)
                    .map((s) => expr(s.source, ctx))
                    .join(', ')
                : ''
            })`,
          )
      })
    }
    for (const f of c.functions) {
      const args = f.parameters.map((p) => `${name(p.name)}: ${type(p.type, ctx)}`)
      const inside = { ...ctx, builders: listBuilders(f.body) }
      const later = awaitable.has(f.name)
      out.line()
      if (!f.parameters.length && OBJECT_METHODS.has(f.name))
        out.line(`@JvmName("mv${f.name[0]!.toUpperCase()}${f.name.slice(1)}")`)
      out.block(
        `${later ? 'suspend ' : ''}fun ${name(f.name)}(${args.join(', ')})${f.result ? ': ' + type(f.result, ctx) : ''} {`,
        () => {
          if (!f.async || later) return statements(f.body, out, inside)
          const launcher = ir.mayFail(f.body) ? '__mvLaunch' : '__mvScope.launch'
          out.block(`${launcher} mvAsync@{`, () =>
            statements(f.body, out, { ...inside, owner: `this@${stateName}` }, 'mvAsync'),
          )
        },
      )
    }
    if (launching) {
      out.line()
      out.block('fun __mvLaunch(block: suspend () -> Unit) {', () =>
        out.block('__mvScope.launch {', () => {
          out.line('try {')
          out.indent(() => out.line('block()'))
          out.line('} catch (__mvError: kotlin.coroutines.cancellation.CancellationException) {')
          out.indent(() => out.line('throw __mvError'))
          out.line('} catch (__mvError: Exception) {')
          out.indent(() =>
            out.line(
              `MvLog.error(${quote(c.name)}, "Unhandled error: " + __mvError.stackTraceToString())`,
            ),
          )
          ctx.helpers.add('log')
          out.line('}')
        }),
      )
    }
    for (const w of watchers) {
      const args = [
        ...w.sources.flatMap((s) =>
          [s.value, s.previous].flatMap((local) =>
            local === undefined ? [] : [`${name(local)}: ${type(s.source.type, ctx)}`],
          ),
        ),
        ...w.captured.map((each) => `${name(each.name)}: ${type(each.value.type, ctx)}`),
      ]
      out.line()
      out.block(`fun ${w.method}(${args.join(', ')}) {`, () =>
        statements(w.body, out, { ...ctx, span: w.span, builders: listBuilders(w.body) }),
      )
    }
    for (const e of effects) {
      const args = e.captured.map((each) => `${name(each.name)}: ${type(each.value.type, ctx)}`)
      out.line()
      out.block(`fun ${e.method}(${args.join(', ')}) {`, () =>
        statements(e.body, out, { ...ctx, span: e.span, builders: listBuilders(e.body) }),
      )
    }
  })
  out.line('}')
  out.line()
  out.line('@Composable')
  out.line(`fun ${name(c.name)}(`)
  out.indent(() => {
    params.forEach((p) => out.line(`${name(p.name)}: ${p.type}${p.fallback},`))
    out.line('__mvModifier: Modifier = Modifier,')
    if (pushed) out.line('__mvBack: (() -> Unit)? = null,')
    const given = slotSignature(c, components, ctx, (views, parent) =>
      scoped(views, parent, components),
    )
    for (const slot of given) out.line(`${slot},`)
  })
  out.line(') {')
  const inside = { ...ctx, owner: '__mvState', components }
  out.indent(() => {
    params.forEach((p, i) => out.line(`val __mvArg${i} = rememberUpdatedState(${name(p.name)})`))
    const args = params.map((_, i) => '__mvArg' + i)
    if (stored.length) {
      out.line('val __mvStore = mvStore()')
      args.unshift('__mvStore')
    }
    if (slots.size || launches) {
      out.line('val __mvScope = rememberCoroutineScope()')
      args.unshift('__mvScope')
    }
    out.line(
      `val __mvState = remember${stored.length ? '(__mvStore)' : ''} { ${stateName}(${args.join(', ')}) }`,
    )
    for (const s of stored)
      out.line(
        `MvPersist(__mvStore, ${quote(s.storageKey!)}, ${codec(s.type, ctx)}) { __mvState.${name(s.name)} }`,
      )
    if (c.pageEvents) {
      out.block('if (MvActive.current) {', () => {
        out.block('DisposableEffect(__mvState) {', () => {
          if (c.pageEvents?.enter) out.line(`__mvState.${name(c.pageEvents.enter)}()`)
          out.line(
            c.pageEvents?.leave
              ? `onDispose { __mvState.${name(c.pageEvents.leave)}() }`
              : 'onDispose {}',
          )
        })
      })
    }
    if (c.leaveGuard) {
      const g = c.leaveGuard
      out.line(
        'var mvPendingExit by remember(mvRouteEntry) { mutableStateOf<(() -> Unit)?>(null) }',
      )
      out.block('DisposableEffect(mvRouteEntry) {', () => {
        out.block('RouterStore.history.guardLeave(mvRouteEntry) { resume ->', () => {
          out.line(`if (__mvState.${name(g.dirty)}) { mvPendingExit = resume; true } else false`)
        })
        out.line('onDispose { RouterStore.history.guardLeave(mvRouteEntry, null) }')
      })
      const ui = 'androidx.compose.material3'
      out.block('if (mvPendingExit != null) {', () => {
        out.line(
          `${ui}.AlertDialog(onDismissRequest = { mvPendingExit = null }, title = { ${ui}.Text(${quote(g.title)}) }, text = { ${ui}.Text(${quote(g.message)}) },`,
        )
        out.line(
          `confirmButton = { ${ui}.TextButton(onClick = { mvPendingExit?.invoke(); mvPendingExit = null }) { ${ui}.Text(${quote(g.ok)}) } },`,
        )
        out.line(
          `dismissButton = { ${ui}.TextButton(onClick = { mvPendingExit = null }) { ${ui}.Text(${quote(g.cancel)}) } })`,
        )
      })
    }
    for (const state of c.state) {
      const draft = state.pageState
      if (!draft) continue
      const args = `mvRouteEntry, ${quote(draft.key)}, ${quote(draft.field)}`
      const field = '__mvState.' + name(state.name)
      if (draft.restoreModel) {
        const coder = codec(state.type, ctx)
        out.block('LaunchedEffect(mvRouteEntry) {', () => {
          out.line(
            `RouterStore.history.read(${args}, ${draft.limit})?.let { raw -> runCatching { ${coder}.decode(kotlinx.serialization.json.Json.parseToJsonElement(raw), true) }.getOrNull()?.let { __mvState.${name(draft.restoreModel!)}(it) } }`,
          )
          out.block(`snapshotFlow { MvJSON.encode(${field}, ${coder}) }.collect { value ->`, () => {
            out.line(`if (value != null) RouterStore.history.write(${args}, value)`)
            out.line('RouterStore.persist()')
          })
        })
        continue
      }
      const guard = draft.choices
        ? '?.takeIf { it in listOf(' + draft.choices.map((c) => quote(c)).join(', ') + ') }'
        : ''
      out.block('LaunchedEffect(mvRouteEntry) {', () => {
        if (draft.indexCount)
          out.line(
            `RouterStore.history.read(${args}, 10)?.toIntOrNull()?.takeIf { it in 0 until ${draft.indexCount} }?.let { ${field} = it.toDouble() }`,
          )
        else
          out.line(
            `RouterStore.history.read(${args}, ${draft.limit})${guard}?.let { ${field} = it }`,
          )
        out.block(`snapshotFlow { ${field} }.collect { value ->`, () => {
          out.line(
            `RouterStore.history.write(${args}, ${draft.indexCount ? 'value.toInt().toString()' : 'value'})`,
          )
          out.line('RouterStore.persist()')
        })
      })
    }
    for (const memo of c.computed.filter((p) => p.dependencies))
      out.line(`__mvState.${name(memo.name)}`)
    for (const capture of c.captures ?? [])
      out.line(`val ${name(capture.name)} = ${expr(capture.value, inside)}`)
    for (const [i, w] of watchers.entries()) watcher(i, w, w.early, out, inside)
    if (c.links) {
      const [url] = c.links.parameters
      out.line(
        `val __mvOnLink by rememberUpdatedState(mvLink@{ ${url ? name(url) : '_'}: String ->`,
      )
      out.indent(() => statements(c.links!.body, out, inside, 'mvLink'))
      out.line('})')
      out.line('LaunchedEffect(Unit) { for (__mvLink in MvLinks.opened) __mvOnLink(__mvLink) }')
    }
    for (const e of effects) {
      const tr = e.trace
      const loc = { ...inside, span: e.span }
      if (tr.unknown || tr.own || tr.raised || !tr.reads.length) {
        reject(
          loc,
          'unsupported-effect',
          tr.unknown ?? 'The effect needs identifiable dependencies and independent writes',
        )
        continue
      }
      const ready = e.early ? started(`${e.method}Started`, out) : undefined
      out.block(`LaunchedEffect(${tr.reads.map((r) => expr(r, loc)).join(', ')}) {`, () => {
        if (ready) skipFirst(ready, out)
        out.line(`__mvState.${e.method}(${e.captured.map((each) => name(each.name)).join(', ')})`)
      })
    }
    view(
      c.view,
      out,
      inside,
      undefined,
      '__mvModifier',
      pushed ? { name: '__mvBack', optional: true } : undefined,
    )
  })
  out.line('}')
  if (c.background) {
    const made = [
      'this',
      ...(stored.length ? ['mvAppStore()'] : []),
      ...params.map((p) => `mutableStateOf(${p.fallback.replace(/^ = /, '')})`),
    ]
    out.line()
    out.block(`suspend fun ${c.name}Background() {`, () =>
      out.block('kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.Main) {', () =>
        out.line(`${stateName}(${made.join(', ')}).${name(ir.BACKGROUND)}()`),
      ),
    )
  }
  return out.toString()
}

/** Whether a component starts a timer or a motion, which run in the scope of the component. */
function startsTimers(c: ir.Component): boolean {
  let found = false
  ir.visit(c, {
    statement(node) {
      if (node.kind === 'startTimer' || node.kind === 'motion') found = true
    },
  })
  return found
}

type Capture = NonNullable<ir.Component['captures']>[number]

/**
 * The values of the render that a watcher or an effect reads. The composable holds them, so its
 * method on the state holder takes each one as an argument.
 */
function capturedIn(body: ir.Statement[], c: ir.Component): Capture[] {
  const read = new Set<string>()
  ir.visitStatements(body, {
    expression(e) {
      if (e.kind === 'local') read.add(e.name)
    },
  })
  return (c.captures ?? []).filter((each) => read.has(each.name))
}

/**
 * Whether a watcher or an effect can first run as its state holder is made, before anything is
 * drawn, as Vue runs one in `setup`. One that raises an event, sends a request, writes what it
 * reads, reads what is only known as the component renders or starts a motion waits for the first
 * frame instead.
 */
function runsAtCreation(body: ir.Statement[], sources: ir.Expression[], c: ir.Component): boolean {
  if (c.captures?.length) return false
  const reads: ir.Statement[] = sources.map((value) => ({
    kind: 'let',
    name: '__mvSource',
    type: value.type,
    value,
    mutable: false,
    span: c.span,
  }))
  const { unknown, own, raised } = ir.trace([...reads, ...body], c)
  return !unknown && !own && raised === undefined && !requests(body, c, new Set())
}

function requests(body: ir.Statement[], c: ir.Component, entered: Set<string>): boolean {
  let found = false
  const enter = (fn: string) => {
    if (entered.has(fn)) return
    entered.add(fn)
    const declared = c.functions.find((candidate) => candidate.name === fn)
    if (declared && requests(declared.body, c, entered)) found = true
  }
  ir.visitStatements(body, {
    statement(node) {
      if (node.kind === 'http' || node.kind === 'motion') found = true
      if (node.kind === 'call') enter(node.function)
    },
    expression(node) {
      if (node.kind === 'invoke') enter(node.function)
    },
  })
  return found
}

function dependencyKey(key: ir.Expression, ctx: Context): string {
  const value = expr(key, ctx)
  return key.type.kind === 'double' ? `(${value}).toBits()` : value
}

/** A flag that an effect has seen its first values, which it already ran with. */
function started(local: string, out: ir.Writer): string {
  out.line(`val ${local} = remember { booleanArrayOf(false) }`)
  return local
}

function skipFirst(flag: string, out: ir.Writer): void {
  out.block(`if (!${flag}[0]) {`, () => {
    out.line(`${flag}[0] = true`)
    out.line('return@LaunchedEffect')
  })
}

function watcher(
  index: number,
  w: ir.Watcher & { method: string; captured: Capture[] },
  early: boolean,
  out: ir.Writer,
  ctx: Context,
): void {
  const loc = { ...ctx, span: w.span }
  const prefix = `__mvWatch${index}_`
  const keys = w.sources.map((s, i) => {
    const k = prefix + i
    out.line(`val ${k} = ${w.sameValue ? dependencyKey(s.source, loc) : expr(s.source, loc)}`)
    if (s.previous) out.line(`val ${k}Old = remember { mutableStateOf(${k}) }`)
    return k
  })
  const ready = !w.immediate || early ? started(`${prefix}ready`, out) : undefined
  out.block(`LaunchedEffect(${keys.join(', ')}) {`, () => {
    const args: string[] = []
    for (const [i, s] of w.sources.entries()) {
      if (s.previous) out.line(`val ${prefix}${i}Before = ${keys[i]}Old.value`)
      if (s.previous) out.line(`${keys[i]}Old.value = ${keys[i]}`)
      if (s.value) args.push(w.sameValue ? expr(s.source, loc) : keys[i]!)
      if (s.previous) args.push(`${prefix}${i}Before`)
    }
    for (const each of w.captured) args.push(name(each.name))
    if (ready) skipFirst(ready, out)
    out.line(`__mvState.${w.method}(${args.join(', ')})`)
  })
}

function template(file: string): string {
  return readFileSync(new URL(`../templates/${file}`, import.meta.url), 'utf8')
}

const libraryTypes = new Set([
  'Modifier',
  'Color',
  'Alignment',
  'State',
  'List',
  'String',
  'Long',
  'Double',
  'Boolean',
  'Unit',
  'Row',
  'Column',
  'Box',
  'BasicText',
  'Spacer',
  'FontWeight',
  'TextAlign',
  'TextStyle',
  'Arrangement',
  'MvButton',
  'MvInput',
  'MvIcon',
  'MvToggle',
  'MvAction',
  'MvActive',
  'mvNavigationFocus',
  'MvAccent',
  'MvTextStyle',
  'MvBackground',
  'MvGlass',
  'MvTheme',
])

/** A file of Mavis Compiler's own, in the layer that it belongs to and in the package of the app. */
/** A date as JSON writes it, the text of `toJSON`, or null for an invalid one. */
const DATE_CODEC = `
internal val MvCodecs.date: MvCodec<MvDate>
    get() = MvCodec(
        { value, _ -> if (value.time.isNaN()) JsonNull else JsonPrimitive(value.iso) },
        { json, _ -> if (json is JsonNull) MvDate(Double.NaN) else MvDate.parse(json.jsonPrimitive.content) },
    )
`

function holdsDate(type: ir.Type): boolean {
  if (type.kind === 'array') return holdsDate(type.element)
  if (type.kind === 'map') return holdsDate(type.value)
  if (type.kind === 'optional') return holdsDate(type.of)
  return type.kind === 'date'
}

function support(base: string, layer: Layer, path: string, contents: string): ir.OutputFile {
  return {
    path: `${layer}/${path}`,
    contents: contents.replace(/^package mavis\.generated$/m, `package ${base}.${layer}`),
  }
}

/** A state holder is named after its composable, unless that name is taken. */
function holderName(component: string, taken: Set<string>): string {
  const candidates = [`${component}State`, `${component}StateHolder`]
  let chosen = candidates.find((candidate) => !taken.has(candidate))
  for (let n = 2; !chosen; n++)
    if (!taken.has(`${component}State${n}`)) chosen = `${component}State${n}`
  taken.add(chosen)
  return chosen
}

export { kotlinPackage }

export const compose: ir.Backend = {
  name: 'compose',
  emit(authored, given = {}) {
    const [module, options] = ir.withFreeNames(authored, given, libraryTypes)
    const { app, platform = 'mobile', assets, natives, translations } = options
    const storage = ir.serializationPlan(module)
    const writtenFields = app ? ir.writtenModelFields(module) : undefined
    const diagnostics: ir.Diagnostic[] = [...storage.diagnostics]
    const base = app ? kotlinPackage(app.identifier) : VIEWS_PACKAGE
    let tabs = false
    let advancedFields = false
    let pictures = false,
      vectors = false,
      pinned = false,
      decks = false,
      covers = false,
      sharedImages = false,
      statusBar = false
    let networkImages = false
    let interactions = false,
      anchoredLists = false
    let forms = false
    let hasDestinations = false
    let presentations = false
    let routedModals = false
    let trackedScroll = false
    const media = new Set<'web' | 'video' | 'map'>()
    for (const c of module.components)
      ir.visitViews([c.view], {
        view(n) {
          if (
            n.kind === 'form' ||
            n.kind === 'section' ||
            n.kind === 'progress' ||
            (n.kind === 'input' && (n.secure || n.keyboard || n.submit || n.submitLabel || n.error))
          )
            forms = true
          if (
            n.kind === 'pressable' ||
            ('access' in n && n.access?.navigationFocus) ||
            ('style' in n && n.style.maxWidth !== undefined) ||
            (n.kind === 'input' && (n.focused || n.focus || n.blur))
          )
            interactions = true
          if (n.kind === 'list' && (n.initialAnchor || n.followEnd || n.scrollTo))
            anchoredLists = true
          if (n.kind === 'tabs') tabs = true
          if (n.kind === 'scroll' && (n.pageScroll || n.indicators)) trackedScroll = true
          if (n.kind === 'scroll' && n.statusBoundary && platform === 'mobile') statusBar = true
          if (n.kind === 'picture' && n.transitionTag) sharedImages = true
          if (
            n.kind === 'datePicker' ||
            n.kind === 'slider' ||
            n.kind === 'menu' ||
            (n.kind === 'screen' && n.search)
          )
            advancedFields = true
          if (n.kind === 'web' || n.kind === 'video' || n.kind === 'map') media.add(n.kind)
          if (n.kind === 'vector') vectors = true
          if (n.kind === 'stack' && (n.under || n.over)) pinned = true
          if (n.kind === 'deck') decks = true
          if (n.kind === 'cover') covers = true
          if (n.kind === 'picture') {
            pictures = true
            if (
              n.source.kind === 'uri' &&
              (n.source.value.kind !== 'literal' || /^https?:/i.test(String(n.source.value.value)))
            )
              networkImages = true
          }
          if (n.kind === 'navigation' && n.destination) hasDestinations = true
          if (n.kind === 'navigation' && n.routeModals) routedModals = true
          if (n.kind === 'picker' || (n.kind === 'screen' && n.presentations?.length))
            presentations = true
        },
      })
    const helpers = new Set<Helper>()
    const components = new Map(module.components.map((c) => [c.name, c]))
    const files: ir.OutputFile[] = []
    const pushed = ir.destinationComponents(module)
    const reserved = new Set(libraryTypes)
    if (app && platform === 'mobile') reserved.add('MainActivity')
    if (interactions) reserved.add('MvPressable')
    if (anchoredLists) reserved.add('MvAnchoredList')
    if (tabs) for (const n of ['MvTab', 'MvTabs', 'MvTabBar']) reserved.add(n)
    if (advancedFields) for (const n of ['MvSearch', 'MvDatePicker', 'MvCivilDay']) reserved.add(n)
    if (pictures)
      for (const n of ['MvPicture', 'MvPictureCache', 'MvDecodedPicture']) reserved.add(n)
    if (forms) for (const n of ['MvForm', 'MvSection', 'MvProgress', 'MvFormInput']) reserved.add(n)
    if (storage.http)
      for (const n of ['MvRequest', 'MvRequestOwner', 'MvRefresh', 'MvSocket']) reserved.add(n)
    if (storage.http || storage.enabled || storage.json)
      for (const n of ['MvCodec', 'MvCodecs']) reserved.add(n)
    if (storage.enabled) for (const n of ['MvStore', 'MvPersist']) reserved.add(n)
    if (routedModals) reserved.add('MvRouteHost')
    if (presentations) for (const n of ['MvPicker', 'MvSheet', 'MvAlert']) reserved.add(n)
    if (hasDestinations) reserved.add('MvNavigation')
    for (const d of [...module.components, ...module.models]) {
      if (reserved.has(d.name))
        diagnostics.push({
          code: 'reserved-name',
          message: `${d.name} is also a generated Kotlin name`,
          span: d.span,
        })
      reserved.add(d.name)
    }
    const taken = new Set([
      ...reserved,
      ...module.components.flatMap((c) => c.models.map((m) => m.name)),
    ])
    const handWritten = new Map((module.natives ?? []).map((native) => [native.name, native]))
    const written: { c: ir.Component; body: string; previewed: boolean }[] = []
    for (const c of module.components) {
      const ctx: Context = {
        assets,
        natives: handWritten,
        component: c,
        helpers,
        diagnostics,
        span: c.span,
        owner: 'this',
        constants: new Map(),
        awaitable: awaitableFunctions(c),
      }
      const names = [...c.props, ...c.functions, ...c.computed, ...c.state, ...c.models]
      if (
        names.some(
          (n) =>
            n.name.startsWith('__mv') && n.name !== ir.BACKGROUND && !n.name.startsWith(ir.MOUNTED),
        )
      )
        reject(
          ctx,
          'reserved-name',
          'Names starting with __mv are reserved for generated Kotlin locals',
        )
      const body = component(
        c,
        components,
        ctx,
        pushed.has(c.name),
        storage.models,
        holderName(c.name, taken),
        writtenFields,
      )
      const shown = app && platform === 'mobile' ? preview(c, module, ctx) : ''
      const made = [...ctx.constants!].map(([code, named]) => `private val ${named} = ${code}`)
      const ended = made.length ? `${body}\n${made.join('\n')}\n` : body
      written.push({ c, body: ended + shown, previewed: shown !== '' })
    }
    const stores = (module.stores ?? []).map((s) => {
      const out = new ir.Writer()
      const component = ir.storeComponent(s)
      store(s, out, { component, span: s.span, owner: s.name, diagnostics, helpers })
      return { s, body: out.toString() }
    })
    const data = storage.http || storage.enabled || storage.json
    const uses: Layer[] = [
      ...(module.models.length || stores.length ? (['model'] as const) : []),
      'designsystem',
      ...(data ? (['data'] as const) : []),
      ...(helpers.size ? (['util'] as const) : []),
      ...(handWritten.size ? (['platform'] as const) : []),
    ]
    const needed = ir.mergeRequirements(
      module.requirements ?? [],
      diagnostics,
      platform === 'mobile' ? 'android' : 'desktop',
    )
    files.push(
      ...nativeFiles(
        module.natives ?? [],
        natives,
        { platform, base, models: module.models.length > 0 },
        diagnostics,
      ),
    )
    if (module.natives?.some((native) => native.kind === 'function' && native.builtIn))
      files.push({
        path: 'platform/MavisPermissions.kt',
        contents: permissionsSource(base, needed.permissions, platform === 'mobile'),
      })
    if (ir.asksForPhotos(module.natives))
      files.push({
        path: 'platform/MavisPhotos.kt',
        contents: template(
          platform === 'mobile' ? 'MavisPhotosAndroid.kt' : 'MavisPhotosDesktop.kt',
        ).replace(/^package mavis\.generated$/m, `package ${base}.platform`),
      })
    if (ir.routes(module.natives))
      files.push({
        path: 'platform/MavisRouter.kt',
        contents: template('MavisRouter.kt').replace(
          /^package mavis\.generated$/m,
          `package ${base}.platform`,
        ),
      })
    if (ir.measuresWindow(module.natives))
      files.push({
        path: 'platform/MavisWindow.kt',
        contents: template('MavisWindow.kt').replace(
          /^package mavis\.generated$/m,
          `package ${base}.platform`,
        ),
      })
    if (ir.sells(module.natives))
      files.push({
        path: 'platform/MavisPurchases.kt',
        contents: template(
          platform === 'mobile' ? 'MavisPurchasesAndroid.kt' : 'MavisPurchasesDesktop.kt',
        ).replace(/^package mavis\.generated$/m, `package ${base}.platform`),
      })
    if (ir.reportsErrors(module.natives))
      files.push({
        path: 'platform/MavisSentry.kt',
        contents: `// Generated by Mavis Compiler\npackage ${base}.platform\n\nimport io.sentry.Sentry\nimport io.sentry.SentryLevel\n\n/** Sends an error to the Sentry project of the app, with what the app did before it. */\nfun reportError(message: String) {\n    Sentry.captureMessage(message, SentryLevel.ERROR)\n}\n`,
      })
    const signing = ir.signsIn(module.natives)
    const signIn = (file: string) =>
      template(file).replace(/^package mavis\.generated$/m, `package ${base}.platform`)
    if (platform === 'mobile' && signing.has(ir.AUTHENTICATE))
      files.push({ path: 'platform/MavisAuth.kt', contents: signIn('MavisAuthAndroid.kt') })
    if (platform === 'mobile' && signing.has(ir.SIGN_IN_WITH_GOOGLE))
      files.push({ path: 'platform/MavisGoogle.kt', contents: signIn('MavisGoogleAndroid.kt') })
    const without = [...signing].filter(
      (name) => platform !== 'mobile' || name === ir.SIGN_IN_WITH_APPLE,
    )
    if (without.length)
      files.push({
        path: 'platform/MavisSignIn.kt',
        contents: `// Generated by Mavis Compiler\npackage ${base}.platform\n${without
          .map(
            (name) =>
              `\n/** ${platform === 'mobile' ? 'Apple has no sign in for Android' : 'A desktop app made with Compose signs in with none'}: it gives null. */\n@Suppress("RedundantSuspendModifier", "UNUSED_PARAMETER")\nsuspend fun ${name}(${name === ir.AUTHENTICATE ? 'url: String, callbackScheme: String' : name === ir.SIGN_IN_WITH_GOOGLE ? 'iosClientId: String, webClientId: String' : ''}): String? = null\n`,
          )
          .join('')}`,
      })
    if (ir.usesDevice(module.natives))
      files.push({
        path: 'platform/MavisDevice.kt',
        contents: template(
          platform === 'mobile' ? 'MavisDeviceAndroid.kt' : 'MavisDeviceDesktop.kt',
        ).replace(/^package mavis\.generated$/m, `package ${base}.platform`),
      })
    if (ir.asksForNotifications(module.natives))
      files.push({
        path: 'platform/MavisNotifications.kt',
        contents: template(
          platform === 'mobile' ? 'MavisNotificationsAndroid.kt' : 'MavisNotificationsDesktop.kt',
        ).replace(/^package mavis\.generated$/m, `package ${base}.platform`),
      })
    if (ir.asksForPush(module.natives))
      files.push({
        path: 'platform/MavisPush.kt',
        contents: pushSource(base, platform === 'mobile'),
      })
    for (const { c, body, previewed } of written)
      files.push({
        path: `ui/${c.name}.kt`,
        contents: `// Generated by Mavis Compiler from ${c.span.file.replace(/[\r\n]/g, ' ')}\n${header(base, 'ui', uses, uiImports(c) + (previewed ? `\n${PREVIEW_IMPORT}` : ''))}\n${body}`,
      })
    for (const { s, body } of stores) {
      const imports = body.includes('kotlinx.coroutines.coroutineScope {')
        ? 'import androidx.compose.runtime.*\nimport kotlinx.coroutines.launch'
        : 'import androidx.compose.runtime.*'
      const layers: Layer[] = [
        ...(s.routeIntent || s.routeInputs || s.routeHooks ? (['platform'] as const) : []),
        ...(storage.json || s.state.some((state) => state.storageKey) ? (['data'] as const) : []),
        ...(helpers.size ? (['util'] as const) : []),
      ]
      files.push({
        path: `model/${s.name}.kt`,
        contents: `// Generated by Mavis Compiler from ${s.span.file.replace(/[\r\n]/g, ' ')}\n${header(base, 'model', layers, imports)}\n${body}`,
      })
    }
    for (const m of module.models) {
      const c = module.components[0]
      if (!c) continue
      const out = new ir.Writer()
      const persistent = storage.models.has(m)
      const layers: Layer[] = [
        ...(persistent ? (['data'] as const) : []),
        ...(m.fields.some((field) => holdsDate(field.type)) ? (['util'] as const) : []),
      ]
      out.line(header(base, 'model', layers, 'import androidx.compose.runtime.*'))
      model(
        m,
        out,
        { component: { ...c, models: [] }, span: m.span, owner: 'this', diagnostics, helpers },
        false,
        persistent,
        writtenFields,
      )
      files.push({ path: `model/${m.name}.kt`, contents: out.toString() })
    }
    const own = (layer: Layer, path: string, contents: string) =>
      files.push(support(base, layer, path, contents))
    own(
      'designsystem',
      'Controls.kt',
      template('MavisControls.kt').replace('/* touch size */', platform === 'mobile' ? '48' : '0'),
    )
    if (module.components.some((each) => each.links))
      own('designsystem', 'Links.kt', template('MavisLinks.kt'))
    if (trackedScroll)
      own(
        'designsystem',
        'Scroll.kt',
        template('MavisScroll.kt').replace(
          '    /* status */\n',
          statusBar
            ? '    if(statusBoundary != null) MvStatusBar(remember(state,density,statusBoundary) { derivedStateOf { state.maxValue <= 0 || state.value.toDouble() < minOf(statusBoundary * density, state.maxValue.toDouble()) } }.value)\n'
            : '',
        ),
      )
    if (statusBar) own('designsystem', 'StatusBar.kt', template('MavisStatusBar.kt'))
    if (sharedImages || routedModals) own('designsystem', 'Zoom.kt', template('MavisZoom.kt'))
    if (module.stores?.some((s) => s.routeHistory))
      own(
        'designsystem',
        'HistoryButton.kt',
        template('MavisHistoryButton.kt').replace(
          'mavis.generated.platform.*',
          base + '.platform.*',
        ),
      )
    if (module.stores?.some((s) => s.routeResults))
      own('model', 'RouteResults.kt', template('MavisRouteResults.kt'))
    if (module.stores?.some((s) => s.routeRestore))
      own(
        'model',
        'SavedStacks.kt',
        template('MavisSavedStacks.kt').replace(
          'mavis.generated.platform.routeMatches',
          base + '.platform.routeMatches',
        ),
      )
    if (module.stores?.some((s) => s.routeDiagnostics))
      own(
        'model',
        'RouteDiagnostics.kt',
        template('MavisRouteDiagnostics.kt').replace(
          'mavis.generated.platform.routeMatches',
          base + '.platform.routeMatches',
        ),
      )
    if (routedModals) {
      const android = platform === 'mobile'
      own(
        'designsystem',
        'RouteHost.kt',
        template('MavisRouteHost.kt')
          .replace('/* zoom */ false', String(sharedImages))
          .replace('mavis.generated.platform.routeMatches', base + '.platform.routeMatches')
          .replace(
            'androidx.compose.material3.*',
            android ? 'androidx.compose.material3.*' : 'androidx.compose.material.*',
          ) + template(android ? 'MavisRouteDialogAndroid.kt' : 'MavisRouteDialogDesktop.kt'),
      )
    }
    if (hasDestinations) {
      const androidBack =
        platform === 'mobile'
          ? '    androidx.activity.compose.BackHandler(active && path.isNotEmpty(), goBack)\n'
          : ''
      own(
        'designsystem',
        'Navigation.kt',
        template('MavisNavigation.kt').replace('    /* system back */\n', androidBack),
      )
    }
    if (tabs)
      own(
        'designsystem',
        'Tabs.kt',
        template('MavisTabs.kt')
          .replace('/* tab bar */', platform === 'mobile' ? 'BottomTabs' : 'TopTabs')
          .replace(
            '/* android icon */',
            platform === 'mobile'
              ? `if (tab.drawable != null) {
        MvTabIcon(tab.drawable, if (tab.id == current) bar.selected else bar.normal)
        return
    }`
              : '',
          ),
      )
    if (tabs && platform === 'mobile')
      own('designsystem', 'TabIcon.kt', template('MavisTabIconAndroid.kt'))
    if (advancedFields) own('designsystem', 'Fields.kt', template('MavisFields.kt'))
    if (pictures) {
      own('designsystem', 'Picture.kt', template('MavisPicture.kt'))
      own(
        'designsystem',
        'ImageDecoder.kt',
        template(platform === 'mobile' ? 'MavisImageAndroid.kt' : 'MavisImageDesktop.kt'),
      )
    }
    if (pinned) own('designsystem', 'Pinned.kt', template('MavisPinned.kt'))
    if (decks) own('designsystem', 'Deck.kt', template('MavisDeck.kt'))
    if (covers)
      own(
        'designsystem',
        'Cover.kt',
        template('MavisCover.kt') +
          template(platform === 'mobile' ? 'MavisCoverAndroid.kt' : 'MavisCoverDesktop.kt'),
      )
    if (vectors)
      own(
        'designsystem',
        'Vector.kt',
        template('MavisVector.kt').replace(
          '/* named colors */',
          Object.entries(ir.NAMED_COLORS)
            .map(([name, hexadecimal]) => `"${name}" to "${hexadecimal}"`)
            .join(', '),
        ),
      )
    const resources = new Map([...(assets?.values() ?? [])].map((asset) => [asset.path, asset]))
    if ([...resources.keys()].some((path) => /\.(ttf|otf)$/i.test(path)))
      own(
        'designsystem',
        'Font.kt',
        template(platform === 'mobile' ? 'MavisFontAndroid.kt' : 'MavisFontDesktop.kt'),
      )
    if (presentations) {
      const android = platform === 'mobile'
      const controls = template('MavisPresentations.kt').replace(
        '/* material version */',
        android ? '3' : '',
      )
      const sheet = template(android ? 'MavisSheetAndroid.kt' : 'MavisSheetDesktop.kt')
      own('designsystem', 'Presentations.kt', controls + '\n' + sheet)
    }
    if (interactions) own('designsystem', 'Interaction.kt', template('MavisInteraction.kt'))
    if (written.some(({ body }) => body.includes('MvRouteCard(')))
      own('designsystem', 'RouteCard.kt', template('MavisRouteCard.kt'))
    const mobile = platform === 'mobile'
    if (!mobile && media.size) own('designsystem', 'Media.kt', template('MavisMediaDesktop.kt'))
    if (mobile && media.has('web'))
      own('designsystem', 'WebView.kt', template('MavisMediaAndroid.kt'))
    if (mobile && media.has('video'))
      own('designsystem', 'Video.kt', template('MavisVideoAndroid.kt'))
    if (mobile && media.has('map')) {
      own('designsystem', 'Map.kt', template('MavisMapAndroid.kt'))
      if (app && !app.maps?.androidKey)
        diagnostics.push({
          code: 'missing-maps-key',
          message:
            'A Map on Android shows Google Maps, which needs a key: give it in mavis.json, as "maps": { "androidKey": "…" }',
          span: module.components[0]!.span,
        })
    }
    if (anchoredLists) own('designsystem', 'AnchoredList.kt', template('MavisAnchoredList.kt'))
    if (forms) own('designsystem', 'Forms.kt', template('MavisForms.kt'))
    if (data) own('data', 'Json.kt', template('MavisJSON.kt'))
    if (storage.json) own('data', 'JsonValue.kt', template('MavisJSONValue.kt'))
    if (storage.http) own('data', 'Http.kt', template('MavisHTTP.kt'))
    if (files.some(({ contents }) => /\bMvSocket\(/.test(contents)))
      own('data', 'Socket.kt', template('MavisSocket.kt'))
    if (storage.enabled) {
      own('data', 'Storage.kt', template('MavisStorage.kt'))
      own(
        'data',
        'StoragePlatform.kt',
        template(
          platform === 'mobile' ? 'MavisStorageAndroid.kt' : 'MavisStorageDesktop.kt',
        ).replace(
          '/* app id */',
          app
            ? quote(app.identifier)
            : 'System.getProperty("mavis.app.id") ?: java.io.File(System.getProperty("sun.java.command", "Mavis").substringBefore(\' \')).name',
        ),
      )
    }
    if (helpers.delete('dates'))
      own(
        'util',
        'Dates.kt',
        template('MavisDates.kt')
          .replace(
            '/* imports */',
            data ? `import ${base}.data.*\nimport kotlinx.serialization.json.*` : '',
          )
          .replace('/* json */', data ? DATE_CODEC : '') +
          template(platform === 'mobile' ? 'MavisDatesAndroid.kt' : 'MavisDatesDesktop.kt'),
      )
    if (helpers.delete('limitedText'))
      own('util', 'LimitedText.kt', template('MavisLimitedText.kt'))
    if (helpers.delete('refresh')) own('util', 'Refresh.kt', template('MavisRefresh.kt'))
    if (helpers.delete('collections'))
      own('util', 'Collections.kt', template('MavisCollections.kt'))
    if (helpers.delete('lists')) own('util', 'Lists.kt', template('MavisLists.kt'))
    if (helpers.delete('motion')) {
      helpers.add('log')
      own('util', 'Motion.kt', template('MavisMotion.kt'))
    }
    if (helpers.delete('log'))
      own(
        'util',
        'Log.kt',
        template(platform === 'mobile' ? 'MavisLogAndroid.kt' : 'MavisLogDesktop.kt'),
      )
    if (helpers.delete('timers')) own('util', 'Timers.kt', template('MavisTimers.kt'))
    if (helpers.delete('listItems'))
      own('designsystem', 'ListItems.kt', template('MavisListItems.kt'))
    if (helpers.delete('i18n')) {
      own('util', 'I18n.kt', template('MavisI18n.kt'))
      own('util', 'Translations.kt', translationTable(`${base}.util`, translations, platform))
    }
    if (helpers.size) own('util', 'Numbers.kt', template('MavisNumbers.kt'))
    if (app) {
      const root = components.get(app.root)
      if (!root) throw new Error(`${app.root} is not a component of the module`)
      if (root.props.some((p) => !p.default))
        diagnostics.push({
          code: 'unsupported-app',
          message: 'The root of an app must take no required props',
          span: root.span,
        })
      for (const each of components.values())
        if (each !== root && each.background)
          diagnostics.push({
            code: 'unsupported-background',
            message: `onBackgroundRefresh is called in ${root.name}, the component the app opens on`,
            span: each.span,
          })
      if (
        platform === 'mobile' &&
        !/^[A-Za-z][A-Za-z0-9_]*(?:\.[A-Za-z][A-Za-z0-9_]*)+$/.test(app.identifier)
      )
        diagnostics.push({
          code: 'unsupported-app',
          message:
            'An Android application ID needs two or more dot-separated names starting with letters',
          span: root.span,
        })
    }
    return {
      files: diagnostics.length
        ? []
        : app
          ? packaged(
              files,
              app,
              base,
              platform,
              [...resources.values()],
              networkImages || storage.http || media.size > 0,
              app.maps?.androidKey && media.has('map')
                ? {
                    ...needed,
                    androidMetadata: [
                      ...needed.androidMetadata,
                      { name: 'com.google.android.geo.API_KEY', value: app.maps.androidKey },
                    ],
                  }
                : needed,
              translations && files.some(({ path }) => path === 'util/Translations.kt')
                ? [...translations.languages.keys()]
                : [],
              components.get(app.root)?.background,
            )
          : [...files, ...[...resources.values()].map((f) => ({ ...f, path: 'mavis/' + f.path }))],
      diagnostics: diagnostics.sort(ir.byPosition),
    }
  },
}

/** The async functions of a component that are awaited, or give a result. */
/** What every object of the JVM has, which a function of a component would clash with. */
const OBJECT_METHODS = new Set(['notify', 'notifyAll', 'wait', 'getClass', 'finalize', 'clone'])

function awaitableFunctions(c: ir.Component): Set<string> {
  const awaited = ir.awaitedFunctions(c)
  return new Set(
    c.functions.filter((f) => f.async && (f.result || awaited.has(f.name))).map((f) => f.name),
  )
}

/** A store is one object for the whole app, whose states Compose observes wherever they are read. */
function store(s: ir.Store, out: ir.Writer, ctx: Context): void {
  out.block(`object ${s.name} {`, () => {
    if (s.routeHistory) {
      const { frames, selection, patterns } = s.routeHistory
      out.line(`val mvPatterns = listOf(${patterns.map((p) => quote(p)).join(', ')})`)
      if (s.routeIntent && selection) {
        out.block('val mvFrame: String get() {', () => {
          for (const f of frames.slice(1))
            if (f.tab)
              out.line(`if (${expr(selection, ctx)} == ${quote(f.tab)}) return ${quote(f.name)}`)
          out.line(`return ${quote(frames[0]!.name)}`)
        })
        out.line('var mvIntentReason: String? by mutableStateOf(null)')
        out.line('var mvMessage: String? by mutableStateOf(null)')
        out.line('private var mvAck: kotlinx.coroutines.CompletableDeferred<Unit>? = null')
        out.block('suspend fun mvReport(message: String) {', () => {
          out.line('val ack = kotlinx.coroutines.CompletableDeferred<Unit>()')
          out.line('mvAck = ack')
          out.line('mvMessage = message')
          out.line('try { ack.await() } finally { mvMessage = null; mvAck = null }')
        })
        out.line('fun mvDismiss() { mvAck?.complete(Unit) }')
      }
      out.line('val mvCanGoBack: Boolean get() = mvStack.size > 1')
      out.line('var mvStack: List<String>')
      out.indent(() => {
        for (const write of [false, true]) {
          out.block(write ? 'set(value) {' : 'get() {', () => {
            const use = (path: string) => (write ? `${name(path)} = value` : `return ${name(path)}`)
            if (selection)
              for (const f of frames.slice(1))
                if (f.tab)
                  out.line(
                    `if (${expr(selection, ctx)} == ${quote(f.tab)}) { ${use(f.path)}${write ? '; return' : ''} }`,
                  )
            out.line(use(frames[0]!.path))
          })
        }
      })
    }
    for (const { source, pattern, initial } of s.routeInputs ?? []) {
      out.line(
        `internal val ${name(source.name)} = MvRouteInputs<${type(source.type, ctx)}>(${quote(pattern)}, ${expr(initial, ctx)})`,
      )
    }
    const restore = s.routeRestore
    if (restore) {
      const list = (paths: string[]) => 'listOf(' + paths.map((p) => quote(p)).join(', ') + ')'
      const { patterns, modals, restricted, maxAge, target, frames, allowed } = restore
      out.line(
        `internal val history = MvSavedStacks(${list(patterns)}, ${list(modals)}, ${list(restricted)}, ${maxAge}L)`,
      )
      out.line(
        `private var saved = history.load(${expr(target, ctx)}, ${allowed ? expr(allowed, ctx) : 'true'})`,
      )
      out.block('internal fun persist() {', () => {
        out.line(
          `${expr(target, ctx)} = history.save(mapOf(${frames.map((f) => quote(f.name) + ' to ' + name(f.path)).join(', ')}))`,
        )
      })
    }
    const diagnostics = s.routeDiagnostics
    if (diagnostics) {
      const { patterns, maxEvents, maxRecords, maxBytes, frames, selection } = diagnostics
      out.line(
        `internal val diagnostics = MvRouteDiagnostics(listOf(${patterns.map((p) => quote(p)).join(', ')}), ${maxEvents}, ${maxRecords}, ${maxBytes})`,
      )
      out.block('internal fun capture(boundary: String) {', () => {
        const stacks = frames.map(
          (f) =>
            `Triple(${quote(f.name)}, ${name(f.path)}, ${selection && f.tab ? (selection.store === s.name ? name(selection.name) : expr(selection, ctx)) + ' == ' + quote(f.tab) : 'true'})`,
        )
        out.line(`diagnostics.capture(boundary, listOf(${stacks.join(', ')}))`)
      })
    }
    for (const state of s.state) {
      const initial = expr(state.initial, { ...ctx, span: state.span })
      const seed = state.storageKey
        ? `mvAppStore().read(${quote(state.storageKey)}, ${codec(state.type, ctx)}${state.secure ? ', secure = true' : ''}) { ${initial} }`
        : initial
      const field = name(state.name)
      const held = type(state.type, ctx)
      const frame = (
        diagnostics?.frames ??
        restore?.frames ??
        s.routeResults ??
        s.routeHooks?.frames
      )?.find((f) => f.path === state.name)
      if (frame) {
        const value = '__mv_' + state.name
        const start = restore ? `saved[${quote(frame.name)}] ?: ${seed}` : seed
        out.line(`private var ${value}: ${held} by mutableStateOf(${start})`)
        out.line(`var ${field}: ${held}`)
        out.indent(() => {
          out.line(`get() = ${value}`)
          out.block('set(next) {', () => {
            out.line(`if (next == ${value}) return`)
            if (restore)
              out.line(
                `if (history.blocked(${quote(frame.name)}, ${value}, next) { ${field} = next }) return`,
              )
            if (diagnostics)
              out.line(
                `val operation = if (next.size < ${value}.size) "back" else if (next.size == ${value}.size) "replace" else "push"`,
              )
            if (s.routeHooks?.writes.some((w) => w.from)) out.line(`val previous = ${value}`)
            for (const { source } of s.routeInputs ?? []) {
              const input = expr(source, ctx)
              out.line(
                `${input} = ${name(source.name)}.update(${quote(frame.name)}, ${value}, next, ${input})`,
              )
            }
            out.line(`${value} = next`)
            if (s.routeResults) out.line(`MvRouteResults.changed(${quote(frame.name)}, next)`)
            if (restore) out.line('persist()')
            for (const write of s.routeHooks?.writes ?? []) {
              const path = (write.from ? 'previous' : 'next') + '.lastOrNull().orEmpty()'
              out.line(
                expr(write.target, ctx) + ' = ' + (write.full ? path : 'routePath(' + path + ')'),
              )
            }
            if (!diagnostics) return
            out.line(
              `diagnostics.event(${quote(frame.name)}, next.lastOrNull().orEmpty(), operation)`,
            )
            out.line('capture("event")')
          })
        })
      } else if (!state.setting) out.line(`var ${field}: ${held} by mutableStateOf(${seed})`)
      else {
        const value = '__mv_' + state.name
        const target = expr(state.setting.target, ctx)
        out.line(`private var ${value}: ${held} by mutableStateOf(${seed})`)
        out.line(`var ${field}: ${held}`)
        out.indent(() => {
          out.line(`get() = ${value}`)
          out.block('set(next) {', () => {
            if (!state.setting!.json) out.line(`if (next == ${value}) return`)
            out.line(`${value} = next`)
            if (state.setting!.json)
              out.line(`MvJSON.encode(next, ${codec(state.type, ctx)})?.let { ${target} = it }`)
            else out.line(`${target} = next`)
          })
        })
      }
    }
    if (restore) out.line('init { saved = emptyMap() }')
    if (diagnostics) out.line('init { capture("initial") }')
    for (const fn of s.functions ?? []) {
      const params = fn.parameters.map((p) => `${name(p.name)}: ${type(p.type, ctx)}`)
      out.block(
        `private fun ${name(fn.name)}(${params.join(', ')})${fn.result ? ': ' + type(fn.result, ctx) : ''} {`,
        () => statements(fn.body, out, { ...ctx, builders: listBuilders(fn.body) }),
      )
    }
    const stored = s.state.filter((state) => state.storageKey)
    if (stored.length)
      out.block('init {', () => {
        for (const state of stored)
          out.line(
            `mvAppStore().persist(${quote(state.storageKey!)}, ${codec(state.type, ctx)}) { ${name(state.name)} }`,
          )
      })
    for (const computed of s.computed) {
      const value = expr(computed.value, { ...ctx, span: computed.span })
      out.line(`val ${name(computed.name)}: ${type(computed.type, ctx)} get() = ${value}`)
    }
  })
  if (s.routeIntent) out.line(intent(s.routeIntent, ctx))
}

/** The texts of every language, which `MvI18n` reads the language of the person from. */
function translationTable(
  pkg: string,
  translations: ir.Translations | undefined,
  platform: ir.Platform,
): string {
  const languages = [...(translations?.languages ?? [])]
  const preferred =
    platform === 'mobile'
      ? `if (android.os.Build.VERSION.SDK_INT >= 24) {
        val list = android.os.LocaleList.getDefault()
        (0 until list.size()).map { list[it].toLanguageTag() }
    } else {
        listOf(java.util.Locale.getDefault().toLanguageTag())
    }`
      : 'listOf(java.util.Locale.getDefault().toLanguageTag())'
  const tables = languages.map(([, texts], index) => {
    const flat = ir.flatTexts(texts)
    return flat.length
      ? `private fun mvTexts${index}(): Map<String, String> = hashMapOf(\n${flat.map(([key, text]) => `    ${quote(key)} to ${quote(text)},`).join('\n')}\n)`
      : `private fun mvTexts${index}(): Map<String, String> = emptyMap()`
  })
  return `package ${pkg}

internal const val mvFallback = ${quote(translations?.fallback ?? 'en')}

internal fun mvPreferredLanguages(): List<String> =
    ${preferred}

internal val mvLanguages: Map<String, () -> Map<String, String>> = mapOf(
${languages.map(([language], index) => `    ${quote(language)} to ::mvTexts${index},`).join('\n')}
)
${tables.map((table) => `\n${table}\n`).join('')}`
}
