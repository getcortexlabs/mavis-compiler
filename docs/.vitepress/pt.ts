import type { DefaultTheme, LocaleConfig } from 'vitepress'
import { withStatus } from './navigation-status'

const sections: Record<string, string> = {
  'Getting started': 'Primeiros passos',
  'Screens and views': 'Telas e views',
  Navigation: 'Navegação',
  'Controls and lists': 'Controles e listas',
  'State and logic': 'Estado e lógica',
  'The language': 'A linguagem',
  'Data and network': 'Dados e rede',
  'Device and services': 'Dispositivo e serviços',
  'Run and ship': 'Rodar e publicar',
  Examples: 'Exemplos',
  Reference: 'Referência',
}

const pages: Record<string, string> = {
  '/guide/': 'O que é o Mavis Compiler',
  '/guide/quick-start': 'Início rápido',
  '/guide/project-layout': 'Estrutura do projeto',
  '/guide/editor': 'Suporte no editor',
  '/guide/react': 'Escrevendo em React',
  '/guide/dart': 'Escrevendo em Dart',
  '/guide/nativescript': 'Compilando NativeScript',
  '/guide/react-native': 'Compilando React Native',
  '/guide/views': 'Views e estado',
  '/guide/components': 'Componentes',
  '/guide/conditions-and-lists': 'Condições e listas',
  '/guide/layout-and-style': 'Layout e estilo',
  '/guide/themes': 'Temas e modo escuro',
  '/guide/adaptive-layouts': 'Layouts adaptáveis',
  '/guide/transitions': 'Transições',
  '/guide/images': 'Imagens',
  '/guide/glass': 'Liquid Glass',
  '/guide/accessibility': 'Acessibilidade',
  '/guide/screens': 'Telas e barras',
  '/guide/tabs': 'Abas',
  '/guide/search': 'Busca',
  '/guide/links': 'Links que abrem o app',
  '/guide/native-components': 'Componentes nativos',
  '/guide/inputs': 'Campos e ações desabilitadas',
  '/guide/forms': 'Formulários e validação',
  '/guide/dates': 'Seletor de data',
  '/guide/controls': 'Sliders, menus, web, vídeo, mapas',
  '/guide/pressable': 'Pressable',
  '/guide/list-position': 'Posição da lista e âncoras',
  '/guide/list-actions': 'Deslizar, segurar, reordenar, carregar mais',
  '/guide/reactivity': 'Computados, watchers, efeitos',
  '/guide/stores': 'Valores compartilhados entre telas',
  '/guide/composables-and-hooks': 'Composables e hooks',
  '/guide/timers': 'Timers e ciclo de vida',
  '/guide/async-and-errors': 'Funções async e erros',
  '/guide/variables-and-arrays': 'Variáveis e arrays',
  '/guide/objects-and-functions': 'Objetos e funções',
  '/guide/optionals': 'Valores que podem faltar',
  '/guide/records': 'Records',
  '/guide/strings-and-numbers': 'Textos e números',
  '/guide/numbers': 'Números',
  '/guide/dates-and-times': 'Datas e horas',
  '/guide/http': 'HTTP e JSON tipado',
  '/guide/sockets': 'WebSockets',
  '/guide/storage': 'Armazenamento',
  '/guide/translations': 'Traduções',
  '/guide/native-apis': 'APIs do dispositivo',
  '/guide/photos': 'Fotos e uploads',
  '/guide/notifications': 'Notificações locais',
  '/guide/push': 'Notificações push',
  '/guide/background': 'Atualização em segundo plano',
  '/guide/sign-in': 'Login',
  '/guide/purchases': 'Compras no app',
  '/guide/sentry': 'Relatórios de falhas',
  '/guide/native-code': 'Código nativo',
  '/guide/app': 'Projetos de app nativo',
  '/guide/compose': 'Compose para Android e desktop',
  '/guide/previews': 'Previews e recargas',
  '/guide/logs': 'Logs e falhas',
  '/guide/flows': 'Fluxos de UI',
  '/guide/release': 'Publicando nas lojas',
  '/guide/example': 'Expenses',
  '/guide/reading-list': 'Lista de leitura',
  '/guide/messenger': 'Messenger',
  '/guide/library': 'Biblioteca',
  '/guide/relay': 'Benchmark Relay',
  '/guide/status': 'Status e limites',
  '/guide/type-checking': 'Checagem de tipos',
  '/guide/refusals': 'Recusas',
  '/guide/differences': 'Comportamento de cada plataforma',
  '/guide/how-it-works': 'Como funciona',
  '/architecture': 'Arquitetura',
  '/guide/development': 'Desenvolvimento',
}

/** The same sidebar, its texts in Portuguese and its links under /pt. */
function translated(items: DefaultTheme.SidebarItem[]): DefaultTheme.SidebarItem[] {
  return items.map((item) => {
    const text = item.link ? pages[item.link] : sections[item.text ?? '']
    if (text === undefined) throw new Error(`No Portuguese name for ${item.link ?? item.text}`)
    return {
      ...item,
      text,
      ...(item.link && { link: `/pt${item.link}` }),
      ...(item.items && { items: translated(item.items) }),
    }
  })
}

export function portuguese(english: {
  sidebar: DefaultTheme.SidebarItem[]
  releases: DefaultTheme.NavItemWithChildren
  repository: string
  examples: string
  notGuide: string
}): LocaleConfig<DefaultTheme.Config>[string] {
  const { repository, examples, notGuide } = english
  return {
    label: 'Português (Brasil)',
    lang: 'pt-BR',
    link: '/pt/',
    description:
      'Compile componentes Vue, NativeScript-Vue, React, React Native e Dart para SwiftUI na Apple e Compose no Android e no desktop.',
    themeConfig: {
      nav: [
        { text: 'Guia', link: '/pt/guide/', activeMatch: `^/pt/guide/(?!${notGuide})` },
        { text: 'Exemplos', link: '/pt/guide/example', activeMatch: `^/pt/guide/(${examples})` },
        { text: 'Status', link: '/pt/guide/status' },
        {
          ...english.releases,
          items: [
            { text: 'Notas da versão', link: english.releases.items[0]!.link! },
            { text: 'npm', link: english.releases.items[1]!.link! },
            { text: 'Todas as versões', link: english.releases.items[2]!.link! },
          ],
        },
      ],
      sidebar: withStatus(translated(english.sidebar), 'pt'),
      outline: { level: [2, 3], label: 'Nesta página' },
      docFooter: { prev: 'Anterior', next: 'Próxima' },
      lastUpdated: { text: 'Atualizado em' },
      editLink: {
        pattern: `${repository}/edit/main/docs/:path`,
        text: 'Editar esta página no GitHub',
      },
      darkModeSwitchLabel: 'Aparência',
      lightModeSwitchTitle: 'Mudar para o tema claro',
      darkModeSwitchTitle: 'Mudar para o tema escuro',
      sidebarMenuLabel: 'Menu',
      returnToTopLabel: 'Voltar ao topo',
      langMenuLabel: 'Mudar o idioma',
      notFound: {
        title: 'PÁGINA NÃO ENCONTRADA',
        quote: 'O endereço pode estar errado, ou a página mudou de lugar.',
        linkLabel: 'Ir para o início',
        linkText: 'Voltar ao início',
      },
      footer: {
        message: 'Distribuído sob a licença MIT.',
        copyright: 'O Mavis Compiler é um experimento. Este site se move com Jolt.',
      },
    },
  }
}
