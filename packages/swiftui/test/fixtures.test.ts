import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { Module, Platform } from '@getcortexlabs/mavis-compiler-ir'
import { describe, expect, it } from 'vitest'
import { fixtures } from '../../../test/support/fixtures.js'
import { hasSwift, typecheck } from '../../../test/support/swift.js'
import { swiftui } from '../src/index.js'

describe.each(fixtures)('$name', (fixture) => {
  const emit = (platform?: Platform) => {
    const module: Module = JSON.parse(readFileSync(fixture.ir, 'utf8'))
    return swiftui.emit(module, { platform })
  }

  /** Whether what is written for a platform is Swift that its system takes. */
  const checked = (platform: Platform) => {
    const directory = mkdtempSync(join(tmpdir(), 'mavis-'))
    const paths = emit(platform).files.map((file) => {
      const path = join(directory, file.path)
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(path, file.contents)
      return path
    })
    const swiftc = typecheck(paths, platform)
    rmSync(directory, { recursive: true })
    return swiftc
  }

  it('emits the expected Swift', async () => {
    const { files, diagnostics } = emit()
    expect(diagnostics).toEqual([])
    for (const file of files) {
      await expect(file.contents).toMatchFileSnapshot(
        join(fixture.expected(swiftui.name), file.path),
      )
    }
  })

  it.skipIf(!hasSwift).each<Platform>(['mobile', 'desktop'])(
    'emits Swift that type-checks for %s',
    { timeout: 120_000 },
    (platform) => {
      const swiftc = checked(platform)
      expect(swiftc.stderr).toBe('')
      expect(swiftc.status).toBe(0)
    },
  )
})
