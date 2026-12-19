import type { Diagnostic } from '@getcortexlabs/mavis-compiler-ir'

export function formatDiagnostic(diagnostic: Diagnostic): string {
  return formatted(diagnostic, 'error')
}

/** What the build was done with all the same, but should be told. */
export function formatWarning(warning: Diagnostic): string {
  return formatted(warning, 'warning')
}

function formatted({ span, code, message }: Diagnostic, level: string): string {
  return `${span.file}:${span.start.line}:${span.start.column}: ${level}: ${message} [${code}]`
}
