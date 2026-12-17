import type { DefaultTheme } from 'vitepress'

type Status = 'new' | 'updated'

/** The latest release on npm. A page is marked for what that release brought to it. */
export const RELEASE = '0.9.0'

/** What changed in what Mavis Compiler compiles, by page. Reviewed at each release, not at each edit. */
const marks: Record<string, { status: Status; release: string; what: string }> = {
  nativescript: {
    status: 'new',
    release: '0.9.0',
    what: 'Build NativeScript-Vue apps from app.ts',
  },
  'quick-start': {
    status: 'updated',
    release: '0.9.0',
    what: 'Compile an existing NativeScript-Vue project',
  },
  example: { status: 'updated', release: '0.9.0', what: 'Expenses in NativeScript-Vue' },
  'conditions-and-lists': {
    status: 'updated',
    release: '0.9.0',
    what: 'Text and numbers in conditions',
  },
  'native-code': {
    status: 'new',
    release: '0.4.0',
    what: 'Views and functions written in Swift and Kotlin',
  },
  stores: {
    status: 'updated',
    release: '0.8.0',
    what: 'Pinia options stores, $reset and $patch',
  },
  'composables-and-hooks': {
    status: 'new',
    release: '0.4.0',
    what: 'Composables and hooks with state of their own',
  },
  'async-and-errors': {
    status: 'updated',
    release: '0.9.0',
    what: 'Validation errors in synchronous TypeScript functions',
  },
  optionals: { status: 'updated', release: '0.9.0', what: 'Fallbacks for empty and missing text' },
  records: { status: 'new', release: '0.4.0', what: 'Record<string, T>' },
  'dates-and-times': { status: 'new', release: '0.4.0', what: 'Date as JavaScript keeps it' },
  transitions: { status: 'updated', release: '0.6.0', what: 'Transition in Dart' },
  flows: {
    status: 'updated',
    release: '0.5.0',
    what: 'A StoreKit test session for purchases in a flow',
  },
  logs: {
    status: 'new',
    release: '0.5.0',
    what: 'console.log in the platform log, and crashes in the terminal',
  },
  previews: {
    status: 'new',
    release: '0.5.0',
    what: 'Previews of each view, and reloads that keep state',
  },
  themes: {
    status: 'new',
    release: '0.5.0',
    what: 'Custom properties, a theme, and colors for dark mode',
  },
  translations: {
    status: 'new',
    release: '0.5.0',
    what: 'Texts in the language of the person, with values and plurals',
  },
  photos: {
    status: 'new',
    release: '0.5.0',
    what: 'Choose and take photos, and upload them as multipart',
  },
  'adaptive-layouts': {
    status: 'new',
    release: '0.5.0',
    what: 'windowWidth for iPad, tablet and desktop layouts',
  },
  purchases: {
    status: 'new',
    release: '0.5.0',
    what: 'StoreKit 2 and Google Play Billing',
  },
  sentry: {
    status: 'new',
    release: '0.5.0',
    what: 'Crashes and reportError sent to a Sentry project',
  },
  'sign-in': {
    status: 'new',
    release: '0.5.0',
    what: 'OAuth pages, Sign in with Apple and Google, giving the token a server checks',
  },
  screens: {
    status: 'updated',
    release: '0.8.0',
    what: 'RouterLink, routes by name, useRoute, and React Navigation',
  },
  links: {
    status: 'updated',
    release: '0.5.0',
    what: 'onLink in Dart',
  },
  push: {
    status: 'updated',
    release: '0.5.0',
    what: 'requestPushToken in Dart',
  },
  dart: {
    status: 'updated',
    release: '0.7.1',
    what: 'Builds that start from a snapshot of the frontend, in under a second',
  },
  background: {
    status: 'new',
    release: '0.5.0',
    what: 'Work the system runs in the background, with no screen',
  },
  notifications: {
    status: 'new',
    release: '0.5.0',
    what: 'Notifications scheduled on the device, whose links open in the app',
  },
  sockets: {
    status: 'new',
    release: '0.5.0',
    what: 'A WebSocket that a screen keeps open, with its messages as events',
  },
  release: {
    status: 'updated',
    release: '0.7.1',
    what: "The Android splash leaves at the app's first frame",
  },
  relay: {
    status: 'updated',
    release: '0.7.1',
    what: 'Results with the splash that leaves at the first frame',
  },
  app: {
    status: 'updated',
    release: '0.5.0',
    what: '--device chooses a simulator, an emulator or a device by name',
  },
  http: {
    status: 'updated',
    release: '0.8.0',
    what: 'axios: its calls, axios.create, params and headers',
  },
  storage: { status: 'updated', release: '0.4.0', what: 'Stored stores and secrets' },
  'objects-and-functions': {
    status: 'updated',
    release: '0.6.0',
    what: 'Interfaces that extend others, generic types and spreading an object',
  },
  components: { status: 'updated', release: '0.6.0', what: 'Scoped slots' },
  'native-components': {
    status: 'updated',
    release: '0.6.0',
    what: 'ListItem, TimePicker, Slider, Menu, WebView, Video and Map',
  },
  'strings-and-numbers': {
    status: 'updated',
    release: '0.9.0',
    what: 'Length limits for NativeScript text',
  },
  'variables-and-arrays': {
    status: 'updated',
    release: '0.6.0',
    what: 'The rest of an array and rest parameters',
  },
  status: { status: 'updated', release: '0.9.0', what: 'Changes and limits in 0.9.0' },
  timers: {
    status: 'new',
    release: '0.6.0',
    what: 'setTimeout, setInterval, waits and onMounted, and Timer in Dart',
  },
  'list-actions': {
    status: 'new',
    release: '0.6.0',
    what: 'Swipe to delete, a menu on a held row, reorder and load more',
  },
  controls: {
    status: 'new',
    release: '0.6.0',
    what: 'Slider, TimePicker, Menu, WebView, Video and Map',
  },
  'native-apis': { status: 'updated', release: '0.7.0', what: 'announce' },
  'layout-and-style': {
    status: 'updated',
    release: '0.9.0',
    what: 'Compound selectors, borders, shadows and text styles',
  },
  accessibility: {
    status: 'updated',
    release: '0.7.1',
    what: 'An empty alt marks an image as decorative',
  },
  pressable: {
    status: 'updated',
    release: '0.7.0',
    what: 'Read by the text it holds when it has no label',
  },
  images: {
    status: 'updated',
    release: '0.7.1',
    what: 'An empty alt marks an image as decorative',
  },
  dates: {
    status: 'updated',
    release: '0.7.0',
    what: 'The day shown, moved and written back the same in every time zone, in Dart too',
  },
}

type Language = 'en' | 'pt'

const words: Record<Language, Record<Status, string>> = {
  en: { new: 'New', updated: 'Updated' },
  pt: { new: 'Novo', updated: 'Atualizado' },
}

const releasedIn: Record<Language, string> = { en: 'in', pt: 'na versão' }

/** What the marks of the latest release say, in Portuguese. */
const inPortuguese: Record<string, string> = {
  nativescript: 'Compilação de apps NativeScript-Vue a partir de app.ts',
  'quick-start': 'Como compilar um projeto NativeScript-Vue existente',
  example: 'Expenses em NativeScript-Vue',
  'conditions-and-lists': 'Texto e números em condições',
  optionals: 'Valores padrão para texto vazio ou ausente',
  'async-and-errors': 'Erros de validação em funções TypeScript síncronas',
  accessibility: 'Um alt vazio marca a imagem como decorativa',
  pressable: 'Lido pelo texto que contém quando não tem rótulo',
  images: 'Um alt vazio marca a imagem como decorativa',
  'layout-and-style': 'Seletores compostos, bordas, sombras e estilos de texto',
  'native-apis': 'announce',
  dates: 'O dia mostrado, movido e escrito de volta igual em qualquer fuso, também no Dart',
  'strings-and-numbers': 'Limites de tamanho para texto no NativeScript',
  dart: 'Builds que partem de um snapshot do frontend, em menos de um segundo',
  release: 'A tela de abertura do Android sai no primeiro quadro do app',
  relay: 'Resultados com a tela de abertura que sai no primeiro quadro',
  http: 'axios: as chamadas, axios.create, params e headers',
  stores: 'Stores de opções do Pinia, $reset e $patch',
  screens: 'RouterLink, rotas por nome, useRoute e React Navigation',
  status: 'Novidades e limites da versão 0.9.0',
}

const escape = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  )

/** VitePress takes HTML for the text of a sidebar item, and plain text for the links below a page. */
export function withStatus(
  items: DefaultTheme.SidebarItem[],
  language: Language = 'en',
): DefaultTheme.SidebarItem[] {
  return items.map((item) => {
    const next = { ...item }
    if (item.items) next.items = withStatus(item.items, language)
    const page = item.link?.replace(/^(\/pt)?\/guide\//, '')
    const mark = page && marks[page]
    if (!mark || mark.release !== RELEASE) return next
    const label = item.text ?? ''
    const word = words[language][mark.status]
    const what = language === 'pt' ? (inPortuguese[page] ?? mark.what) : mark.what
    const described = escape(`${word} ${releasedIn[language]} ${mark.release}: ${what}`)
    next.text = `<span class="nav-name">${escape(label)}</span><span class="nav-status ${mark.status}" role="img" title="${described}" aria-label="${described}">${word}</span>`
    next.docFooterText = item.docFooterText ?? label
    return next
  })
}
