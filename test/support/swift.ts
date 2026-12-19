import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Platform } from '@getcortexlabs/mavis-compiler-ir'

/** What the views of each platform are checked against: iOS 17 and its equal on a Mac. */
const SDKS: Record<Platform, { sdk: string; target: string }> = {
  mobile: { sdk: 'iphonesimulator', target: 'arm64-apple-ios17.0-simulator' },
  desktop: { sdk: 'macosx', target: 'arm64-apple-macos14.0' },
}

export const hasSwift =
  spawnSync('xcrun', ['--sdk', SDKS.mobile.sdk, '--find', 'swiftc']).status === 0

export interface Checked {
  status: number | null
  stderr: string
}

/** Type-checks Swift files together, as the sources of one app. */
export function typecheck(paths: string[], platform: Platform = 'mobile'): Checked {
  const { sdk, target } = SDKS[platform]
  return spawnSync(
    'xcrun',
    ['--sdk', sdk, 'swiftc', '-typecheck', '-parse-as-library', '-target', target, ...paths],
    { encoding: 'utf8' },
  )
}

const developer = spawnSync('xcode-select', ['-p'], { encoding: 'utf8' }).stdout?.trim() ?? ''

/** What Xcode reads a package manifest against, which is where an app product is declared. */
const MANIFEST_API = join(
  developer,
  '../SharedFrameworks/SwiftPM.framework/Versions/A/SharedSupport/ManifestAPI',
)

export const hasManifestAPI = existsSync(join(MANIFEST_API, 'AppleProductTypes.swiftmodule'))

export function typecheckManifest(path: string): Checked {
  return spawnSync(
    'xcrun',
    ['swiftc', '-typecheck', '-I', MANIFEST_API, '-package-description-version', '5.9', path],
    { encoding: 'utf8' },
  )
}
