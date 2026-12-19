import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compile } from '@getcortexlabs/mavis-compiler'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'
import { expect, it } from 'vitest'
import { hasSwift, typecheck } from '../../../test/support/swift.js'

const root = fileURLToPath(new URL('../../../', import.meta.url))
it.skipIf(!hasSwift).each<Platform>(['mobile', 'desktop'])(
  'type-checks Expenses and the React hook tests for Apple %s',
  { timeout: 120_000 },
  (platform) => {
    const { files, diagnostics } = compile({
      root,
      platform,
      files: ['examples/expenses/react/Expenses.tsx', 'packages/react/test/native/StateProbe.tsx'],
    })
    expect(diagnostics).toEqual([])
    const dir = mkdtempSync(join(tmpdir(), 'mavis-react-swift-'))
    try {
      const paths = files.map((file) => {
        const path = join(dir, file.path)
        mkdirSync(dirname(path), { recursive: true })
        writeFileSync(path, file.contents)
        return path
      })
      const checked = typecheck(paths, platform)
      expect(checked.status, checked.stderr).toBe(0)
    } finally {
      rmSync(dir, { recursive: true })
    }
  },
)
