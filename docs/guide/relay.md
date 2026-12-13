# Relay on Android

Relay opens an English inbox containing 2,000 local conversations, including six archived chats. Open **Saturday Hike** to see its 10,000 messages, 126 day separators and 324 photo messages. The last message is Bea’s “See you Saturday! 🌿”. The app builds the inbox summaries at launch and constructs the full message history when a conversation opens. Each native list renders the rows in its viewport.

Search reaches the whole inbox. Unread, favorites, groups and the archive filter the same records. New chat opens the contact picker. Sending updates the preview and moves the conversation to the top. Messages and drafts last for the current process. The gauge opens **First**, **Latest** and a six-second native Android frame measurement.

The authored Vue example uses counted loops, indexed reads and remainder to reproduce the generator in the original comparison. The data regression checks the entire inbox and three complete histories against digests from the original, including dates across February 29. All 12 photos and the four Android splash XML resources match the reference files byte for byte. [Vue source](https://github.com/rafaelaugustos/mavis-compiler/tree/main/examples/relay) · [Original Relay generator](https://github.com/getcortexlabs/nitroui-vue/blob/33d20d8/examples/chat/src/data.ts) · [Counted loops and positions](/guide/variables-and-arrays#counted-loops-and-indexed-reads)

## Run the example

From a built Mavis Compiler checkout with the Android SDK and a connected device, generate the Compose project. The wrapper adds Relay’s original Android system splash and its native frame gauge to the CLI output.

```sh
node examples/relay/android.mjs /tmp/relay-project
cd /tmp/relay-project/Relay
./gradlew installDebug
adb -s "$ANDROID_SERIAL" shell am start -n dev.mavis.relay/.MainActivity
```

For measurements, build the release variant and sign it with a local test key. From the same Gradle directory, with the SDK build tools on your path, run the following commands.

```sh
./gradlew assembleRelease
apksigner sign --ks "$HOME/.android/debug.keystore" --ks-pass pass:android \
  --out /tmp/relay-release.apk build/outputs/apk/release/*unsigned.apk
adb -s "$ANDROID_SERIAL" install --no-incremental -r /tmp/relay-release.apk
```

With the app installed, the device check exercises search, filters, the contact picker, both history jumps, the frame gauge, sending and per-chat drafts. Run it from the checkout. It finishes on a fresh Saturday Hike thread.

```sh
python3 examples/relay/check_android.py "$ANDROID_SERIAL"
```

The Vue source also generates a SwiftUI app with the standard CLI.

```sh
node packages/compiler/dist/cli.js build examples/relay/Relay.vue \
  --target swiftui --app Relay --out /tmp/relay-apple
```

## Reproduce the comparison

Install the other three release apps and the shared black recording Activity from the Relay benchmark. Use a dedicated portrait device with USB debugging enabled and select its serial. The driver uses ADB, FFmpeg, Python, NumPy and OpenCV. From the Mavis Compiler checkout, select the same ART compilation mode for each package and run the driver. [Reference apps](https://github.com/getcortexlabs/nitroui-vue/tree/main/benchmarks/relay) · [Recording backdrop](https://github.com/getcortexlabs/nitroui-vue/tree/main/benchmarks/relay/recording-backdrop)

```sh
for pkg in dev.mavis.relay com.getcortexlabs.papo com.getcortexlabs.relaynitro com.getcortexlabs.relaynative
do
  adb -s "$ANDROID_SERIAL" shell cmd package compile -f -m speed "$pkg"
done
python3 examples/relay/benchmark.py "$ANDROID_SERIAL" /tmp/relay-measurements
```

- **Cold launch** starts from the shared black Activity. After one uncounted launch per app, each trial force-stops the package, verifies that its process exited and records the Android screen while launching it. System animations run normally. Processes start cold with warmed filesystem caches. Twelve rounds rotate the four apps through each position.
- **Visible inbox** runs from the kernel process start timestamp to the first compositor frame containing a recognizable “Saturday Hike” title. The kernel clock on this phone has 10 ms ticks. The visual check requires matching glyphs and at least 20 levels of contrast in two consecutive frames, then reports the time of the first. A second measurement uses 80% of the final title contrast. Android’s own initial-display time comes from the activity manager.
- **Scrolling** starts at the newest message. Four trials per app each reset Android frame statistics and apply ten identical 230 ms drags toward earlier messages. The driver verifies that older text came into view. The frame p95 is the median of the four per-trial 95th percentiles. Janky-frame counts use all rendered frames. The recorder and optional in-app gauge stay off for this measurement.
- **Video** uses the recorded cold launch closest to each app’s median. Its timers stop on the first visible title. The separate scrolling footage uses the original video’s eight 95 ms swipes toward earlier messages, then three toward newer ones.

The installed React Native and NitroUI React APK hashes match the three-way video. The installed NitroUI Vue APK matches the later optimized benchmark build, which creates conversation summaries on demand. The Mavis Compiler example recreates the eager workload of the original three-way app. Use the measurements from the same session for comparisons. [Original APK hashes](https://github.com/getcortexlabs/nitroui-vue/blob/main/benchmarks/relay/android-splash-results.json) · [Optimized Vue build](https://github.com/getcortexlabs/nitroui-vue/blob/main/benchmarks/relay/android-cold-inbox-visual.json)

## POCO M3 Pro 5G results

Measured on December 13, 2026, on a POCO M3 Pro 5G (model `M2103K19PG`). The system reports Android 16 (`ro.build.version.release`). The build fingerprint recorded with it, `Redmi/camellia/camellia:13/TP1A.220624.014/V14.0.6.0.TKSMIXM`, is that of the stock Android 13 firmware. The display ran at 90 Hz, and the four packages were compiled with `speed`. The Mavis Compiler build takes the system splash away at the app's first frame, without the fade Android adds, as every generated Android app does.

Each launch cell gives the median of the 12 launches, ± their sample standard deviation, and the fastest and slowest launch. Times are in milliseconds.

| App            | First visible title | Title at 80% contrast | Android initial display |
| -------------- | ------------------- | --------------------- | ----------------------- |
| React Native   | 453 ± 10 (439–474)  | 553 ± 7 (538–560)     | 238 ± 6 (226–249)       |
| NitroUI React  | 367 ± 13 (340–387)  | 605 ± 13 (585–632)    | 205 ± 9 (195–228)       |
| NitroUI Vue    | 436 ± 12 (416–458)  | 436 ± 12 (416–458)    | 390 ± 12 (372–415)      |
| Mavis Compiler | 311 ± 18 (288–350)  | 311 ± 18 (288–350)    | 244 ± 11 (235–268)      |

Mavis Compiler shows the whole inbox at a median of 311 ms, 56 ms before NitroUI React and 125 ms before NitroUI Vue. It was faster than NitroUI React in 11 of the 12 rounds. Its first visible title already has its full contrast, as NitroUI Vue's does, because the splash leaves in one frame. NitroUI React and React Native fade in, so the ordering changes when the threshold changes. Earlier the same day, the 0.7.0 build, which kept the system fade, showed the first title at 410 ± 11 ms and reached 80% contrast at 568 ± 10 ms. Between the two sessions the other three apps moved by 8 ms or less.

The splash code does not run while a list scrolls, so the scrolling trials come from the 0.7.0 session.

| App            | Scroll frame p95, four trials | Median p95 | Janky / rendered |
| -------------- | ----------------------------- | ---------: | ---------------: |
| React Native   | 11, 11, 11, 11                |         11 |        6 / 1,817 |
| NitroUI React  | 7, 10, 10, 10                 |         10 |        0 / 1,669 |
| NitroUI Vue    | 7, 7, 7, 7                    |          7 |        0 / 1,652 |
| Mavis Compiler | 8, 8, 8, 11                   |          8 |        0 / 1,694 |

Installed, the Mavis Compiler APK takes 1.3 MB, NitroUI Vue 26.3 MB, NitroUI React 28.4 MB and React Native 24.3 MB. Each list’s scroll physics affect how many frames it renders.

On December 9, before 0.7.0 and with the system fade, Mavis Compiler showed the first title at 430 ± 11 ms, tied with NitroUI Vue at 429 ± 19 ms.

[Launches](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/relay/benchmarks/poco-2026-12-13-launch.json) · [0.7.0 launches and scrolling](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/relay/benchmarks/poco-2026-12-13-0.7.0.json) · [December 9](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/relay/benchmarks/poco-android16.json)
