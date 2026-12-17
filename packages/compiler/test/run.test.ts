import { describe, expect, it } from 'vitest'
import {
  androidDevices,
  androidModels,
  appleDevices,
  failure,
  pickAndroid,
  pickSimulator,
  runner,
  simulators,
  type Machine,
  type Ran,
} from '../src/run.js'

const listed = JSON.stringify({
  devices: {
    'com.apple.CoreSimulator.SimRuntime.iOS-18-6': [
      { name: 'iPhone 15', udid: 'OLD', state: 'Shutdown', isAvailable: true },
    ],
    'com.apple.CoreSimulator.SimRuntime.iOS-26-1': [
      { name: 'iPad Air', udid: 'PAD', state: 'Shutdown', isAvailable: true },
      { name: 'iPhone 17', udid: 'NEW', state: 'Shutdown', isAvailable: true },
    ],
    'com.apple.CoreSimulator.SimRuntime.watchOS-26-0': [
      { name: 'Apple Watch', udid: 'WATCH', state: 'Booted', isAvailable: true },
    ],
  },
})

function machine(answers: Record<string, Ran | Ran[]>, overrides: Partial<Machine> = {}) {
  const ran: string[] = []
  const started: string[] = []
  const fake: Machine = {
    async exec(command, args, options) {
      const line = [command.split('/').at(-1), ...args].join(' ')
      ran.push(options?.env?.ANDROID_SERIAL ? `${line} @${options.env.ANDROID_SERIAL}` : line)
      const key = Object.keys(answers).find((start) => line.startsWith(start))
      const answer = key === undefined ? undefined : answers[key]
      if (Array.isArray(answer)) return answer.length > 1 ? answer.shift()! : answer[0]!
      return answer ?? { code: 0, output: '' }
    },
    start: (command, args) => started.push([command.split('/').at(-1), ...args].join(' ')),
    follow: () => () => {},
    read: () => undefined,
    sleep: async () => {},
    exists: (path) => !path.endsWith('.xcodeproj'),
    write: () => {},
    list: () => [],
    env: {},
    platform: 'darwin',
    home: '/home',
    ...overrides,
  }
  return { fake, ran, started }
}

const app = { name: 'Shop', identifier: 'com.example.shop' }

describe('choosing a simulator', () => {
  it('takes the iPhone of the newest iOS when none is open', () => {
    expect(pickSimulator(simulators(listed))).toMatchObject({ udid: 'NEW' })
  })

  it('takes the one that is open, and the one asked for by name or identifier', () => {
    const found = simulators(listed).map((device) =>
      device.udid === 'PAD' ? { ...device, state: 'Booted' } : device,
    )
    expect(pickSimulator(found)).toMatchObject({ udid: 'PAD' })
    expect(pickSimulator(found, 'iphone 15')).toMatchObject({ udid: 'OLD' })
    expect(pickSimulator(found, 'NEW')).toMatchObject({ name: 'iPhone 17' })
  })

  it('takes the only one whose name holds the words asked, and says which could be meant', () => {
    const found = simulators(listed)
    expect(pickSimulator(found, '17')).toMatchObject({ udid: 'NEW' })
    expect(pickSimulator(found, 'ipad')).toMatchObject({ udid: 'PAD' })
    expect(pickSimulator(found, 'iphone')).toBe(
      'iphone could be iPhone 17 or iPhone 15: give more of its name',
    )
  })

  it('allows Xcode to open an idle tunnel only for a booted paired USB device', () => {
    const devices = ['wired', 'localNetwork', 'wired'].map((transportType, i) => ({
      hardwareProperties: { udid: String(i), platform: 'iOS', reality: 'physical' },
      deviceProperties: { bootState: i === 2 ? 'shutdown' : 'booted' },
      connectionProperties: { transportType, pairingState: 'paired', tunnelState: 'disconnected' },
    }))
    expect(appleDevices(JSON.stringify({ result: { devices } })).map((d) => d.connected)).toEqual([
      true,
      false,
      false,
    ])
  })

  it('takes an iPhone paired with the Mac by its name, with any apostrophe', () => {
    const paired = appleDevices(
      'warning: ignored\n' +
        JSON.stringify({
          result: {
            devices: [
              {
                hardwareProperties: { udid: 'PHONE', platform: 'iOS', reality: 'physical' },
                deviceProperties: { name: 'Ana\u2019s iPhone' },
                connectionProperties: { pairingState: 'paired', tunnelState: 'connected' },
              },
              {
                hardwareProperties: { udid: 'SIM', platform: 'iOS', reality: 'simulated' },
                deviceProperties: { name: 'iPhone 17' },
                connectionProperties: { pairingState: 'paired', tunnelState: 'connected' },
              },
            ],
          },
        }),
    )
    expect(paired).toEqual([{ name: 'Ana\u2019s iPhone', udid: 'PHONE', connected: true }])
    expect(pickSimulator(simulators(listed), "ana's iphone", paired)).toMatchObject({
      udid: 'PHONE',
    })
    expect(pickSimulator(simulators(listed), 'ana', paired)).toMatchObject({ udid: 'PHONE' })
    expect(pickSimulator(simulators(listed), 'Pixel', paired)).toBe(
      'There is no iOS simulator or device called Pixel: try iPad Air, iPhone 17, iPhone 15, Ana\u2019s iPhone',
    )
  })

  it('says which simulators there are when the one asked for is not one', () => {
    expect(pickSimulator(simulators(listed), 'Pixel')).toBe(
      'There is no iOS simulator called Pixel: try iPad Air, iPhone 17, iPhone 15',
    )
  })
})

describe('choosing an Android device', () => {
  const devices = 'List of devices attached\nemulator-5554\tdevice\nR58M\tunauthorized\n\n'

  it('reads the devices that are ready', () => {
    expect(androidDevices(devices)).toEqual(['emulator-5554'])
  })

  it('reads the model of each device', () => {
    expect(
      androidModels(
        'List of devices attached\nR58M  device usb:1-1 product:a model:Galaxy_S24 device:b\n',
      ),
    ).toEqual(new Map([['R58M', 'Galaxy S24']]))
  })

  it('takes a device by the emulator it is or its model, and an emulator by part of its name', () => {
    const known = new Map([
      ['emulator-5554', ['Pixel_8', 'sdk gphone64 arm64']],
      ['R58M', ['Galaxy S24']],
    ])
    const serials = ['emulator-5554', 'R58M']
    const avds = ['Pixel_8', 'Tablet_API_35']
    expect(pickAndroid(serials, avds, 'pixel 8', known)).toEqual({ serial: 'emulator-5554' })
    expect(pickAndroid(serials, avds, 'galaxy', known)).toEqual({ serial: 'R58M' })
    expect(pickAndroid(serials, avds, 'tablet', known)).toEqual({ emulator: 'Tablet_API_35' })
    expect(pickAndroid(serials, avds, 'a', known)).toBe(
      'a could be Pixel_8, Galaxy S24 or Tablet_API_35: give more of its name',
    )
  })

  it('takes a device, else starts an emulator, and takes what is asked for', () => {
    expect(pickAndroid(['emulator-5554'], ['Pixel'])).toEqual({ serial: 'emulator-5554' })
    expect(pickAndroid([], ['Pixel', 'Tablet'])).toEqual({ emulator: 'Pixel' })
    expect(pickAndroid(['emulator-5554'], ['Pixel'], 'Pixel')).toEqual({ emulator: 'Pixel' })
    expect(pickAndroid([], [])).toMatch(/^No Android device is connected/)
  })
})

describe('opening the app on an iPhone', () => {
  const phone = JSON.stringify({
    result: {
      devices: [
        {
          hardwareProperties: { udid: 'PHONE', platform: 'iOS', reality: 'physical' },
          deviceProperties: { name: 'Work iPhone' },
          connectionProperties: { pairingState: 'paired', tunnelState: 'connected' },
        },
      ],
    },
  })

  it('builds the app signed by its team, installs it and opens it', async () => {
    const { fake, ran } = machine({
      'xcrun simctl list': { code: 0, output: listed },
      'xcrun devicectl list': { code: 0, output: phone },
    })
    const said: string[] = []
    const shop = runner(
      {
        out: '/work/ios',
        app: { ...app, team: 'ABCDE12345' },
        target: 'swiftui',
        device: 'work',
        say: (line) => said.push(line),
      },
      fake,
    )
    expect(await shop.run()).toBe(true)
    expect(ran.slice(2)).toEqual([
      'xcodebuild -scheme Shop -destination id=PHONE -derivedDataPath /work/ios/.build/xcode -allowProvisioningUpdates DEVELOPMENT_TEAM=ABCDE12345 -quiet build',
      'xcrun devicectl device install app --device PHONE /work/ios/.build/xcode/Build/Products/Debug-iphoneos/Shop.app',
      'xcrun devicectl device process launch --device PHONE --terminate-existing com.example.shop',
    ])
    expect(said.at(-1)).toMatch(/^Opened Shop on Work iPhone in /)
    expect(await shop.play([])).toBe(false)
    expect(said.at(-1)).toBe('Flows play on an iOS simulator: give --device the name of one')
  })

  it('asks for the team that signs it', async () => {
    const { fake } = machine({
      'xcrun simctl list': { code: 0, output: listed },
      'xcrun devicectl list': { code: 0, output: phone },
    })
    const said: string[] = []
    const opened = await runner(
      { out: '/work/ios', app, target: 'swiftui', device: 'work', say: (l) => said.push(l) },
      fake,
    ).run()
    expect(opened).toBe(false)
    expect(said.at(-1)).toBe(
      'Work iPhone runs an app signed by a team: give "ios": { "team": "…" } in mavis.json',
    )
  })
})

describe('opening the app on a simulator', () => {
  it('starts the simulator, builds, installs and opens the app', async () => {
    const { fake, ran } = machine({ 'xcrun simctl list': { code: 0, output: listed } })
    const said: string[] = []
    const opened = await runner(
      { out: '/work/ios', app, target: 'swiftui', say: (line) => said.push(line) },
      fake,
    ).run()
    expect(opened).toBe(true)
    expect(ran).toEqual([
      'xcrun simctl list devices available --json',
      'xcrun simctl bootstatus NEW -b',
      'open -a Simulator --args -CurrentDeviceUDID NEW',
      'xcodebuild -scheme Shop -destination platform=iOS Simulator,id=NEW -derivedDataPath /work/ios/.build/xcode -quiet build',
      'xcrun simctl install NEW /work/ios/.build/xcode/Build/Products/Debug-iphonesimulator/Shop.app',
      'xcrun simctl launch --terminate-running-process NEW com.example.shop',
    ])
    expect(said.at(-1)).toMatch(/^Opened Shop on iPhone 17 in /)
  })

  it('says what Xcode says is wrong, and opens nothing', async () => {
    const { fake, ran } = machine({
      'xcrun simctl list': { code: 0, output: listed },
      xcodebuild: {
        code: 65,
        output:
          'note: building\n/work/ios/Shop.swiftpm/Sources/Views/App.swift:4:5: error: cannot find x\n** BUILD FAILED **\n',
      },
    })
    const said: string[] = []
    const opened = await runner(
      { out: '/work/ios', app, target: 'swiftui', say: (line) => said.push(line) },
      fake,
    ).run()
    expect(opened).toBe(false)
    expect(said.at(-1)).toBe(
      'Xcode could not build Shop:\n/work/ios/Shop.swiftpm/Sources/Views/App.swift:4:5: error: cannot find x',
    )
    expect(ran.some((line) => line.includes('simctl install'))).toBe(false)
  })

  it('runs only on a Mac', async () => {
    const { fake } = machine({}, { platform: 'linux' })
    const said: string[] = []
    expect(
      await runner(
        { out: 'ios', app, target: 'swiftui', say: (line) => said.push(line) },
        fake,
      ).run(),
    ).toBe(false)
    expect(said).toEqual(['An iOS simulator runs on a Mac'])
  })
})

describe('opening the app on Android', () => {
  it('builds and installs with Gradle on the device, and opens its activity again', async () => {
    const { fake, ran, started } = machine({
      'adb devices': { code: 0, output: 'List of devices attached\nR58M\tdevice\n' },
      'emulator -list-avds': { code: 0, output: 'Pixel\n' },
    })
    const opened = await runner(
      { out: '/work/android', app, target: 'compose', say: () => {} },
      fake,
    ).run()
    expect(opened).toBe(true)
    expect(started).toEqual([])
    expect(ran).toEqual([
      'adb devices -l',
      'emulator -list-avds',
      'gradlew installDebug -q @R58M',
      'adb -s R58M shell date +%s',
      'adb -s R58M shell am start -S -W -n com.example.shop/com.example.shop.MainActivity',
    ])
  })

  it('starts the first emulator when no device is connected, and waits for Android', async () => {
    const none = { code: 0, output: 'List of devices attached\n' }
    const booting = { code: 0, output: 'List of devices attached\nemulator-5554\tdevice\n' }
    const { fake, ran, started } = machine({
      'adb devices': [none, none, none, booting],
      'emulator -list-avds': { code: 0, output: 'INFO | a notice\nPixel\nTablet\n' },
      'adb -s emulator-5554 shell getprop': [
        { code: 0, output: '\n' },
        { code: 0, output: '1\n' },
      ],
    })
    const said: string[] = []
    const opened = await runner(
      { out: '/work/android', app, target: 'compose', say: (line) => said.push(line) },
      fake,
    ).run()
    expect(opened).toBe(true)
    expect(started).toEqual(['emulator -avd Pixel'])
    expect(said[0]).toBe('Starting Pixel…')
    expect(ran).toContain('gradlew installDebug -q @emulator-5554')
  })

  it('says why Gradle failed', async () => {
    const { fake } = machine({
      'adb devices': { code: 0, output: 'List of devices attached\nR58M\tdevice\n' },
      gradlew: {
        code: 1,
        output:
          "e: file:///work/ui/App.kt:3:1 Unresolved reference 'x'.\n\nFAILURE: Build failed with an exception.\n",
      },
    })
    const said: string[] = []
    await runner(
      { out: 'android', app, target: 'compose', say: (line) => said.push(line) },
      fake,
    ).run()
    expect(said.at(-1)).toBe(
      "Gradle could not build Shop:\ne: file:///work/ui/App.kt:3:1 Unresolved reference 'x'.\nFAILURE: Build failed with an exception.",
    )
  })
})

describe('what a failed build shows', () => {
  it('keeps the end when no line says error', () => {
    expect(failure('one\ntwo\n\nthree\n')).toBe('one\ntwo\nthree')
  })
})
