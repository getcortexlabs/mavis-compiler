import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { FRAMEWORKS, type Choices, type Platform } from './choices.js'

export interface ProjectFile {
  path: string
  contents: string
}

const TEMPLATES = fileURLToPath(new URL('../templates/', import.meta.url))

/** Where the app of each platform is written, and what its script is called. */
const BUILDS: Record<Platform, { out: string; script: string; flags: string }> = {
  mobile: { out: 'ios', script: 'ios', flags: '' },
  desktop: { out: 'macos', script: 'mac', flags: ' --platform desktop' },
  android: { out: 'android', script: 'android', flags: ' --target compose' },
  'compose-desktop': {
    out: 'desktop',
    script: 'desktop',
    flags: ' --target compose --platform desktop',
  },
}

const words = (name: string) =>
  name.split('-').map((word) => word[0]!.toUpperCase() + word.slice(1))

/** The app as Swift calls it: `my-app` is `MyApp`. */
export function appName(name: string): string {
  return words(name).join('')
}

/** The app as its bar shows it: `my-app` is `My App`. */
export function title(name: string): string {
  return words(name).join(' ')
}

/** How the scripts of a project are run with its package manager. */
export function run(manager: Choices['manager'], script: string): string {
  return manager === 'npm' ? `npm run ${script}` : `${manager} ${script}`
}

function build({ name, framework }: Choices, platform: Platform): string {
  const { out, flags } = BUILDS[platform]
  return `mavis-compiler build ${FRAMEWORKS[framework].entry} --out ${out} --app ${appName(name)}${flags}`
}

/** Whether the compiler opens the app of a platform itself, on a simulator or a device. */
const isRun = (platform: Platform): boolean => platform === 'mobile' || platform === 'android'

/** What starts the app of a platform: the compiler on a simulator or a device, else the app itself. */
function start(choices: Choices, platform: Platform): string {
  const app = appName(choices.name)
  if (isRun(platform)) return `${build(choices, platform)} --run`
  if (platform === 'compose-desktop')
    return `${build(choices, platform)} && cd desktop/${app} && ./gradlew run`
  return `${build(choices, platform)} && swift run --package-path macos/${app}`
}

function manifest(choices: Choices, version: string): string {
  const { name, platforms, framework } = choices
  const watch = (platform: Platform) =>
    `${build(choices, platform)} --watch${isRun(platform) ? ' --run' : ''}`
  const scripts = {
    build: platforms.map((platform) => build(choices, platform)).join(' && '),
    dev: watch(platforms[0]!),
    ...(platforms.length > 1 &&
      Object.fromEntries(
        platforms.map((platform) => [`dev:${BUILDS[platform].script}`, watch(platform)]),
      )),
    ...Object.fromEntries(
      platforms.map((platform) => [BUILDS[platform].script, start(choices, platform)]),
    ),
    ...(platforms.some(isRun) && { devices: 'mavis-compiler devices' }),
  }
  const devDependencies = {
    '@getcortexlabs/mavis-compiler': `^${version}`,
    ...FRAMEWORKS[framework].packages,
    ...(framework !== 'vue' && { [`@getcortexlabs/mavis-compiler-${framework}`]: `^${version}` }),
  }
  return `${JSON.stringify({ name, private: true, type: 'module', scripts, devDependencies }, null, 2)}\n`
}

const RUNS: Record<Platform, string> = {
  mobile: 'writes the app into `ios/`, builds it and opens it on an iPhone simulator',
  desktop: 'writes the app into `macos/` and runs it on this Mac',
  android: 'builds and opens the app on a connected Android device or emulator',
  'compose-desktop': 'builds and runs the desktop app using Gradle',
}

function readme(choices: Choices): string {
  const { name, platforms, framework, manager } = choices
  const scripts = platforms.map((platform) => run(manager, BUILDS[platform].script))
  const width = Math.max(...scripts.map((script) => script.length))
  const runs = platforms.map(
    (platform, index) => `${scripts[index]!.padEnd(width)}   # ${RUNS[platform]}`,
  )
  const [first] = platforms
  const watches =
    platforms.length > 1
      ? platforms.map((platform) => `\`${run(manager, `dev:${BUILDS[platform].script}`)}\``)
      : []
  const written = platforms.map((platform) => `\`${BUILDS[platform].out}/\``).join(' and ')
  const composeRequirements =
    platforms.includes('android') || platforms.includes('compose-desktop')
      ? '\nCompose builds require JDK 17 and a first Gradle dependency download.' +
        (platforms.includes('android')
          ? ' Android also requires SDK 36 and a device or emulator for the android script.'
          : '') +
        '\n'
      : ''
  return `# ${title(name)}

An app written in ${FRAMEWORKS[framework].label} with Mavis Compiler components, which [Mavis Compiler](https://mavis-compiler.getcortexlabs.com) compiles to native UI.
${composeRequirements}${framework === 'dart' ? '\nInstall the Dart SDK 3.10 or later in the 3.x series and put dart on PATH.\n' : ''}
\`\`\`sh
${manager} install
${framework === 'dart' ? 'dart pub get\n' : ''}${runs.join('\n')}
\`\`\`

It starts at \`${FRAMEWORKS[framework].entry}\`. While you work, keep \`${run(manager, 'dev')}\` running: it writes \`${BUILDS[first!].out}/\` again each time a source file is saved, and only the files that changed${isRun(first!) ? ', then builds the app and opens it again on the simulator or device' : ''}${watches.length ? `. ${watches.slice(0, -1).join(', ')} and ${watches.at(-1)} do the same for each destination` : ''}.${platforms.some(isRun) ? `\n\nChoose where the app opens with \`--device\`, by its name or a part of it, as \`${manager === 'npm' ? 'npm run dev -- ' : `${manager} dev `}--device "17 pro"\`: a simulator, ${platforms.includes('mobile') ? 'an iPhone connected to the Mac, which runs the app signed by the team of `mavis.json`, ' : ''}an Android device or an emulator. \`${run(manager, 'devices')}\` lists them.` : ''}${platforms.includes('mobile') ? `\n\nTo work in Xcode, open \`ios/${appName(name)}.swiftpm\`.` : ''}

${written} ${platforms.length > 1 ? 'are' : 'is'} written again by every build, so what is changed there by hand is lost: change the source.

When Mavis Compiler does not translate something, the build stops and says where:

\`\`\`
${FRAMEWORKS[framework].entry}:12:5: error: ${framework === 'dart' ? 'Unsupported Dart expression' : 'Math.min is not supported yet'} [unsupported-expression]
\`\`\`

What compiles today is in the [guide](https://mavis-compiler.getcortexlabs.com/guide/status).
`
}

function files(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const path = join(directory, entry.name)
      return entry.isDirectory() ? files(path) : [path]
    })
    .sort()
}

/** A file of npm's own name is left out of a package, so the template keeps it under another. */
const RENAMED = new Map([['gitignore', '.gitignore']])

/** Every file of a new project. What is the same for all of them is copied from the template. */
export function project(choices: Choices, version: string): ProjectFile[] {
  const template = join(TEMPLATES, choices.framework)
  const ignored = choices.platforms.map((platform) => `${BUILDS[platform].out}/`).join('\n')
  const copied = files(template).map((path) => {
    const name = relative(template, path)
    return {
      path: RENAMED.get(name) ?? name,
      contents: readFileSync(path, 'utf8')
        .replaceAll('__TITLE__', title(choices.name))
        .replaceAll('__BUILDS__', ignored),
    }
  })
  return [
    { path: 'package.json', contents: manifest(choices, version) },
    { path: 'README.md', contents: readme(choices) },
    ...(choices.framework === 'dart' && choices.manager === 'yarn'
      ? [{ path: '.yarnrc.yml', contents: 'nodeLinker: node-modules\n' }]
      : []),
    ...copied,
  ]
}

/** What to type after the project is made, one command to a line. */
export function nextSteps(choices: Choices, isInstalled: boolean, pubReady = false): string[] {
  const { name, platforms, manager } = choices
  return [
    `cd ${name}`,
    ...(isInstalled ? [] : [`${manager} install`]),
    ...(choices.framework === 'dart' && !pubReady ? ['dart pub get'] : []),
    ...platforms.map((platform) => run(manager, BUILDS[platform].script)),
  ]
}
