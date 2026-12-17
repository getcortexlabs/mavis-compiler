import { useData } from 'vitepress'
import { computed } from 'vue'
import type { Language, Part } from './excerpts'

const english = {
  prefix: '',
  hero: {
    packages: 'npm packages',
    write: 'Write it in Vue, React or Dart.',
    get: 'SwiftUI and Compose.',
    lede: 'Build for iOS, macOS, Android and desktop. You can also start with an existing NativeScript-Vue app and compile its pages to native Swift and Kotlin.',
    start: 'Quick start',
    example: 'The example app',
    options: 'Vue for iOS and Android',
  },
  stage: {
    title: 'The example app and what it is written from',
    hint: 'Open an expense, mark it paid, then go back.',
  },
  code: {
    part: 'Part of the screen',
    source: 'Source language',
    target: 'Generated target',
    parts: { bar: 'Bar', list: 'List', filter: 'Filter', form: 'Form', totals: 'Totals' } as Record<
      Part,
      string
    >,
    note(part: Part, source: Language): string {
      switch (part) {
        case 'bar':
          return 'The toolbar switches from Add to Close and Save while the form is open.'
        case 'list':
          return 'Each row opens the detail screen for its expense.'
        case 'filter':
          return 'The switch filters the list to expenses still to pay.'
        case 'form':
          return 'The form binds two fields to the expense name and amount.'
        case 'totals':
          return source === 'dart'
            ? 'fold() sums the amounts and fixed() formats both totals on glass.'
            : 'reduce() sums the amounts and toFixed() formats both totals on glass.'
      }
    },
  },
  pairs: {
    kicker: 'What becomes what',
    title: 'Vue state and views in SwiftUI.',
    text: 'A <code>ref</code> becomes <code>@State</code>, a <code>computed</code> a computed property, an interface a class, and the template <code>body</code>. The Compose backend reads the same component and emits Kotlin.',
    link: 'The whole table',
  },
  refusal: {
    kicker: 'Refusals instead of guesses',
    title: 'It stops where it is not sure.',
    text: 'Mavis Compiler translates a subset, and today that subset is small. Code outside it stops the build at its line, and an attribute it does not know is never dropped: a view that silently loses its letter spacing is a different view.',
    link: 'How a refusal reads',
    terminal: 'The two refusals that the build reports',
  },
  pipeline: {
    kicker: 'How it works',
    title: 'Sources and targets, kept apart.',
    text: "The TypeScript or Dart analyzer checks each component. A backend writes the target's code. Between them is one representation, as plain data, so a new source or a new target is one package and not a rewrite.",
    frontend: 'Frontend',
    representation: 'Representation',
    backend: 'Backend',
    holds: 'models, state, functions, a view tree',
    traits: ['plain data', 'a span on every node', 'versioned'],
    now: 'now',
    guide: 'Read the guide',
    status: 'What compiles today',
  },
  managed: 'Managed by',
}

const portuguese: typeof english = {
  prefix: '/pt',
  hero: {
    packages: 'pacotes no npm',
    write: 'Escreva em Vue, React ou Dart.',
    get: 'Rode em SwiftUI e Compose.',
    lede: 'Crie para iOS, macOS, Android e desktop. Você também pode partir de um app NativeScript-Vue existente e compilar suas páginas para Swift e Kotlin nativos.',
    start: 'Início rápido',
    example: 'O app de exemplo',
    options: 'Vue para iOS e Android',
  },
  stage: {
    title: 'O app de exemplo e o código de onde ele sai',
    hint: 'Abra uma despesa, marque como paga e volte.',
  },
  code: {
    part: 'Parte da tela',
    source: 'Linguagem de origem',
    target: 'Código gerado',
    parts: {
      bar: 'Barra',
      list: 'Lista',
      filter: 'Filtro',
      form: 'Formulário',
      totals: 'Totais',
    },
    note(part: Part, source: Language) {
      switch (part) {
        case 'bar':
          return 'A barra de ferramentas troca Add por Close e Save enquanto o formulário está aberto.'
        case 'list':
          return 'Cada linha abre a tela de detalhes da sua despesa.'
        case 'filter':
          return 'O switch filtra a lista para as despesas que faltam pagar.'
        case 'form':
          return 'O formulário liga dois campos ao nome e ao valor da despesa.'
        case 'totals':
          return source === 'dart'
            ? 'fold() soma os valores e fixed() formata os dois totais sobre o vidro.'
            : 'reduce() soma os valores e toFixed() formata os dois totais sobre o vidro.'
      }
    },
  },
  pairs: {
    kicker: 'O que vira o quê',
    title: 'Estado e views do Vue em SwiftUI.',
    text: 'Um <code>ref</code> vira <code>@State</code>, um <code>computed</code> vira uma propriedade computada, uma interface vira uma classe, e o template vira o <code>body</code>. O backend do Compose lê o mesmo componente e gera Kotlin.',
    link: 'A tabela completa',
  },
  refusal: {
    kicker: 'Recusas em vez de palpites',
    title: 'Ele para onde não tem certeza.',
    text: 'O Mavis Compiler traduz um subconjunto da linguagem, e hoje esse subconjunto é pequeno. Código fora dele para o build na própria linha, e um atributo desconhecido nunca é descartado: uma view que perde o espaçamento entre letras em silêncio é outra view.',
    link: 'Como ler uma recusa',
    terminal: 'As duas recusas que o build mostra',
  },
  pipeline: {
    kicker: 'Como funciona',
    title: 'Origens e destinos, separados.',
    text: 'O analisador do TypeScript ou do Dart confere cada componente. Um backend escreve o código do destino. Entre os dois há uma só representação, em dados simples, então uma nova origem ou um novo destino é um pacote, e não uma reescrita.',
    frontend: 'Frontend',
    representation: 'Representação',
    backend: 'Backend',
    holds: 'modelos, estado, funções, uma árvore de views',
    traits: ['dados simples', 'um span em cada nó', 'versionada'],
    now: 'hoje',
    guide: 'Leia o guia',
    status: 'O que compila hoje',
  },
  managed: 'Gerenciado pela',
}

/** The texts of the home page in the language of the page being read. */
export function useText() {
  const { localeIndex } = useData()
  return computed(() => (localeIndex.value === 'pt' ? portuguese : english))
}
