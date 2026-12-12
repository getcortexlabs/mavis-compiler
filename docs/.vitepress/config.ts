import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitepress'
import { withStatus } from './navigation-status'

const repository = 'https://github.com/rafaelaugustos/mavis-compiler'
const { version } = JSON.parse(
  readFileSync(new URL('../../packages/compiler/package.json', import.meta.url), 'utf8'),
) as { version: string }
const description =
  'Compile Vue, React and Dart components to SwiftUI for Apple and Compose for Android and desktop.'

export default defineConfig({
  title: 'Mavis Compiler',
  description,
  lang: 'en',
  cleanUrls: true,
  lastUpdated: true,
  head: [
    ['link', { rel: 'icon', type: 'image/png', sizes: '64x64', href: '/favicon.png' }],
    ['link', { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' }],
    ['meta', { name: 'theme-color', content: '#f2c55c' }],
    ['meta', { property: 'og:title', content: 'Mavis Compiler' }],
    ['meta', { property: 'og:description', content: description }],
  ],
  markdown: {
    theme: { light: 'github-light', dark: 'github-dark' },
  },
  themeConfig: {
    logo: { src: '/logo.webp', alt: '' },
    nav: [
      { text: 'Guide', link: '/guide/', activeMatch: '^/guide/(?!status|example)' },
      { text: 'Example', link: '/guide/example' },
      { text: 'Status', link: '/guide/status' },
      { text: 'Architecture', link: '/architecture' },
      {
        text: `v${version}`,
        items: [
          { text: 'Release notes', link: `${repository}/releases/tag/v${version}` },
          { text: 'npm', link: 'https://www.npmjs.com/package/@rafaelaugusto/mavis-compiler' },
          { text: 'All releases', link: `${repository}/releases` },
        ],
      },
    ],
    sidebar: withStatus([
      {
        text: 'Start',
        items: [
          { text: 'What Mavis Compiler is', link: '/guide/' },
          { text: 'Quick start', link: '/guide/quick-start' },
          { text: 'Editor support', link: '/guide/editor' },
          { text: 'Native app projects', link: '/guide/app' },
          { text: 'UI flows', link: '/guide/flows' },
          { text: 'Logs and crashes', link: '/guide/logs' },
          { text: 'Previews and reloads', link: '/guide/previews' },
          { text: 'Releasing to the stores', link: '/guide/release' },
          { text: 'Project layout', link: '/guide/project-layout' },
          { text: 'Jetpack Compose and Desktop', link: '/guide/compose' },
          { text: 'The example app', link: '/guide/example' },
          { text: 'Reading list example', link: '/guide/reading-list' },
          { text: 'Messenger example', link: '/guide/messenger' },
          { text: 'Relay benchmark', link: '/guide/relay' },
          { text: 'Library example', link: '/guide/library' },
        ],
      },
      {
        text: 'Writing components',
        items: [
          { text: 'Writing components in Dart', link: '/guide/dart' },
          { text: 'Writing components in React', link: '/guide/react' },
          { text: 'Native components', link: '/guide/native-components' },
          { text: 'Native code', link: '/guide/native-code' },
          { text: 'Device APIs', link: '/guide/native-apis' },
          { text: 'HTTP and typed JSON', link: '/guide/http' },
          { text: 'Forms and validation', link: '/guide/forms' },
          { text: 'Storage', link: '/guide/storage' },
          { text: 'Links that open the app', link: '/guide/links' },
          { text: 'Push notifications', link: '/guide/push' },
          { text: 'Views and state', link: '/guide/views' },
          { text: 'Conditions and lists', link: '/guide/conditions-and-lists' },
          { text: 'Transitions', link: '/guide/transitions' },
          { text: 'Objects and functions', link: '/guide/objects-and-functions' },
          { text: 'Values that may be missing', link: '/guide/optionals' },
          { text: 'Async functions and errors', link: '/guide/async-and-errors' },
          { text: 'Values shared between screens', link: '/guide/stores' },
          { text: 'Composables and hooks', link: '/guide/composables-and-hooks' },
          { text: 'Variables and arrays', link: '/guide/variables-and-arrays' },
          { text: 'Records', link: '/guide/records' },
          { text: 'Dates and times', link: '/guide/dates-and-times' },
          { text: 'Components', link: '/guide/components' },
          { text: 'Inputs and disabled actions', link: '/guide/inputs' },
          { text: 'Tabs and navigation', link: '/guide/tabs' },
          { text: 'Screen search', link: '/guide/search' },
          { text: 'DatePicker', link: '/guide/dates' },
          { text: 'Sliders, menus, web, video, maps', link: '/guide/controls' },
          { text: 'Pressable', link: '/guide/pressable' },
          { text: 'List position and anchors', link: '/guide/list-position' },
          { text: 'Swipe, hold, reorder and load more', link: '/guide/list-actions' },
          { text: 'Images', link: '/guide/images' },
          { text: 'Computed, watchers, effects', link: '/guide/reactivity' },
          { text: 'Timers and lifecycle', link: '/guide/timers' },
        ],
      },
      {
        text: 'Looking native',
        items: [
          { text: 'Layout and style', link: '/guide/layout-and-style' },
          { text: 'Adaptive layouts', link: '/guide/adaptive-layouts' },
          { text: 'Themes and dark mode', link: '/guide/themes' },
          { text: 'Translations', link: '/guide/translations' },
          { text: 'Photos and uploads', link: '/guide/photos' },
          { text: 'WebSockets', link: '/guide/sockets' },
          { text: 'Local notifications', link: '/guide/notifications' },
          { text: 'Background refresh', link: '/guide/background' },
          { text: 'Sign in', link: '/guide/sign-in' },
          { text: 'Crash reports', link: '/guide/sentry' },
          { text: 'In-app purchases', link: '/guide/purchases' },
          { text: 'Screens and bars', link: '/guide/screens' },
          { text: 'Liquid Glass', link: '/guide/glass' },
        ],
      },
      {
        text: 'What to expect',
        items: [
          { text: 'Type checking', link: '/guide/type-checking' },
          { text: 'Refusals', link: '/guide/refusals' },
          { text: 'Numbers', link: '/guide/numbers' },
          { text: 'Strings and numbers', link: '/guide/strings-and-numbers' },
          { text: 'Platform behaviour', link: '/guide/differences' },
          { text: 'Status and limits', link: '/guide/status' },
        ],
      },
      {
        text: 'Inside',
        items: [
          { text: 'How it works', link: '/guide/how-it-works' },
          { text: 'Architecture', link: '/architecture' },
          { text: 'Development', link: '/guide/development' },
        ],
      },
    ]),
    outline: { level: [2, 3] },
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: repository }],
    editLink: { pattern: `${repository}/edit/main/docs/:path`, text: 'Edit this page on GitHub' },
    footer: {
      message: 'Released under the MIT License.',
      copyright: 'Mavis Compiler is an experiment. This site moves with Jolt.',
    },
  },
})
