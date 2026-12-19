---
title: 'Photos and uploads'
description: 'Choose a photo from the library, take one with the camera, show it, and upload it as multipart.'
---

# Photos and uploads

`pickPhoto` and `takePhoto`, from `@getcortexlabs/mavis-compiler/native`, give the `file:` URL of a photo in the app's cache, or `null` when the person chooses or takes none. An `Image` shows it, and `fetchJson` uploads it.

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { pickPhoto, takePhoto } from '@getcortexlabs/mavis-compiler/native'
import { fetchJson } from '@getcortexlabs/mavis-compiler/http'

interface Caption {
  caption: string
}

interface Uploaded {
  url: string
}

const photo = ref('')

async function choose() {
  const chosen = await pickPhoto()
  if (chosen !== null) photo.value = chosen
}

async function take() {
  const taken = await takePhoto('Takes the photo of your profile')
  if (taken !== null) photo.value = taken
}

async function upload() {
  const fields: Caption = { caption: 'My profile' }
  const sent = await fetchJson<Uploaded>('https://api.example.com/photos', {
    method: 'POST',
    body: fields,
    files: { photo: photo.value },
  })
  photo.value = sent.url
}
</script>

<template>
  <Column>
    <Image v-if="photo !== ''" :src="photo" />
    <Button text="Choose a photo" @click="choose" />
    <Button text="Take a photo" @click="take" />
    <Button text="Upload" @click="upload" />
  </Column>
</template>
```

In Dart they come from the package, and give a `String?`:

```dart [Dart]
Future<void> choose() async {
  final chosen = await pickPhoto();
  if (chosen != null) photo = chosen;
}
```

## Choosing and taking

| Target  | `pickPhoto`                                        | `takePhoto`                                  |
| ------- | -------------------------------------------------- | -------------------------------------------- |
| iOS     | The system photo picker, which needs no permission | The camera, which asks with the reason given |
| Android | The system photo picker, which needs no permission | The camera app, after the camera permission  |
| Mac     | An open panel for image files                      | `null`                                       |
| Desktop | A file dialog for image files                      | `null`                                       |

The reason `takePhoto` is given is the one iOS shows when it asks for the camera, written as a literal, as [`requestPermission`](/guide/native-code#asking-for-a-permission) is. On iOS a photo is kept as a JPEG; on Android, a photo from the library keeps its own format. A simulator or an emulator without a camera gives `null`.

## Uploading

`files` sends a request as `multipart/form-data`: each file under the name of its field, with the type its extension says, and each field of `body` as a field of its own, a text as it is and any other value as JSON. A field that is `null` is left out. `files` is a record of `file:` URLs, as `pickPhoto` gives, and is taken by `POST` and `PATCH`, with `body` or without it.

A file that cannot be read fails the request, with what went wrong as its message.

## A server on your computer

A debug build of an Android app may reach a server on the computer over plain HTTP, at `http://10.0.2.2` from the emulator and at `http://localhost` through `adb reverse`; a release build reaches HTTPS only. On iOS, the simulator reaches `http://localhost` as it is.
