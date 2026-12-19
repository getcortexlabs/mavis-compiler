import type { Diagnostic } from '@getcortexlabs/mavis-compiler-ir'

export class Refusal extends Error {
  constructor(readonly diagnostic: Diagnostic) {
    super(diagnostic.message)
  }
}

export function recover<T>(diagnostics: Diagnostic[], attempt: () => T): T | undefined {
  try {
    return attempt()
  } catch (error) {
    if (!(error instanceof Refusal)) throw error
    diagnostics.push(error.diagnostic)
    return undefined
  }
}
