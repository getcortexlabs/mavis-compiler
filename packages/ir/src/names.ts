import type { Module } from './module.js'
import { visit } from './visit.js'

/**
 * A module whose components that a target cannot name as they are have a name of their own there,
 * where each is declared and wherever it is shown, and the options whose app opens on one.
 */
export function withFreeNames<Options extends { app?: { root: string } | undefined }>(
  module: Module,
  options: Options,
  reserved: ReadonlySet<string>,
): [Module, Options] {
  const taken = new Set([
    ...reserved,
    ...module.components.flatMap((component) => [
      component.name,
      ...component.models.map(({ name }) => name),
    ]),
    ...module.models.map(({ name }) => name),
    ...(module.natives ?? []).map(({ name }) => name),
    ...(module.stores ?? []).map(({ name }) => name),
  ])
  const names = new Map<string, string>()
  for (const { name } of module.components) {
    if (!reserved.has(name)) continue
    let fresh = `${name}View`
    for (let count = 2; taken.has(fresh); count++) fresh = `${name}View${count}`
    taken.add(fresh)
    names.set(name, fresh)
  }
  if (names.size === 0) return [module, options]
  const renamed = structuredClone(module)
  for (const component of renamed.components) {
    component.name = names.get(component.name) ?? component.name
    visit(component, {
      view(node) {
        if (node.kind === 'instance') node.component = names.get(node.component) ?? node.component
      },
    })
  }
  const { app } = options
  return [
    renamed,
    app ? { ...options, app: { ...app, root: names.get(app.root) ?? app.root } } : options,
  ]
}
