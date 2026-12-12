import type { DefaultTheme } from 'vitepress'

type Status = 'new' | 'updated'

/** The latest release on npm. A page is marked for what that release brought to it. */
export const RELEASE = '0.6.0'

/** What changed in what Mavis Compiler compiles, by page. Reviewed at each release, not at each edit. */
const marks: Record<string, { status: Status; release: string; what: string }> = {
  'native-code': {
    status: 'new',
    release: '0.4.0',
    what: 'Views and functions written in Swift and Kotlin',
  },
  stores: {
    status: 'updated',
    release: '0.5.0',
    what: 'Pinia setup stores and Zustand stores',
  },
  'composables-and-hooks': {
    status: 'new',
    release: '0.4.0',
    what: 'Composables and hooks with state of their own',
  },
  'async-and-errors': {
    status: 'updated',
    release: '0.6.0',
    what: 'then, catch and finally, and fetch',
  },
  optionals: { status: 'new', release: '0.4.0', what: 'Values that may be missing' },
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
    release: '0.5.0',
    what: 'vue-router and React Router over a native Navigation',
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
    release: '0.6.0',
    what: 'fetchJson, try and catch, DateTime and Transition',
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
    release: '0.5.0',
    what: 'sentry and ios.storekit in mavis.json',
  },
  app: {
    status: 'updated',
    release: '0.5.0',
    what: '--device chooses a simulator, an emulator or a device by name',
  },
  http: { status: 'updated', release: '0.4.0', what: 'Headers and signing in' },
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
    release: '0.4.0',
    what: 'Replacing, padding, reading and formatting numbers',
  },
  'variables-and-arrays': {
    status: 'updated',
    release: '0.6.0',
    what: 'The rest of an array and rest parameters',
  },
  status: { status: 'updated', release: '0.6.0', what: 'What 0.6.0 brought' },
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
  'native-apis': {
    status: 'new',
    release: '0.6.0',
    what: 'Links, sharing, the clipboard, haptics, biometrics, location and toasts',
  },
  'layout-and-style': {
    status: 'updated',
    release: '0.6.0',
    what: 'Classes and style values chosen by a condition',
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
  timers: 'setTimeout, setInterval, esperas e onMounted, e Timer em Dart',
  'list-actions': 'Deslizar para apagar, um menu ao segurar a linha, reordenar e carregar mais',
  controls: 'Slider, TimePicker, Menu, WebView, Video e Map',
  'native-apis':
    'Links, compartilhamento, área de transferência, vibração, biometria, localização e toasts',
  'layout-and-style': 'Classes e valores de estilo escolhidos por uma condição',
  components: 'Slots com escopo',
  'objects-and-functions': 'Interfaces que estendem outras, tipos genéricos e spread de objetos',
  'variables-and-arrays': 'O resto de um array e parâmetros rest',
  'async-and-errors': 'then, catch e finally, e fetch',
  dart: 'fetchJson, try e catch, DateTime e Transition',
  transitions: 'Transition em Dart',
  'native-components': 'ListItem, TimePicker, Slider, Menu, WebView, Video e Map',
  status: 'O que a 0.6.0 trouxe',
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
