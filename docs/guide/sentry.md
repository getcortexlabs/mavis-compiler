---
title: 'Crash reports with Sentry'
description: 'A sentry DSN in mavis.json sends crashes and reportError to a Sentry project, from iOS, macOS, Android and the desktop.'
---

# Crash reports with Sentry

When `mavis.json` names a Sentry project, the app sends it its crashes, with the stack and what the app did before, the next time it opens. `reportError` sends an error of the app's own.

```json [mavis.json]
{
  "identifier": "com.example.shop",
  "sentry": { "dsn": "https://key@o1.ingest.sentry.io/2", "environment": "production" }
}
```

The DSN is in the settings of the Sentry project, under Client Keys. `environment` is optional, and tells apart the builds that send, as `staging` and `production`.

```vue
<script setup lang="ts">
import { reportError } from '@getcortexlabs/mavis-compiler/native'

async function pay() {
  try {
    await fetchJson<Receipt>('/pay', { method: 'POST', body: order })
  } catch (error) {
    reportError(`Paying failed: ${String(error)}`)
  }
}
</script>
```

`reportError` is a built-in of every frontend, in React and Dart too. A build that calls it without a `sentry` in `mavis.json` stops and says so.

| Target          | What sends                                                                               |
| --------------- | ---------------------------------------------------------------------------------------- |
| iOS and macOS   | sentry-cocoa, a Swift package that the app depends on, started as the app starts         |
| Android         | sentry-android, which starts from the DSN in the manifest, before the app's first screen |
| Compose desktop | sentry-java, started in `main`                                                           |

The builds of `--watch` send too: give them an `environment` of their own in a `mavis.json` of development, or leave out `sentry` there. An Android debug build may send to a Sentry on the computer, at `http://key@10.0.2.2:9000/1`, as it reaches [other servers on the computer](/guide/photos#a-server-on-your-computer).
