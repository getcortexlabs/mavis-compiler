import { readFileSync } from 'node:fs'
import { type DefaultTheme, defineConfig } from 'vitepress'
import { withStatus } from './navigation-status'
import { portuguese } from './pt'

const repository = 'https://github.com/getcortexlabs/mavis-compiler'
const { version } = JSON.parse(
  readFileSync(new URL('../../packages/compiler/package.json', import.meta.url), 'utf8'),
) as { version: string }
const description =
  'Compile Vue, NativeScript-Vue, React, React Native and Dart components to SwiftUI for Apple and Compose for Android and desktop.'

/** The guide, by what a reader comes to do. Each page is in one section. */
const sidebar: DefaultTheme.SidebarItem[] = [
  {
    text: 'Getting started',
    items: [
      { text: 'What Mavis Compiler is', link: '/guide/' },
      { text: 'Quick start', link: '/guide/quick-start' },
      { text: 'Project layout', link: '/guide/project-layout' },
      { text: 'Editor support', link: '/guide/editor' },
      { text: 'Writing in React', link: '/guide/react' },
      { text: 'Writing in Dart', link: '/guide/dart' },
      { text: 'Compiling NativeScript', link: '/guide/nativescript' },
      { text: 'Compiling React Native', link: '/guide/react-native' },
    ],
  },
  {
    text: 'Screens and views',
    collapsed: true,
    items: [
      { text: 'Views and state', link: '/guide/views' },
      { text: 'Components', link: '/guide/components' },
      { text: 'Conditions and lists', link: '/guide/conditions-and-lists' },
      { text: 'Layout and style', link: '/guide/layout-and-style' },
      { text: 'Themes and dark mode', link: '/guide/themes' },
      { text: 'Adaptive layouts', link: '/guide/adaptive-layouts' },
      { text: 'Transitions', link: '/guide/transitions' },
      { text: 'Images', link: '/guide/images' },
      { text: 'Liquid Glass', link: '/guide/glass' },
      { text: 'Accessibility', link: '/guide/accessibility' },
    ],
  },
  {
    text: 'Navigation',
    collapsed: true,
    items: [
      { text: 'Screens and bars', link: '/guide/screens' },
      { text: 'Tabs', link: '/guide/tabs' },
      { text: 'Search', link: '/guide/search' },
      { text: 'Links that open the app', link: '/guide/links' },
    ],
  },
  {
    text: 'Controls and lists',
    collapsed: true,
    items: [
      { text: 'Native components', link: '/guide/native-components' },
      { text: 'Inputs and disabled actions', link: '/guide/inputs' },
      { text: 'Forms and validation', link: '/guide/forms' },
      { text: 'Date picker', link: '/guide/dates' },
      { text: 'Sliders, menus, web, video, maps', link: '/guide/controls' },
      { text: 'Pressable', link: '/guide/pressable' },
      { text: 'List position and anchors', link: '/guide/list-position' },
      { text: 'Swipe, hold, reorder, load more', link: '/guide/list-actions' },
    ],
  },
  {
    text: 'State and logic',
    collapsed: true,
    items: [
      { text: 'Computed, watchers, effects', link: '/guide/reactivity' },
      { text: 'Values shared between screens', link: '/guide/stores' },
      { text: 'Composables and hooks', link: '/guide/composables-and-hooks' },
      { text: 'Timers and lifecycle', link: '/guide/timers' },
      { text: 'Async functions and errors', link: '/guide/async-and-errors' },
    ],
  },
  {
    text: 'The language',
    collapsed: true,
    items: [
      { text: 'Variables and arrays', link: '/guide/variables-and-arrays' },
      { text: 'Objects and functions', link: '/guide/objects-and-functions' },
      { text: 'Values that may be missing', link: '/guide/optionals' },
      { text: 'Records', link: '/guide/records' },
      { text: 'Strings and numbers', link: '/guide/strings-and-numbers' },
      { text: 'Numbers', link: '/guide/numbers' },
      { text: 'Dates and times', link: '/guide/dates-and-times' },
    ],
  },
  {
    text: 'Data and network',
    collapsed: true,
    items: [
      { text: 'HTTP and typed JSON', link: '/guide/http' },
      { text: 'WebSockets', link: '/guide/sockets' },
      { text: 'Storage', link: '/guide/storage' },
      { text: 'Translations', link: '/guide/translations' },
    ],
  },
  {
    text: 'Device and services',
    collapsed: true,
    items: [
      { text: 'Device APIs', link: '/guide/native-apis' },
      { text: 'Photos and uploads', link: '/guide/photos' },
      { text: 'Local notifications', link: '/guide/notifications' },
      { text: 'Push notifications', link: '/guide/push' },
      { text: 'Background refresh', link: '/guide/background' },
      { text: 'Sign in', link: '/guide/sign-in' },
      { text: 'In-app purchases', link: '/guide/purchases' },
      { text: 'Crash reports', link: '/guide/sentry' },
      { text: 'Native code', link: '/guide/native-code' },
    ],
  },
  {
    text: 'Run and ship',
    collapsed: true,
    items: [
      { text: 'Native app projects', link: '/guide/app' },
      { text: 'Compose for Android and desktop', link: '/guide/compose' },
      { text: 'Previews and reloads', link: '/guide/previews' },
      { text: 'Logs and crashes', link: '/guide/logs' },
      { text: 'UI flows', link: '/guide/flows' },
      { text: 'Releasing to the stores', link: '/guide/release' },
    ],
  },
  {
    text: 'Examples',
    collapsed: true,
    items: [
      { text: 'Expenses', link: '/guide/example' },
      { text: 'Reading list', link: '/guide/reading-list' },
      { text: 'Messenger', link: '/guide/messenger' },
      { text: 'Library', link: '/guide/library' },
      { text: 'Relay benchmark', link: '/guide/relay' },
    ],
  },
  {
    text: 'Reference',
    collapsed: true,
    items: [
      { text: 'Status and limits', link: '/guide/status' },
      { text: 'Type checking', link: '/guide/type-checking' },
      { text: 'Refusals', link: '/guide/refusals' },
      { text: 'Platform behaviour', link: '/guide/differences' },
      { text: 'How it works', link: '/guide/how-it-works' },
      { text: 'Architecture', link: '/architecture' },
      { text: 'Development', link: '/guide/development' },
    ],
  },
]

const examples = 'example|reading-list|messenger|library|relay'
const notGuide = `status|${examples}`

const releases: DefaultTheme.NavItemWithChildren = {
  text: `v${version}`,
  items: [
    { text: 'Release notes', link: `${repository}/releases/tag/v${version}` },
    { text: 'npm', link: 'https://www.npmjs.com/package/@getcortexlabs/mavis-compiler' },
    { text: 'All releases', link: `${repository}/releases` },
  ],
}

export default defineConfig({
  title: 'Mavis Compiler',
  description,
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', type: 'image/png', sizes: '64x64', href: '/favicon.png' }],
    ['link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }],
    ['meta', { name: 'theme-color', content: '#f2c55c' }],
    ['meta', { property: 'og:title', content: 'Mavis Compiler' }],
    ['meta', { property: 'og:description', content: description }],
  ],
  locales: {
    root: { label: 'English', lang: 'en' },
    pt: portuguese({ sidebar, releases, repository, examples, notGuide }),
  },
  markdown: {
    theme: { light: 'github-light', dark: 'github-dark' },
  },
  themeConfig: {
    logo: { src: '/logo.webp', alt: '' },
    nav: [
      { text: 'Guide', link: '/guide/', activeMatch: `^/guide/(?!${notGuide})` },
      { text: 'Examples', link: '/guide/example', activeMatch: `^/guide/(${examples})` },
      { text: 'Status', link: '/guide/status' },
      releases,
    ],
    sidebar: withStatus(sidebar),
    outline: { level: [2, 3] },
    search: {
      provider: 'local',
      options: {
        locales: {
          pt: {
            translations: {
              button: { buttonText: 'Buscar', buttonAriaLabel: 'Buscar na documentação' },
              modal: {
                displayDetails: 'Mostrar detalhes',
                resetButtonTitle: 'Limpar a busca',
                backButtonTitle: 'Fechar a busca',
                noResultsText: 'Nada encontrado para',
                footer: { selectText: 'abrir', navigateText: 'navegar', closeText: 'fechar' },
              },
            },
          },
        },
      },
    },
    socialLinks: [{ icon: 'github', link: repository }],
    editLink: { pattern: `${repository}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Mavis Compiler is an experiment. This site moves with Jolt.',
    },
  },
})
