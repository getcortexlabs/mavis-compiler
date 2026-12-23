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

## Props {#props}

Um componente recebe as props desestruturadas no parâmetro, com o tipo de cada uma:

```tsx
type CardProps = {
  title: string
  subtitle?: string
  size?: number
  icon?: ReactNode
  children: ReactNode
  onPress?: () => void
  style?: StyleProp<ViewStyle>
}

function Card({
  title,
  subtitle = 'No details',
  size = 32,
  icon,
  children,
  onPress,
  style,
}: CardProps) {
  return (
    <View style={[styles.card, style]}>
      {icon && <View style={[styles.icon, { width: size, height: size }]}>{icon}</View>}
      <Pressable onPress={() => onPress?.()}>
        <Text style={styles.title}>{title}</Text>
      </Pressable>
      <Text>{subtitle}</Text>
      {children}
    </View>
  )
}
```

```tsx
<Card title="Tea" icon={<Ionicons name="cafe" size={20} />} style={{ marginTop: 16 }}>
  <Text>Green</Text>
</Card>
```

- `children` e qualquer outra prop do tipo `ReactNode` ou `ReactElement` recebem views, mostradas onde o componente escreve a prop. `{icon ?? <Placeholder />}` mostra outra view quando a prop não é passada, e `{icon && <View>{icon}</View>}` mostra o que está em volta só quando ela é.
- Uma prop com valor padrão, como `size = 32`, não precisa ser passada.
- Um callback pode ser opcional. O componente o chama com `onPress?.()` ou o repassa, como em `<Pressable onPress={onPress}>`.
- `style`, ou uma prop com nome como `containerStyle`, do tipo `StyleProp<ViewStyle>` vai para a view que o componente devolve, como em `style={[styles.card, style]}`. O que ela recebe move e dimensiona o componente: margens, `width`, `height`, `minWidth`, `minHeight`, `flex`, `alignSelf`, `position` com seus lados e `zIndex`, e `opacity`.

Um componente é disposto para o tipo de lugar em que aparece. Um que recebe `width` em um lugar e ocupa a linha inteira em outro é recusado: escreva-o para um dos dois.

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

### Modal {#modal}

Um `Modal` aparece sobre a tela inteira enquanto `visible` vale, por cima das abas e das barras do app, e não ocupa espaço onde é escrito. Sem `visible`, ele fica aberto enquanto estiver escrito, como um que uma condição mostra.

```tsx
<Modal visible={asking} transparent animationType="fade" onRequestClose={() => setAsking(false)}>
  <View style={styles.backdrop}>
    <View style={styles.dialog}>
      <Text>Remover esta despesa?</Text>
      <Pressable onPress={remove}>
        <Text>Remover</Text>
      </Pressable>
    </View>
  </View>
</Modal>
```

- `transparent` deixa aparecer o que está por baixo onde o Modal não desenha nada. Sem ele, o Modal é desenhado sobre branco.
- `animationType` é `none`, `slide` ou `fade`. Ele é escrito por extenso, assim como `transparent`.
- `onRequestClose` roda quando Voltar é pressionado no Android. Só o app fecha um Modal: passe `visible` para false.
- Os filhos são dispostos como uma coluna que preenche a tela, e um com `position: 'absolute'` fica sobre ela.
- Um Modal pode ser a raiz de um componente, e pode ser escrito ao lado da `View` que um componente devolve, em um fragment.

Ele vira um `fullScreenCover` no SwiftUI e um `Dialog` do tamanho da tela no Compose, e os dois abrem espaço para o teclado. `statusBarTranslucent`, `hardwareAccelerated` e `supportedOrientations` são aceitas e não têm efeito. Um `presentationStyle` diferente de `fullScreen` e `overFullScreen`, `onShow` e `onDismiss` são recusados.

## Estilos {#styles}

`style` recebe um objeto, um estilo de `StyleSheet.create` ou um array deles, cada um presente sempre ou enquanto uma condição vale:

```tsx
<View style={[styles.card, isPaid && styles.paid, { marginTop: spacing.sm }]} />
```

Os valores podem vir de constantes do mesmo arquivo ou de outro, com aritmética, spreads e `StyleSheet.hairlineWidth`, como em um tema. Cores, opacidade, fonte, cantos, bordas, sombras, padding e margens podem mudar com uma condição.

O layout é o do React Native: coluna por padrão, filhos que ocupam toda a largura dela, `flexDirection`, `justifyContent`, `alignItems`, `alignSelf`, `gap` e `flex: 1`. O lado mais específico vence o mais geral, como `paddingTop` sobre `paddingVertical` sobre `padding`.

### Uma view sobre outra {#position}

`position: 'absolute'` coloca uma view sobre a `View` que a contém, fora do fluxo do que ela contém:

```tsx
<View style={styles.avatar}>
  <Image source={photo} style={styles.photo} />
  <View style={styles.badge}>
    <Text style={styles.count}>{unread}</Text>
  </View>
</View>
```

```tsx
const styles = StyleSheet.create({
  avatar: { width: 56, height: 56 },
  photo: { width: 56, height: 56, borderRadius: 28 },
  badge: { position: 'absolute', top: -4, right: -4, minWidth: 20, height: 20, borderRadius: 10 },
})
```

`top`, `right`, `bottom`, `left`, `start`, `end` e `inset` dizem a que distância a view fica de cada lado, em pontos ou como porcentagem da caixa, e as margens dela a deslocam mais. Entre dois lados opostos, ela tem o tamanho que eles deixam. Sem nenhum lado em um eixo, ela fica onde ficaria a primeira view da caixa, dentro do padding.

As views colocadas sobre uma caixa são desenhadas na ordem em que são escritas, ou na ordem do `zIndex` quando têm um. Uma que é escrita antes de todo o resto da caixa, ou tem `zIndex` negativo, é desenhada atrás do que a caixa contém. `overflow: 'hidden'` corta o que passa das bordas da caixa. `StyleSheet.absoluteFill` e `absoluteFillObject` são lidos como escritos, também em um spread.

Um componente cuja raiz é colocada sobre uma caixa fica sobre a caixa que o mostra. Os lados são os mesmos em qualquer condição: um que muda com uma condição é recusado.

## Animated {#animated}

Um `Animated.Value` é um número do componente que o app gerado move quadro a quadro, com o timing, os easings e as molas do React Native. `Animated.View`, `Animated.Text`, `Animated.Image`, `Animated.ScrollView` e `Animated.FlatList` são os elementos que eles envolvem, e o estilo deles diz o que o número move:

```tsx
function Toast({ shown }: { shown: boolean }) {
  const fade = useRef(new Animated.Value(0)).current

  useEffect(() => {
    Animated.timing(fade, { toValue: shown ? 1 : 0, duration: 200, useNativeDriver: true }).start()
  }, [shown, fade])

  const rise = fade.interpolate({ inputRange: [0, 1], outputRange: [16, 0] })
  return (
    <Animated.View style={[styles.toast, { opacity: fade, transform: [{ translateY: rise }] }]}>
      <Text>Saved</Text>
    </Animated.View>
  )
}
```

Um valor é guardado como `useRef(new Animated.Value(0)).current`, como `useRef(new Animated.Value(0))` lido com `.current`, como o primeiro de `useState(new Animated.Value(0))`, como `useMemo(() => new Animated.Value(0), [])` ou como `useAnimatedValue(0)`. Ele começa em um número conhecido na compilação, e um hook próprio pode guardá-lo e devolvê-lo.

| Animated                                   | O que é lido                                                                                                                                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Animated.timing`                          | `toValue`, `duration`, `delay` e `easing`                                                                                                              |
| `Animated.spring`                          | `toValue`, `tension` e `friction`, `bounciness` e `speed`, ou `stiffness`, `damping` e `mass`, com `velocity`, `overshootClamping` e `delay`           |
| `Easing`                                   | `linear`, `ease`, `quad`, `cubic`, `poly`, `sin`, `circle`, `exp`, `elastic`, `back`, `bounce` e `bezier`, sozinhos ou dentro de `in`, `out` e `inOut` |
| `sequence`, `parallel`, `stagger`, `delay` | As animações que eles recebem são escritas uma a uma em um array                                                                                       |
| `Animated.loop`                            | `iterations` e `resetBeforeIteration`                                                                                                                  |
| `start`, `stop`, `reset`                   | `start` recebe uma função que roda quando a animação termina, e `finished` diz a ela se a animação chegou ao fim                                       |
| `setValue`, `stopAnimation`                | E `resetAnimation`, que devolve o número para onde ele começou                                                                                         |
| `interpolate`                              | `inputRange` e um `outputRange` de números ou de ângulos, como `'45deg'` e `'1rad'`, com `extrapolate`, `extrapolateLeft` e `extrapolateRight`         |
| `add`, `subtract`, `multiply`, `divide`    | E `modulo`, calculados onde um estilo os lê                                                                                                            |

Uma animação é escrita onde é iniciada, ou recebe um nome em uma `const` e é iniciada depois. Um efeito que inicia uma animação pode devolver uma função que a para:

```tsx
useEffect(() => {
  const pulse = Animated.loop(
    Animated.sequence([
      Animated.timing(scale, { toValue: 1.2, duration: 600, useNativeDriver: true }),
      Animated.timing(scale, { toValue: 1, duration: 600, useNativeDriver: true }),
    ]),
  )
  pulse.start()
  return () => pulse.stop()
}, [scale])
```

Em um estilo, um número que é movido pode ser a `opacity`, uma parte do `transform` ou um comprimento como `width` e `height`. Um `transform` aceita `translateX`, `translateY`, `rotate`, `scale`, `scaleX` e `scaleY`, com ou sem `Animated`. A view é escalada, depois girada em torno do seu centro, depois deslocada, que é o que `[{ translateY }, { rotate }, { scale }]` diz: um deslocamento escrito depois de um giro, e um giro escrito depois de `scaleX` ou `scaleY`, são recusados.

A opacidade e o `transform` são desenhados sem refazer o layout da view, qualquer que seja o `useNativeDriver`. Um comprimento refaz o layout da view a cada quadro, como no React Native.

O que não é igual:

- Uma animação termina quando o componente dela sai da tela, e o que `start` recebeu não roda nesse caso.
- O `stop()` de uma animação composta para todos os números que ela move, inclusive os que ela ainda não tinha alcançado.
- `useNativeDriver` e `isInteraction` são aceitos e não têm efeito.

`Animated.event`, `Animated.ValueXY`, `Animated.decay`, `Animated.diffClamp`, `createAnimatedComponent`, listeners e offsets são recusados. Também são recusados um `interpolate` que devolve cores ou porcentagens ou recebe um `easing`, um `toValue` que é outro `Animated.Value`, `Easing.step0`, `Easing.step1` e uma função de easing própria, os limites de repouso de uma mola, `stopTogether: false` e giros em profundidade como `rotateX` e `skewX`. Uma lista de valores, um valor passado a outro componente como prop e um valor lido fora de um estilo também são recusados: guarde cada valor no componente cujas views ele move.

## Ícones {#icons}

Os ícones de `react-native-vector-icons`, dos pacotes `@react-native-vector-icons/*` e de `@expo/vector-icons` são desenhados como o React Native os desenha: cada um é um caractere da fonte do seu conjunto. O compilador lê os nomes e a fonte do pacote instalado, e o app leva só as fontes dos conjuntos que usa.

```tsx
import Ionicons from 'react-native-vector-icons/Ionicons'
import { FontAwesome6 } from '@react-native-vector-icons/fontawesome6'

<Ionicons name={liked ? 'heart' : 'heart-outline'} size={24} color={liked ? colors.like : colors.muted} />
<FontAwesome6 name="house" iconStyle="solid" size={20} />
```

São lidos `name`, `size`, `color`, `style` e `allowFontScaling`, além dos estilos do FontAwesome, como `iconStyle="solid"` ou `solid` e `brand`. Um ícone tem 12 pontos e é preto se nada disser o contrário, e mantém o tamanho quando o texto do sistema cresce, a não ser que `allowFontScaling` esteja ligado. O VoiceOver e o TalkBack pulam um ícone sem `accessibilityLabel`.

Um nome escrito no lugar é conferido com o conjunto, e um que o conjunto não tem é recusado. Um nome que vem de uma prop ou de dados é procurado enquanto o app roda: entre os nomes que o tipo permite, como `'home' | 'cart'`, ou, quando o tipo é `string`, entre todos os textos do app que são nomes de ícones do conjunto. Por isso, um nome que não está escrito em lugar nenhum do app, como um que o servidor manda, não desenha nada.

## Desenhos {#drawings}

Um `Svg` de `react-native-svg` é desenhado em um `Canvas` do SwiftUI ou do Compose:

```tsx
import Svg, { Circle, Path } from 'react-native-svg'

function Check({ size, tint }: { size: number; tint: string }) {
  const line = { stroke: tint, strokeWidth: 2, strokeLinecap: 'round' as const, fill: 'none' }
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24">
      <Circle cx={12} cy={12} r={10} {...line} />
      <Path d="M7 12.5l3.5 3.5L17 9" {...line} />
    </Svg>
  )
}
```

| react-native-svg                                   | O que é lido                                                                                                                                                     |
| -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `Svg`                                              | `width`, `height`, `style`, `opacity`, um `viewBox` escrito no lugar ou em um template, e `preserveAspectRatio` como `none`, `xMidYMid meet` ou `xMidYMid slice` |
| `Path`, `Polygon`, `Polyline`                      | `d` e `points`, escritos no lugar ou calculados enquanto o app roda                                                                                              |
| `Rect`, `Circle`, `Ellipse`, `Line`                | Posições e tamanhos, como números ou como porcentagens do desenho                                                                                                |
| `G`                                                | `x`, `y`, `scale`, `rotation`, `origin`, `originX`, `originY` e `opacity`                                                                                        |
| `Defs`, `LinearGradient`, `RadialGradient`, `Stop` | Gradientes com um `id` escrito no lugar, em frações da forma que preenchem ou, com `gradientUnits="userSpaceOnUse"`, nas unidades do desenho                     |

Toda forma aceita `fill`, `stroke`, `strokeWidth`, `strokeLinecap`, `strokeLinejoin`, `strokeDasharray`, `fillRule`, `opacity`, `fillOpacity` e `strokeOpacity`. O que uma forma não diz, ela herda do `G` e do `Svg` em que está. Uma cor é uma escrita no lugar, `none`, `currentColor`, `url(#id)` para um gradiente, ou um texto do app lido enquanto ele roda: em hexadecimal, como `rgb()` ou `rgba()`, ou por um dos nomes que um estilo aceita.

As formas vêm de listas e de condições como as views, então um gráfico desenha uma barra para cada valor. Uma forma pode receber as props de um objeto constante com `{...line}`, do componente ou do topo de um arquivo. Um `Svg` sem `width` e sem `height` ocupa o espaço que recebe, e um sem `viewBox` é desenhado em pontos.

Um desenho não recebe toques, então `onPress` é recusado nele e nas suas formas.

## Telas {#screens}

A pilha nativa do React Navigation é lida como no [guia de React](/pt/guide/react), e aqui cada tela ganha a barra a partir das suas opções:

```tsx
<Stack.Navigator screenOptions={{ headerLargeTitle: true }}>
  <Stack.Screen name="Expenses" component={Expenses} />
  <Stack.Screen name="ExpenseDetail" component={ExpenseDetail} options={{ title: 'Details' }} />
</Stack.Navigator>
```

São lidos `title`, `headerTitle` como texto, `headerShown`, `headerLargeTitle` e `headerBackVisible`, com valores escritos no lugar. Um parâmetro é um texto não vazio, um número, ou `true` ou `false`, e a tela o lê de `route.params` ou de `useRoute()`, desestruturado ou não.

### Abas {#tabs}

As abas de `@react-navigation/bottom-tabs` são desenhadas como o React Navigation as desenha, com a barra embaixo das telas:

```tsx
const Tab = createBottomTabNavigator<TabList>()

function Tabs() {
  const [unread] = useState(3)
  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarActiveTintColor: '#2563EB',
        tabBarIcon: ({ focused, color, size }) => (
          <Ionicons
            name={route.name === 'Home' ? (focused ? 'home' : 'home-outline') : 'search'}
            color={color}
            size={size}
          />
        ),
      })}
    >
      <Tab.Screen name="Home" component={Home} />
      <Tab.Screen name="Search" component={Search} options={{ tabBarBadge: unread }} />
    </Tab.Navigator>
  )
}
```

`screenOptions` e as `options` de uma tela são um objeto ou uma função da rota que devolve um. Elas dão `title`, `tabBarLabel`, `tabBarShowLabel`, `tabBarIcon`, `tabBarBadge`, `tabBarActiveTintColor`, `tabBarInactiveTintColor` e, em `tabBarStyle`, `backgroundColor`, `borderTopColor`, `borderTopWidth` e `height`. `tabBarIcon` é uma função que devolve o ícone, e pode escolher o que devolver por `route.name`, com `?:`, `if` ou `switch`. Um selo pode vir do estado do componente.

A tela de uma aba é criada quando a aba é aberta pela primeira vez e fica como foi deixada enquanto outra está aberta. `navigation.navigate('Search')` e `jumpTo('Search')` abrem uma aba a partir de qualquer tela, desde que cada aba tenha um nome que nenhuma outra tela tem. O Navigator das abas pode ser a raiz do app ou uma tela de uma pilha, que então abre as outras telas dela por cima das abas.

As abas ainda não desenham cabeçalho, então `headerShown: false` é necessário e cada tela desenha o seu. Uma pilha dentro de uma aba, uma `tabBar` própria, parâmetros passados a uma aba e as outras opções são recusados.

## Platform {#platform}

Um app é compilado uma vez para cada plataforma, então o que ele pergunta a `Platform` é resolvido na compilação, e só o que a plataforma mostra é lido:

```tsx
const styles = StyleSheet.create({
  title: {
    paddingTop: Platform.OS === 'ios' ? 20 : 16,
    ...Platform.select({ ios: { fontWeight: '600' }, android: { fontWeight: '700' } }),
  },
})
```

```tsx
<View style={styles.screen}>
  {Platform.OS === 'android' && <Text>Only on Android</Text>}
  {Platform.select({ ios: <Text>Made for iOS</Text>, default: <Text>Made for the others</Text> })}
</View>
```

`Platform.OS` é `'ios'` no app para SwiftUI e `'android'` no app para Compose. `Platform.select` escolhe entre `ios`, `android`, `native` e `default`, e o que ele recebe pode ser valores, estilos ou views. Uma condição sobre a plataforma não deixa rastro no código gerado, seja em views, estilos, funções ou constantes, então o que é escrito para a outra plataforma pode usar o que ainda não é suportado. Os outros membros de `Platform`, como `Version`, são recusados.

## O que fica diferente {#what-looks-different}

- Um `Pressable` ocupa pelo menos 44 pontos em cada direção, o mínimo confortável para o toque. Um que era menor desloca o que está ao lado.
- `Button`, `Switch` e `ActivityIndicator` são os da plataforma.
- O fundo de uma view na borda da tela passa por baixo das barras do sistema no iOS.
- Um `Modal` cobre a barra de status no iOS. No Android ele é desenhado entre as barras do sistema, que continuam como o app as deixou.
- Um `Modal` que uma condição remove some na hora, qualquer que seja o `animationType`. Dê `visible` a ele para que saia como entrou.

## O que ainda não é suportado {#what-is-not-supported-yet}

- `flexWrap`, `flex` diferente de 1, direções invertidas, `aspectRatio`, porcentagens além de `100%`, de `maxWidth` e dos lados de uma view colocada sobre outra, e `zIndex` ou um lado em uma view que está no fluxo.
- Componentes que recebem as props restantes com `...rest`, `children` que é texto ou função, um estilo para algo que não é a raiz deles, e componentes que recebem uma ref com `forwardRef`.
- `SectionList`, `RefreshControl`, `ImageBackground`, `Alert`, `Linking`, `Dimensions`, `useWindowDimensions`, `useColorScheme` e refs de elementos.
- Drawers e abas superiores do React Navigation, uma pilha dentro de uma aba, o cabeçalho das abas, as opções de uma pilha dadas como função e `navigation.setOptions`.
- Ícones com `onPress`, `Icon.Button` e conjuntos próprios feitos com `createIconSet`.
- Em um desenho: `Text`, `Pattern`, `ClipPath`, `Mask`, `Image`, `Use`, `transform`, toques, formas que um componente devolve para o `Svg` de outro, e arquivos `.svg` importados como componentes.
- `LayoutAnimation`, `PanResponder`, `onPressIn` e `onPressOut`, e as partes de `Animated` que [a seção dele](#animated) lista.
- Bibliotecas com código nativo, como Reanimated e AsyncStorage. [Código nativo](/pt/guide/native-code) e [armazenamento](/pt/guide/storage) cobrem parte do que elas fazem.

Cada um desses casos é recusado com arquivo e linha, e um build com erros não grava nada. Por isso, a maioria dos apps publicados precisa de mudanças para compilar por inteiro: comece por uma tela e veja o que o compilador diz dela.
