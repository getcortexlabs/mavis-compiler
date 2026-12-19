import type * as ir from '@getcortexlabs/mavis-compiler-ir'

type Kind = Exclude<ir.Type['kind'], 'array' | 'object' | 'optional' | 'map'>

export const span: ir.Span = {
  file: 'test',
  start: { line: 1, column: 1 },
  end: { line: 1, column: 1 },
}

export const integer = (value: number): ir.Literal => literal(value, 'integer')
export const double = (value: number): ir.Literal => literal(value, 'double')

export function literal(value: number | string | boolean, kind: Kind): ir.Literal {
  return { kind: 'literal', value, type: { kind } }
}

export function state(name: string, type: Kind | ir.Type = 'double'): ir.StateReference {
  return { kind: 'state', name, type: typed(type) }
}

export function computed(name: string, type: Kind | ir.Type = 'double'): ir.ComputedReference {
  return { kind: 'computed', name, type: typed(type) }
}

export function prop(name: string, type: Kind | ir.Type = 'double'): ir.PropReference {
  return { kind: 'prop', name, type: typed(type) }
}

export function arithmetic(
  left: ir.Expression,
  operator: ir.ArithmeticOperator,
  right: ir.Expression,
  kind: Kind = 'double',
): ir.Arithmetic {
  return { kind: 'arithmetic', operator, left, right, type: { kind } }
}

export function compare(
  left: ir.Expression,
  operator: ir.ComparisonOperator,
  right: ir.Expression,
): ir.Comparison {
  return { kind: 'comparison', operator, left, right, type: { kind: 'boolean' } }
}

export function logical(
  left: ir.Expression,
  operator: ir.LogicalOperator,
  right: ir.Expression,
): ir.Logical {
  return { kind: 'logical', operator, left, right, type: { kind: 'boolean' } }
}

export function not(operand: ir.Expression): ir.Not {
  return { kind: 'not', operand, type: { kind: 'boolean' } }
}

export function negate(operand: ir.Expression, kind: Kind = 'double'): ir.Negation {
  return { kind: 'negation', operand, type: { kind } }
}

export function choose(
  condition: ir.Expression,
  then: ir.Expression,
  otherwise: ir.Expression,
): ir.Conditional {
  return { kind: 'conditional', condition, then, else: otherwise, type: then.type }
}

export function local(name: string, type: Kind | ir.Type = 'double'): ir.LocalReference {
  return { kind: 'local', name, type: typed(type) }
}

export function list(elements: ir.Expression[], element: Kind = 'double'): ir.ArrayLiteral {
  return { kind: 'array', elements, type: arrayOf(element) }
}

export function arrayOf(element: Kind | ir.Type): ir.ArrayType {
  return { kind: 'array', element: typed(element) }
}

export function lengthOf(of: ir.Expression): ir.Length {
  return { kind: 'length', of, type: { kind: 'integer' } }
}

export function toDouble(value: ir.Expression, type: ir.Type = { kind: 'double' }): ir.Conversion {
  return { kind: 'convert', value, type }
}

export function append(target: ir.Place, value: ir.Expression): ir.Append {
  return { kind: 'append', target, value, span }
}

export function remove(target: ir.Place, start: ir.Expression, count: ir.Expression): ir.Remove {
  return { kind: 'remove', target, start, count, span }
}

/** A variable, which is one that changes when `mutable` says so. */
export function variable(name: string, value: ir.Expression, mutable = false): ir.Let {
  return { kind: 'let', name, type: value.type, value, mutable, span }
}

export function concat(
  parts: ir.Expression[],
  element: Kind | ir.Type = 'double',
): ir.Concatenation {
  return { kind: 'concat', parts, type: arrayOf(element) }
}

type Traversing = Pick<ir.Traversal, 'of' | 'item' | 'body'> & Partial<Pick<ir.Traversal, 'index'>>

export function traverse(
  method: ir.TraversalMethod,
  { index, ...parts }: Traversing,
): ir.Traversal {
  const type: ir.Type =
    method === 'map'
      ? arrayOf(parts.body.type)
      : method === 'filter'
        ? parts.of.type
        : { kind: method === 'findIndex' ? 'integer' : 'boolean' }
  return { kind: 'traverse', method, index, ...parts, type }
}

type Folding = Pick<ir.Fold, 'of' | 'initial' | 'total' | 'item' | 'body'>

export function fold(parts: Folding): ir.Fold {
  return { kind: 'fold', ...parts, type: parts.initial.type }
}

export function search(
  method: ir.Search['method'],
  of: ir.Expression,
  value: ir.Expression,
): ir.Search {
  const type: ir.Type = { kind: method === 'includes' ? 'boolean' : 'integer' }
  return { kind: 'search', method, of, value, type }
}

export function when(
  condition: ir.Expression,
  then: ir.View[],
  otherwise: ir.View[] = [],
): ir.When {
  return { kind: 'when', condition, then, else: otherwise, span }
}

export function button(label: string, ...action: ir.Statement[]): ir.Button {
  return {
    kind: 'button',
    label: { kind: 'literal', value: label, type: { kind: 'string' } },
    action,
    style: {},
    span,
  }
}

type Watching = Pick<ir.Watched, 'source'> &
  Partial<ir.Watched> &
  Partial<Pick<ir.Watcher, 'immediate' | 'body'>>

/** A watcher of one source. */
export function watch({ immediate = false, body = [], ...watched }: Watching): ir.Watcher {
  return watchAll([{ value: undefined, previous: undefined, ...watched }], { immediate, body })
}

export function watchAll(
  sources: ir.Watched[],
  parts: Partial<Pick<ir.Watcher, 'immediate' | 'body'>> = {},
): ir.Watcher {
  return { sources, immediate: false, body: [], span, ...parts }
}

export function watched(source: ir.Expression, value?: string, previous?: string): ir.Watched {
  return { source, value, previous }
}

export function effect(...body: ir.Statement[]): ir.Effect {
  return { body, span }
}

export function call(name: string, ...values: ir.Expression[]): ir.Call {
  return { kind: 'call', function: name, arguments: values, span }
}

export function raise(event: string, ...values: ir.Expression[]): ir.Emit {
  return { kind: 'emit', event, arguments: values, span }
}

export function giveBack(value?: ir.Expression): ir.Return {
  return { kind: 'return', value, span }
}

export function invoke(
  name: string,
  values: ir.Expression[],
  type: Kind | ir.Type = 'double',
): ir.Invocation {
  return { kind: 'invoke', function: name, arguments: values, type: typed(type) }
}

export function declareFunction(
  name: string,
  parts: Partial<Pick<ir.FunctionDeclaration, 'parameters' | 'result' | 'body'>> = {},
): ir.FunctionDeclaration {
  return { name, parameters: [], result: undefined, body: [], span, ...parts }
}

export function parameter(name: string, type: Kind | ir.Type = 'double'): ir.Parameter {
  return { name, type: typed(type) }
}

export function accept(name: string, type: Kind | ir.Type = 'double'): ir.Prop {
  return { name, type: typed(type), span }
}

export function event(name: string, ...parameters: ir.Parameter[]): ir.Event {
  return { name, parameters, span }
}

export function model(name: string, fields: Record<string, Kind | ir.Type>): ir.Model {
  return {
    name,
    fields: Object.entries(fields).map(([field, type]) => ({ name: field, type: typed(type) })),
    span,
  }
}

export function objectOf(name: string): ir.ObjectType {
  return { kind: 'object', name }
}

export function object(name: string, fields: Record<string, ir.Expression>): ir.ObjectLiteral {
  return {
    kind: 'object',
    fields: Object.entries(fields).map(([field, value]) => ({ name: field, value })),
    type: objectOf(name),
  }
}

export function member(
  of: ir.Expression,
  name: string,
  type: Kind | ir.Type = 'double',
): ir.Member {
  return { kind: 'member', of, name, type: typed(type) }
}

export function sequence(count: ir.Expression, element: Kind = 'double'): ir.Sequence {
  return { kind: 'sequence', count, type: arrayOf(element) }
}

export function input(place: ir.Place, hint = ''): ir.TextInput {
  return {
    kind: 'input',
    text: place,
    hint: literal(hint, 'string'),
    style: { width: 'fill' },
    span,
  }
}

export function toggle(on: ir.Place): ir.Toggle {
  return { kind: 'toggle', on, style: {}, span }
}

function typed(type: Kind | ir.Type): ir.Type {
  return typeof type === 'string' ? { kind: type } : type
}

export function assign(
  target: ir.Place,
  operator: ir.AssignmentOperator,
  value: ir.Expression,
): ir.Assignment {
  return { kind: 'assign', target, operator, value, span }
}

export function declare(name: string, initial: ir.Expression): ir.State {
  return { name, type: initial.type, initial, span }
}

export function derive(name: string, value: ir.Expression): ir.Computed {
  return { name, type: value.type, value, span }
}

export function text(content: ir.Expression): ir.Text {
  return { kind: 'text', content, alignment: 'start', wraps: true, style: {}, span }
}

export function stack(...children: ir.View[]): ir.Stack {
  return { kind: 'stack', axis: 'vertical', spacing: 0, children, style: {}, span }
}

export function show(
  component: string,
  props: Record<string, ir.Expression> = {},
  ...handlers: ir.Handler[]
): ir.Instance {
  return {
    kind: 'instance',
    component,
    props: Object.entries(props).map(([name, value]) => ({ name, value })),
    handlers,
    span,
  }
}

export function handle(event: string, parameters: string[], ...body: ir.Statement[]): ir.Handler {
  return { event, parameters, body }
}

export function each(parts: Partial<ir.Each> & Pick<ir.Each, 'items' | 'item'>): ir.Each {
  return { kind: 'each', index: undefined, key: undefined, children: [], span, ...parts }
}

export function component(parts: Partial<ir.Component>): ir.Component {
  return {
    name: 'Example',
    props: [],
    events: [],
    models: [],
    state: [],
    computed: [],
    functions: [],
    watchers: [],
    effects: [],
    view: stack(),
    span,
    ...parts,
  }
}

export function withoutSpans<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (key, inner) => (key === 'span' ? undefined : inner)))
}

export function rewrite(method: ir.Rewriting['method'], of: ir.Expression): ir.Rewriting {
  return { kind: 'rewrite', method, of, type: { kind: 'string' } }
}

export function match(
  method: ir.Match['method'],
  of: ir.Expression,
  value: ir.Expression,
): ir.Match {
  return { kind: 'match', method, of, value, type: { kind: 'boolean' } }
}

export function parse(text: ir.Expression): ir.Parse {
  return { kind: 'parse', text, type: { kind: 'double' } }
}

export function fixed(value: ir.Expression, digits: number): ir.Fixed {
  return { kind: 'fixed', value, digits, type: { kind: 'string' } }
}

export function isNaN(operand: ir.Expression): ir.IsNaN {
  return { kind: 'isNaN', operand, type: { kind: 'boolean' } }
}

export function round(method: ir.RoundingMethod, operand: ir.Expression): ir.Rounding {
  return { kind: 'round', method, operand, type: { kind: 'double' } }
}

export function abs(operand: ir.Expression, kind: Kind = 'double'): ir.Magnitude {
  return { kind: 'abs', operand, type: { kind } }
}

type Finding = Pick<ir.Find, 'of' | 'item' | 'body'> &
  Required<Pick<ir.Find, 'fallback'>> &
  Partial<Pick<ir.Find, 'index'>>

export function find(method: ir.Find['method'], { index, ...parts }: Finding): ir.Find {
  const type = parts.of.type.kind === 'array' ? parts.of.type.element : parts.fallback.type
  return { kind: 'find', method, index, ...parts, type }
}

export function slice(of: ir.Expression, start: ir.Expression, end?: ir.Expression): ir.Slice {
  return { kind: 'slice', of, start, end, type: of.type }
}

export function split(of: ir.Expression, separator: string): ir.Split {
  return { kind: 'split', of, separator, type: arrayOf('string') }
}

export function extremum(
  method: ir.Extremum['method'],
  operands: ir.Expression[],
  kind: Kind = 'double',
): ir.Extremum {
  return { kind: 'extremum', method, operands, type: { kind } }
}

export function comparator(first: string, second: string, body: ir.Expression): ir.Comparator {
  return { first, second, body }
}

export function sorted(of: ir.Expression, compare?: ir.Comparator): ir.Sorted {
  return { kind: 'sorted', of, compare, type: of.type as ir.ArrayType }
}

export function sort(target: ir.Place, compare?: ir.Comparator): ir.Sort {
  return { kind: 'sort', target, compare, span }
}

export function iterate(
  of: ir.Expression,
  item: string,
  body: ir.Statement[],
  index?: string,
): ir.Iteration {
  return { kind: 'iterate', of, item, index, body, span }
}

export function styled<T extends ir.Boxed>(view: T, style: ir.Style): T {
  return { ...view, style }
}

export function row(...children: ir.View[]): ir.Stack {
  return { ...stack(...children), axis: 'horizontal' }
}

export function layers(...children: ir.View[]): ir.Layers {
  return { kind: 'layers', children, style: {}, span }
}

export function scroll(content: ir.View, axis: ir.Axis = 'vertical'): ir.Scroll {
  return { kind: 'scroll', axis, content, style: { width: 'fill', height: 'fill' }, span }
}

export function symbol(name: ir.SymbolName, tint?: ir.Color): ir.Image {
  return { kind: 'image', source: { kind: 'symbol', name }, tint, style: {}, span }
}

export function barItem(parts: Partial<ir.BarItem>): ir.BarItem {
  return {
    kind: 'item',
    label: undefined,
    icon: undefined,
    placement: 'leading',
    action: [],
    span,
    ...parts,
  }
}

export function screen(
  content: ir.View,
  title: string | ir.Expression = '',
  ...items: ir.BarEntry[]
): ir.Screen {
  const said = typeof title === 'string' ? literal(title, 'string') : title
  const bar = { title: said, isLarge: false, items }
  return { kind: 'screen', bar, background: undefined, content, span }
}

export function navigation(root: ir.Screen): ir.Navigation {
  return { kind: 'navigation', root, span }
}
