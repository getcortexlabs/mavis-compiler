# Imagens

Use `Image` para uma figura. Passe um `src` em string, um `alt` descritivo para imagens que têm significado e um tamanho para manter o layout estável enquanto a imagem carrega. Uma figura que só enfeita é marcada como `decorative`, ou recebe um `alt=""` vazio, como na web, para que o VoiceOver e o TalkBack a pulem; sem nenhum dos dois, o build avisa. Veja [Acessibilidade](/pt/guide/accessibility#images-and-icons). O `fit="contain"` padrão mostra a imagem inteira. `fit="cover"` preenche o quadro e corta o que sobra.

::: code-group

```vue [Vue]
<Image src="./assets/cover.png" alt="Book cover" width="96" height="120" />
<Image :src="coverUri" alt="Cover preview" fit="cover" width="96" height="120" />
```

```tsx [React]
<Image src="./assets/cover.png" alt="Book cover" width={96} height={120} />
<Image src={coverUri} alt="Cover preview" fit="cover" width={96} height={120} />
```

```dart [Dart]
Image(src: './assets/cover.png', alt: 'Book cover', style: Style(width: 96, height: 120)),
Image(src: coverUri, alt: 'Cover preview', fit: 'cover', style: Style(width: 96, height: 120)),
```

:::

### Assets empacotados {#packaged-assets}

Um caminho de arquivo literal é relativo ao componente que o declara. Informe um PNG ou JPEG. O compilador aponta, nessa linha, um asset ausente ou sem suporte. Com `--app`, ele copia os bytes para o pacote Swift, os assets do Android ou os recursos da JVM. O nome de recurso gerado se baseia no conteúdo, então duas figuras diferentes chamadas `cover.png` podem coexistir.

### Fontes por URI {#uri-sources}

Use uma URI literal ou vincule uma string que contenha uma. URLs HTTPS, URLs `file:` legíveis e URLs `data:image/...` em Base64 funcionam nos quatro destinos. O Android também aceita URIs `content:` que o app possa ler. O carregamento pela rede segue a política de transporte do host, incluindo restrições a HTTP simples. O app Android gerado declara acesso à internet para fontes de rede e URIs dinâmicas.

Uma mudança de URI inicia um novo carregamento. Uma imagem indisponível ou que não pode ser decodificada deixa o quadro vazio e mantém seu rótulo de acessibilidade. Para símbolos de interface embutidos, use `Icon`. [Nomes de símbolos](/pt/guide/screens) · [Exemplo de biblioteca](/pt/guide/library)

### Decodificação e cache {#decoding-and-caching}

As imagens são decodificadas fora da thread principal, no tamanho em que são exibidas e não no tamanho completo do arquivo. As imagens decodificadas ficam em um cache de memória compartilhado por todo o app, então uma linha que volta a aparecer ao rolar mostra sua figura na hora. Os destinos Apple usam `NSCache`, que o sistema esvazia quando falta memória. O Compose usa um cache de menos usado recentemente (LRU), limitado a um oitavo do heap. Um quadro maior para a mesma fonte a decodifica de novo no tamanho maior.

## Escolhendo uma imagem empacotada para cada item {#choosing-a-bundled-image-per-item}

Vincule `src` ao valor da linha e declare todos os caminhos relativos possíveis em um array literal `assets`. Os caminhos são relativos ao arquivo do componente. O compilador lê cada PNG ou JPEG na hora do build e empacota uma única vez os bytes idênticos. O app gerado compara a string de origem completa com esse conjunto. Um valor sem correspondência mostra o placeholder de imagem vazia com o rótulo de acessibilidade informado. Ele nunca vira uma requisição de rede.

::: code-group

```vue [Vue]
<Image :src="person.avatar" :assets="['./mara.png', './jules.png']" width="40" height="40" />
```

```tsx [React]
<Image src={person.avatar} assets={['./mara.png', './jules.png']} width={40} height={40} />
```

```dart [Dart]
Image(src: person.avatar, assets: ['./mara.png', './jules.png'], style: Style(width: 40, height: 40))
```

:::
