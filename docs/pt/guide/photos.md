---
title: 'Fotos e uploads'
description: 'Escolha uma foto da biblioteca, tire uma com a câmera, mostre-a e envie-a como multipart.'
---

# Fotos e uploads

`pickPhoto` e `takePhoto`, de `@rafaelaugusto/mavis-compiler/native`, devolvem a URL `file:` de uma foto no cache do app, ou `null` quando a pessoa não escolhe nem tira nenhuma. Um `Image` a mostra, e `fetchJson` a envia.

```vue
<script setup lang="ts">
import { ref } from 'vue'
import { pickPhoto, takePhoto } from '@rafaelaugusto/mavis-compiler/native'
import { fetchJson } from '@rafaelaugusto/mavis-compiler/http'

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

Em Dart, elas vêm do pacote e devolvem um `String?`:

```dart [Dart]
Future<void> choose() async {
  final chosen = await pickPhoto();
  if (chosen != null) photo = chosen;
}
```

## Escolhendo e tirando {#choosing-and-taking}

| Destino | `pickPhoto`                                            | `takePhoto`                                    |
| ------- | ------------------------------------------------------ | ---------------------------------------------- |
| iOS     | O seletor de fotos do sistema, que não exige permissão | A câmera, que pergunta com o motivo informado  |
| Android | O seletor de fotos do sistema, que não exige permissão | O app da câmera, depois da permissão de câmera |
| Mac     | Um painel de abertura para arquivos de imagem          | `null`                                         |
| Desktop | Um diálogo de arquivos para arquivos de imagem         | `null`                                         |

O motivo que `takePhoto` recebe é o que o iOS mostra quando pede a câmera, escrito como um literal, como acontece com [`requestPermission`](/pt/guide/native-code#asking-for-a-permission). No iOS, a foto é guardada como JPEG; no Android, uma foto da biblioteca mantém o próprio formato. Um simulador ou emulador sem câmera devolve `null`.

## Enviando {#uploading}

`files` envia uma requisição como `multipart/form-data`: cada arquivo sob o nome do seu campo, com o tipo que a extensão indica, e cada campo de `body` como um campo próprio, um texto como está e qualquer outro valor como JSON. Um campo `null` é omitido. `files` é um record de URLs `file:`, como as que `pickPhoto` devolve, e é aceito por `POST` e `PATCH`, com `body` ou sem ele.

Um arquivo que não puder ser lido faz a requisição falhar, com o que deu errado como mensagem.

## Um servidor no seu computador {#a-server-on-your-computer}

Um build de debug de um app Android pode acessar um servidor no computador por HTTP simples, em `http://10.0.2.2` a partir do emulador e em `http://localhost` por meio de `adb reverse`; um build de release acessa apenas HTTPS. No iOS, o simulador acessa `http://localhost` normalmente.
