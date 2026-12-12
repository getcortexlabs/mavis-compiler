# Superfícies de glass

`Glass` é um layout com uma superfície com forma. Ele usa os mesmos `rows`, `columns` e posicionamento de filhos do `Grid`. Defina `variant` como `regular` ou `clear`, `radius` como um comprimento ou `capsule`, e `tint` como uma cor compatível. `GlassGroup spacing="16"` descreve o quanto as superfícies de glass vizinhas podem se juntar nos sistemas que oferecem suporte.

```vue
<Glass radius="26" vertical-alignment="bottom" class="composer">
  <Column>
    <Input v-model="title" placeholder="What was it for?" />
    <Button @click="save">Save</Button>
  </Column>
</Glass>
```

O SwiftUI usa Liquid Glass no iOS/macOS 26 ou posterior e um material nos sistemas compatíveis mais antigos. O Compose usa um fundo translúcido recortado, com a forma e o tint pedidos. O glass interativo e a mesclagem em grupo são efeitos visuais específicos da Apple. Inputs e botões dentro da superfície continuam interativos nos dois backends.
