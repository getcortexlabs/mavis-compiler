# Compilando um app React Native

> Apps React Native exigem a [versão candidata 0.10.0-rc.2](/pt/guide/status#rc). O suporte é inicial: veja [o que falta](#what-is-not-supported-yet) antes de migrar um app. A versão estável é a 0.9.0.

O Mavis Compiler compila um app escrito com [React Native](https://reactnative.dev) em SwiftUI para iOS e macOS e em Compose para Android e desktop, sem reescrevê-lo. O app gerado usa a UI da plataforma diretamente e não tem runtime de JavaScript.

Um arquivo `.tsx` cujo `package.json` mais próximo lista `react-native` em `dependencies` é lido como parte de um app React Native, a menos que o projeto também dependa de `@getcortexlabs/mavis-compiler-react`. Comece pelo arquivo que registra o app:

```js [index.js]
import { AppRegistry } from 'react-native'
import { App } from './src/App'

AppRegistry.registerComponent('Expenses', () => App)
```

```sh
npx @getcortexlabs/mavis-compiler@0.10.0-rc.2 build index.js --target swiftui --app Expenses --out ios-native
npx @getcortexlabs/mavis-compiler@0.10.0-rc.2 build index.js --target compose --app Expenses --out android-native
```

O `registerRootComponent(App)` do Expo também funciona, assim como passar o `App.tsx` ao compilador. Instale antes as dependências do app, porque o compilador confere o código com os tipos do React Native. Use uma pasta de saída diferente das pastas `ios` e `android` do projeto.

## Um componente {#a-component}

<<< ../../../examples/expenses/react-native/src/ExpenseRow.tsx [ExpenseRow.tsx]

Um componente é exportado pelo nome ou como default, sozinho ou dentro de `memo`. Um componente em `Card/index.tsx` se chama `Card`. Estado, memos, efeitos e hooks próprios seguem o [guia de React](/pt/guide/react), e `useCallback` é lido como a função que recebe.

## Arquivos {#files}

Um arquivo pode declarar vários componentes, as funções e os hooks que eles chamam, os tipos que compartilham e constantes calculadas antes de o app rodar:

```tsx [Orders.tsx]
type Order = { id: string; title: string; total: number }

const formatTotal = (value: number) => `$${value.toFixed(2)}`

function Row({ order }: { order: Order }) {
  return (
    <Text>
      {order.title} {formatTotal(order.total)}
    </Text>
  )
}

export function Orders() {
  const [orders] = useState<Order[]>([])
  return (
    <FlatList
      data={orders}
      keyExtractor={(order) => order.id}
      renderItem={({ item }) => <Row order={item} />}
    />
  )
}
```

Cada componente vira uma view própria. Dois com o mesmo nome em arquivos diferentes são diferenciados pelo arquivo, como `OrdersRow` e `TasksRow`, e os tipos deles também. Um componente com o nome de um tipo do alvo, como `Button` no SwiftUI, se chama `ButtonView` ali.

Um componente é importado do arquivo que o declara ou de um `index.ts` que o reexporta. Um hook é uma função ou uma constante, como `function useOrders() {}` ou `const useOrders = () => {}`. Um arquivo passado diretamente ao compilador é conhecido pelo export padrão, pelo único componente que exporta ou pelo que tem o nome do arquivo.

## Elementos {#elements}

| React Native                                              | O que é lido                                                                                                                                                                                             |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `View`, `SafeAreaView`, `KeyboardAvoidingView`            | Um flexbox. O app gerado já mantém o conteúdo dentro da área segura e acima do teclado                                                                                                                   |
| `Text`                                                    | `numberOfLines`, `onPress`, `allowFontScaling` e um `Text` sem props próprias dentro de outro                                                                                                            |
| `Pressable`, `TouchableOpacity` e os outros touchables    | `onPress`, `disabled`, e `style` ou filhos dados como função de `pressed`. O botão nativo já mostra o toque, então o que `pressed` muda fica de fora                                                     |
| `Button`                                                  | `title`, `onPress`, `color`, `disabled`                                                                                                                                                                  |
| `TextInput`                                               | `value` com `onChangeText`, `placeholder`, `placeholderTextColor`, `secureTextEntry`, `keyboardType`, `returnKeyType`, `multiline`, `numberOfLines`, `maxLength`, `onSubmitEditing`, `onFocus`, `onBlur` |
| `Switch`                                                  | `value` com `onValueChange`, `disabled`                                                                                                                                                                  |
| `ScrollView`                                              | `contentContainerStyle`, `horizontal` e os indicadores de rolagem                                                                                                                                        |
| `FlatList`                                                | `data`, `renderItem`, `keyExtractor`, `contentContainerStyle` com padding e `gap`, `ListEmptyComponent`, `onEndReached`. Vira um `LazyVStack` ou um `LazyColumn`                                         |
| `Image`                                                   | `source` como `require('./photo.png')`, uma imagem importada ou `{ uri }`, e `resizeMode` como `cover` ou `contain`                                                                                      |
| `ActivityIndicator`                                       | `animating`                                                                                                                                                                                              |
| `StatusBar`, `SafeAreaProvider`, `GestureHandlerRootView` | Nada é desenhado para eles, e o conteúdo dos dois últimos aparece normalmente                                                                                                                            |

`testID`, `accessibilityLabel`, `accessibilityHint` e `accessibilityRole` chegam ao VoiceOver e ao TalkBack. Uma `FlatList` precisa de um `keyExtractor` que devolva um campo do item, ou de itens com `key` ou `id`.

Props que só ajustam o React Native, como `hitSlop`, `activeOpacity`, `initialNumToRender`, `keyboardShouldPersistTaps`, as cores de um `Switch` e o tamanho de um `ActivityIndicator`, são aceitas e não têm efeito, assim como os estilos `flexShrink`, `borderCurve`, `includeFontPadding` e `textAlignVertical`. Qualquer outra prop ou estilo é recusado com arquivo e linha.

## Estilos {#styles}

`style` recebe um objeto, um estilo de `StyleSheet.create` ou um array deles, cada um presente sempre ou enquanto uma condição vale:

```tsx
<View style={[styles.card, isPaid && styles.paid, { marginTop: spacing.sm }]} />
```

Os valores podem vir de constantes do mesmo arquivo ou de outro, com aritmética, spreads e `StyleSheet.hairlineWidth`, como em um tema. Cores, opacidade, fonte, cantos, bordas, sombras, padding e margens podem mudar com uma condição.

O layout é o do React Native: coluna por padrão, filhos que ocupam toda a largura dela, `flexDirection`, `justifyContent`, `alignItems`, `alignSelf`, `gap` e `flex: 1`. O lado mais específico vence o mais geral, como `paddingTop` sobre `paddingVertical` sobre `padding`.

## Telas {#screens}

A pilha nativa do React Navigation é lida como no [guia de React](/pt/guide/react), e aqui cada tela ganha a barra a partir das suas opções:

```tsx
<Stack.Navigator screenOptions={{ headerLargeTitle: true }}>
  <Stack.Screen name="Expenses" component={Expenses} />
  <Stack.Screen name="ExpenseDetail" component={ExpenseDetail} options={{ title: 'Details' }} />
</Stack.Navigator>
```

São lidos `title`, `headerTitle` como texto, `headerShown`, `headerLargeTitle` e `headerBackVisible`, com valores escritos no lugar. Um parâmetro é um texto não vazio, um número, ou `true` ou `false`, e a tela o lê de `route.params` ou de `useRoute()`, desestruturado ou não.

## O que fica diferente {#what-looks-different}

- Um `Pressable` ocupa pelo menos 44 pontos em cada direção, o mínimo confortável para o toque. Um que era menor desloca o que está ao lado.
- `Button`, `Switch` e `ActivityIndicator` são os da plataforma.
- O fundo de uma view na borda da tela passa por baixo das barras do sistema no iOS.

## O que ainda não é suportado {#what-is-not-supported-yet}

- `position: 'absolute'`, `flexWrap`, `flex` diferente de 1, direções invertidas, `aspectRatio` e porcentagens além de `100%` e de `maxWidth`.
- Componentes que recebem `children`, `style` ou um callback opcional, e componentes que recebem uma ref com `forwardRef`.
- `Animated`, `Modal`, `SectionList`, `RefreshControl`, `ImageBackground`, `Alert`, `Linking`, `Platform`, `Dimensions`, `useWindowDimensions`, `useColorScheme` e refs de elementos.
- Abas e drawers do React Navigation, opções dadas como função e `navigation.setOptions`.
- Bibliotecas com código nativo, como ícones vetoriais, SVG, Reanimated e AsyncStorage. [Código nativo](/pt/guide/native-code) e [armazenamento](/pt/guide/storage) cobrem parte do que elas fazem.

Cada um desses casos é recusado com arquivo e linha, e um build com erros não grava nada. Por isso, a maioria dos apps publicados precisa de mudanças para compilar por inteiro: comece por uma tela e veja o que o compilador diz dela.
