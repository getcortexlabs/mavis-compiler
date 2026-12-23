import { relative, sep } from 'node:path'
import * as ir from '@getcortexlabs/mavis-compiler-ir'
import ts from 'typescript'
import { AuthoredFile } from './origin.js'
import { recover } from './refusal.js'
import { declaredSymbol } from './symbols.js'
import { connectRoutes, type RouteAction, type RouteOperation } from './routing.js'
import type { Stores } from './stores.js'
import {
  declareLocal,
  refuse,
  type Bindings,
  type Context,
  type Signature,
} from './lower/context.js'
import type { Models } from './lower/models.js'
import { lowerIntent } from './intent.js'
import { lowerBody } from './lower/statement.js'
import { lowerType } from './lower/type.js'
import { isAsyncFunction, type Natives } from './native.js'

/** What vue-router's `router.push`, `router.replace` and `router.back` are in the app. */
const ROUTED: Record<string, string> = {
  push: 'routerPush',
  replace: 'routerReplace',
  back: 'routerBack',
  backToRoot: 'routerBackToRoot',
}

/** A function of a `.ts` file, as it is read once for every component that calls it. */
interface Read {
  signature: Signature
  /** Undefined until its body is read, and for good when anything in it is refused. */
  declaration: ir.FunctionDeclaration | undefined
  isRefused: boolean
}

/**
 * The functions that components import from `.ts` files. Each is read once, the first time a
 * component calls it, and every component that calls it gets it as one of its own, with the
 * functions that it calls in turn: they read nothing of a component, so the copy is the same.
 */
/** A function of a `.ts` file, or an action of a Pinia options store, written as a method. */
/** A hook of the app: what each call of it gives names to, and the statements it runs. */
export interface Hook {
  name: string
  parameters: ts.NodeArray<ts.ParameterDeclaration>
  /** Nothing for one that only gives back what an expression comes to. */
  body: ts.Block | undefined
  node: ts.Node
}

type Shared =
  ((ts.FunctionDeclaration | ts.MethodDeclaration) & { name: ts.Identifier }) | ts.ArrowFunction

function sharedName(node: Shared): ts.Identifier {
  return ts.isArrowFunction(node)
    ? ((node.parent as ts.VariableDeclaration).name as ts.Identifier)
    : node.name
}

export class SharedFunctions {
  readonly diagnostics: ir.Diagnostic[] = []
  /** The stores, whose refs and computed values the functions read and assign. */
  stores: Stores | undefined
  /** What a function reads that is worked out before the app runs, as a frontend knows it. */
  settled: Bindings['expression']
  private readonly read = new Map<Shared, Read | null>()
  private readonly named = new Map<string, Shared>()
  /** The functions of React contexts, which their providers declare. */
  private readonly adopted = new Map<string, ir.FunctionDeclaration>()

  constructor(
    private readonly root: string,
    private readonly program: ts.Program,
    private readonly checker: ts.TypeChecker,
    private readonly models: Models,
    private readonly natives: Natives | undefined,
  ) {}

  /**
   * What a callee stands for when it names a function of a `.ts` file: its signature, null when
   * the function is refused, or undefined when it names something else.
   */
  of(node: ts.Node): Signature | null | undefined {
    if (ts.isPropertyAccessExpression(node) && this.stores?.isRouter(node.expression))
      return this.routed(node)
    const declaration = this.declarationOf(node)
    if (!declaration || isComposable(declaration)) return undefined
    if (!this.read.has(declaration)) this.lower(declaration)
    const found = this.read.get(declaration)
    return found && !found.isRefused ? found.signature : null
  }

  /**
   * The functions that a component calls, and those that they call, each a copy of its own. A
   * name that is also one of the component's own functions is said, as the calls could not tell
   * the two apart.
   */
  reachedFrom(component: ir.Component): { functions: ir.FunctionDeclaration[]; clashes: string[] } {
    const own = new Set(component.functions.map(({ name }) => name))
    const found = new Map<string, ir.FunctionDeclaration>()
    const clashes = new Set<string>()
    const reach = (name: string, isShared: boolean) => {
      if (own.has(name) && isShared) clashes.add(name)
      if (own.has(name) || found.has(name)) return
      const declaration = this.named.get(name)
      const read =
        (declaration && this.read.get(declaration)?.declaration) ?? this.adopted.get(name)
      if (!read) return
      found.set(name, read)
      ir.visitStatements(read.body, visitor)
    }
    const visitor: ir.Visitor = {
      expression(node) {
        if (node.kind === 'invoke' && !node.native) reach(node.function, node.shared === true)
      },
      statement(node) {
        if (node.kind === 'call' && !node.native) reach(node.function, node.shared === true)
      },
    }
    ir.visit(component, visitor)
    const functions = [...found.values()].map((declaration) => structuredClone(declaration))
    return { functions, clashes: [...clashes] }
  }

  /** `router.push(path)`, `router.replace(path)` and `router.back()` of vue-router. */
  private routed(node: ts.PropertyAccessExpression): Signature | undefined {
    const kind = node.name.text
    if (kind !== 'push' && kind !== 'replace' && kind !== 'back') return undefined
    return this.router(kind, this.context(node.getSourceFile()).span(node))
  }

  private readonly operations = new Map<string, RouteOperation>()

  router(
    kind: RouteAction,
    span: ir.Span,
    frame?: string,
    options: { clearHistory?: boolean; withParents?: boolean; resultKind?: ir.RouteResult } = {},
  ): Signature | undefined {
    if (!this.stores) return undefined
    const resultKind = options.resultKind
    const key = JSON.stringify([
      kind,
      frame,
      !!options.clearHistory,
      !!options.withParents,
      resultKind,
    ])
    const known = this.operations.get(key)
    if (known) return known.declaration
    const name =
      ROUTED[kind]! +
      (resultKind ? 'Result' + resultKind : '') +
      (frame === undefined && !options.clearHistory && !options.withParents
        ? ''
        : 'To' + this.operations.size)
    const to: ir.Parameter = { name: 'to', type: { kind: 'string' } }
    const declaration: ir.FunctionDeclaration = {
      name,
      parameters:
        kind === 'back' || kind === 'backToRoot'
          ? resultKind
            ? [{ name: 'answer', type: { kind: resultKind } }]
            : []
          : [to],
      result: resultKind && kind === 'push' ? ir.optional({ kind: resultKind }) : undefined,
      ...(resultKind && kind === 'push' && { async: true as const }),
      body: [],
      span,
    }
    this.operations.set(key, { kind, frame, declaration, ...options })
    this.adopted.set(name, declaration)
    return declaration
  }

  connectRoutes(components: Iterable<ir.Component>): void {
    if (this.stores)
      connectRoutes(this.stores, components, this.operations.values(), this.diagnostics)
  }

  /** A function that a React context gives, which every component that reads it gets a copy of. */
  adopt(declaration: ir.FunctionDeclaration): ir.Diagnostic | undefined {
    if (this.named.has(declaration.name) || this.adopted.has(declaration.name)) {
      return {
        code: 'duplicate-function',
        message: `${declaration.name} is already a function that components share: rename one`,
        span: declaration.span,
      }
    }
    this.adopted.set(declaration.name, declaration)
    return undefined
  }

  /**
   * A function of a `.ts` file named `use…`, a Vue composable or a React hook, which holds state of
   * its own for each component that calls it: each call is written out where it is made.
   */
  composable(node: ts.Node): ts.FunctionDeclaration | undefined {
    const declaration = this.declarationOf(node)
    return declaration && ts.isFunctionDeclaration(declaration) && isComposable(declaration)
      ? declaration
      : undefined
  }

  /**
   * A hook of the app, written as a function or as a constant that is one, with the name it has:
   * `function useCounter() {}` and `const useCounter = () => {}`.
   */
  hook(node: ts.Node): Hook | undefined {
    const declaration = this.declarationOf(node)
    if (!declaration || ts.isMethodDeclaration(declaration) || !isComposable(declaration))
      return undefined
    const { body } = declaration
    return {
      name: sharedName(declaration).text,
      parameters: declaration.parameters,
      body: body && ts.isBlock(body) ? body : undefined,
      node: declaration,
    }
  }

  /** A function declared in a `.ts` file of the app, which is not a component or a native. */
  private declarationOf(node: ts.Node): Shared | undefined {
    const member = ts.isPropertyAccessExpression(node) ? this.stores?.member(node) : undefined
    const declaration = member ?? declaredSymbol(node, this.checker)?.valueDeclaration
    const isAction = declaration !== undefined && this.stores?.isAction(declaration) === true
    if (!declaration) return undefined
    const arrow =
      ts.isVariableDeclaration(declaration) &&
      ts.isVariableDeclarationList(declaration.parent) &&
      declaration.parent.flags & ts.NodeFlags.Const &&
      ts.isSourceFile(declaration.parent.parent.parent) &&
      declaration.initializer &&
      ts.isArrowFunction(declaration.initializer) &&
      declaration.initializer
    if (!(ts.isFunctionDeclaration(declaration) || isAction || arrow)) return undefined
    if (!declaration.name || !ts.isIdentifier(declaration.name)) return undefined
    const source = declaration.getSourceFile()
    if (this.program.isSourceFileDefaultLibrary(source) || source.isDeclarationFile)
      return undefined
    if (source.fileName.includes('/node_modules/')) return undefined
    const isComponentFile = /\.tsx$/.test(source.fileName)
    if (!isComponentFile && !/\.m?ts$/.test(source.fileName)) return undefined
    if (isComponentFile && !isOwnFunction(declaration)) return undefined
    return arrow || (declaration as Shared)
  }

  private context(source: ts.SourceFile): Context {
    const path = relative(this.root, source.fileName).split(sep).join('/')
    const file = new AuthoredFile(path, source.text)
    return {
      program: this.program,
      checker: this.checker,
      models: this.models,
      natives: this.natives,
      shared: this,
      stores: this.stores,
      bindings: {
        read: () => undefined,
        function: () => undefined,
        emission: () => undefined,
        ...(this.settled && { expression: this.settled }),
      },
      locals: new Map(),
      variables: new Map(),
      diagnostics: [],
      span: (node) => file.span(node.getStart(source), node.getEnd()),
    }
  }

  private lower(node: Shared): void {
    this.read.set(node, null)
    const context = this.context(node.getSourceFile())
    const signature = recover(this.diagnostics, () => this.signature(node, context))
    if (!signature) return
    const read: Read = { signature, declaration: undefined, isRefused: false }
    this.read.set(node, read)
    const known = this.named.get(signature.name)
    if (known && known !== node) {
      read.isRefused = true
      this.diagnostics.push({
        code: 'duplicate-function',
        message: `${known.getSourceFile().fileName.split('/').pop()} already has a function named ${signature.name} that a component calls: rename one`,
        span: context.span(sharedName(node)),
      })
      return
    }
    this.named.set(signature.name, node)
    node.parameters.forEach((parameter, position) => {
      const type = signature.parameters[position]?.type
      if (type && ts.isIdentifier(parameter.name)) declareLocal(context, parameter.name, type)
    })
    const intent =
      ts.isFunctionDeclaration(node) && signature.parameters.every((p) => p.type.kind === 'string')
        ? lowerIntent(node, context)
        : undefined
    const body =
      intent ??
      lowerBody(node.body!, {
        ...context,
        result: signature.result,
        async: signature.async,
        throws: signature.throws,
      })
    if (context.diagnostics.length > 0) {
      read.isRefused = true
      this.diagnostics.push(...context.diagnostics)
      return
    }
    read.declaration = { ...signature, body, span: context.span(node) }
  }

  private signature(node: Shared, context: Context): Signature {
    const name = sharedName(node)
    const unsupported = (at: ts.Node, message: string) =>
      refuse(context, at, 'unsupported-function', message)
    if (!node.body || node.asteriskToken || node.typeParameters) {
      throw unsupported(name, 'Generators and generic functions are not supported yet')
    }
    const parameters = node.parameters.map((parameter, position): ir.Parameter => {
      const written = parameter.name
      const isLast = position === node.parameters.length - 1
      const isPlain =
        (!parameter.initializer || (isLast && ts.isStringLiteral(parameter.initializer))) &&
        !parameter.questionToken &&
        (!parameter.dotDotDotToken || isLast)
      if (!ts.isIdentifier(written) || !isPlain) {
        throw unsupported(parameter, 'A parameter is a name with a type, always given, for now')
      }
      return {
        name: written.text,
        type: lowerType(this.checker.getTypeAtLocation(written), written, context),
      }
    })
    if (isAsyncFunction(node)) {
      return {
        name: name.text,
        parameters,
        result: awaitedResult(node, name, context),
        async: true,
      }
    }
    const declared = this.checker.getSignatureFromDeclaration(node)
    const returned = declared && this.checker.getReturnTypeOfSignature(declared)
    const result =
      !returned || returned.flags & ts.TypeFlags.Void
        ? undefined
        : lowerType(returned, name, context)
    return {
      name: name.text,
      parameters,
      result,
      ...(!result && escapes(node.body) && { throws: true as const }),
    }
  }
}

/** Inspect the body before lowering recursive calls. A nested function owns
 * its throws, and a local catch handles only the associated try block. */
function escapes(node: ts.Node): boolean {
  if (ts.isFunctionLike(node)) return false
  if (ts.isThrowStatement(node)) return true
  if (ts.isTryStatement(node) && node.catchClause)
    return escapes(node.catchClause) || (!!node.finallyBlock && escapes(node.finallyBlock))
  return !!ts.forEachChild(node, (child) => escapes(child) || undefined)
}

/**
 * A function at the top of a file of components that is not one of them: components are named
 * with a capital, and what a component declares inside it is its own.
 */
function isOwnFunction(declaration: ts.Declaration): boolean {
  const name = ts.getNameOfDeclaration(declaration)?.getText() ?? ''
  const holder = ts.isVariableDeclaration(declaration)
    ? declaration.parent.parent.parent
    : declaration.parent
  return ts.isSourceFile(holder) && /^[a-z_$]/.test(name)
}

function isComposable(declaration: Shared): boolean {
  return /^use[A-Z0-9]/.test(sharedName(declaration).text)
}

/** What an async function gives back once it finishes, when it gives anything. */
export function awaitedResult(
  node: ts.FunctionLikeDeclaration,
  at: ts.Node,
  context: Context,
): ir.Type | undefined {
  const signature = context.checker.getSignatureFromDeclaration(node)
  const returned = signature && context.checker.getReturnTypeOfSignature(signature)
  const given = returned && context.checker.getAwaitedType(returned)
  if (!given || given.flags & (ts.TypeFlags.Void | ts.TypeFlags.Undefined)) return undefined
  return lowerType(given, at, context)
}

/** Whether a name that a component imports is a function of a `.ts` file. */
export function importsFunction(name: ts.Identifier, context: Pick<Context, 'shared'>): boolean {
  return context.shared?.of(name) !== undefined
}

/** The function that a name stands for: one of the component, or one of a `.ts` file. */
export function namedFunction(
  node: ts.Node,
  context: Pick<Context, 'bindings' | 'shared' | 'span'>,
): (Signature & { shared?: true }) | undefined {
  const own = context.bindings.function(node)
  if (own) return own
  const found = context.shared?.of(node)
  if (found === null) {
    throw refuse(
      context,
      node,
      'refused-function',
      `${node.getText()} cannot be called: its declaration is refused`,
    )
  }
  if (found?.throws)
    throw refuse(
      context,
      node,
      'unsupported-function',
      'Call this throwing action inside a try with a catch',
    )
  return found ? { ...found, shared: true } : undefined
}

/** The function of a `.ts` file that a call calls, if it calls one. */
export function sharedCalled(
  node: ts.CallExpression,
  context: Pick<Context, 'shared' | 'span'>,
): Signature | undefined {
  const found = context.shared?.of(node.expression)
  if (found === undefined) return undefined
  if (found !== null) return found
  throw refuse(
    context,
    node.expression,
    'refused-function',
    `${node.expression.getText()} cannot be called: its declaration is refused`,
  )
}
