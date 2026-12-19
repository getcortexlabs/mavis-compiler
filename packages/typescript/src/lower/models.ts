import * as ir from '@getcortexlabs/mavis-compiler-ir'
import type ts from 'typescript'

interface Declared {
  model: ir.Model
  type: ts.Type
}

/** An interface or an object type with type parameters, a model for each set of types given. */
export interface GenericModel {
  name: string
  declaration: ts.Node
  /** How the file that declares it is read. */
  typing: { checker: ts.TypeChecker; models: Models; span: (node: ts.Node) => ir.Span }
}

/** A model made of a generic one for the types it was given, as `PageOfTask` of `Page<Task>`. */
export interface InstanceModel {
  model: ir.Model
  diagnostics: ir.Diagnostic[]
}

/**
 * The models declared in one place: by a component, or by the files that components import
 * their types from, which are the ones they share. TypeScript's types are structural and a
 * framework may hand one back rewritten, so a type is a model's when its properties were all
 * declared where the model was and it takes the same values.
 */
export class Models {
  private readonly declared = new Map<ts.Node, Declared>()
  private readonly found = new Map<ts.Type, ir.Model | undefined>()
  private readonly generics = new Map<ts.Node, GenericModel>()
  private readonly instances = new Map<string, InstanceModel>()

  constructor(
    private readonly checker: ts.TypeChecker,
    /** The models that every component knows, when these are one component's own. */
    private readonly shared?: Models,
  ) {}

  get all(): ir.Model[] {
    return [...this.declared.values()].map(({ model }) => model)
  }

  declare(declaration: ts.Node, type: ts.Type, model: ir.Model): void {
    this.declared.set(declaration, { model, type })
    this.found.clear()
  }

  owns(name: string): boolean {
    return this.all.some((model) => model.name === name)
  }

  named(name: string): ir.Model | undefined {
    return (
      this.all.find((model) => model.name === name) ??
      this.instances.get(name)?.model ??
      this.shared?.named(name)
    )
  }

  /** The models that every component knows, which hold the generic ones and what they make. */
  get root(): Models {
    return this.shared ?? this
  }

  declareGeneric(owner: ts.Node, generic: GenericModel): void {
    this.generics.set(owner, generic)
  }

  generic(owner: ts.Node): GenericModel | undefined {
    return this.generics.get(owner)
  }

  instance(name: string): ir.Model | undefined {
    return this.instances.get(name)?.model
  }

  addInstance(instance: InstanceModel): void {
    this.instances.set(instance.model.name, instance)
  }

  /** The models made of generic ones, for the types each was given. */
  get instantiated(): InstanceModel[] {
    return [...this.instances.values()]
  }

  /** A shared model is out of reach where one of these has its name, which is all a type says. */
  of(type: ts.Type): ir.Model | undefined {
    if (!this.found.has(type)) this.found.set(type, this.find(type))
    const own = this.found.get(type)
    if (own) return own
    const shared = this.shared?.of(type)
    return shared && !this.owns(shared.name) ? shared : undefined
  }

  /** The model in a type that only whoever declared these knows, when there is one. */
  kept(type: ir.Type): string | undefined {
    const name = ir.modelOf(type)
    return name !== undefined && this.owns(name) ? name : undefined
  }

  /**
   * An interface that extends others has fields written in each of them, so the model is the one
   * among their owners that takes the same values.
   */
  private find(type: ts.Type): ir.Model | undefined {
    const properties = this.checker.getPropertiesOfType(type)
    const owners = new Set(properties.map((property) => property.declarations?.[0]?.parent))
    const { checker } = this
    for (const owner of owners) {
      const declared = owner && this.declared.get(owner)
      if (!declared) continue
      const same =
        type === declared.type ||
        (checker.isTypeAssignableTo(type, declared.type) &&
          checker.isTypeAssignableTo(declared.type, type))
      if (same) return declared.model
    }
    return undefined
  }
}
