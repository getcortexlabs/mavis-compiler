# Comportamento de cada plataforma

O mesmo modelo de componentes e eventos roda nos dois backends nativos. O host determina como tipografia, inputs, barras de ferramentas e superfícies aparecem:

- O SwiftUI usa controles da Apple e símbolos do sistema. No macOS, as ações aparecem na barra de ferramentas da janela. O Compose usa controles do Foundation, vetores portáteis e uma barra de ferramentas dentro do conteúdo.
- O texto usa fontes e métricas nativas. As linhas podem quebrar em larguras diferentes.
- O SwiftUI usa glass e material nativos quando disponíveis. O Compose desenha uma alternativa translúcida com forma.
- `Scroll` contém um único filho, normalmente um `Column` ou `Row`, e precisa de uma extensão conhecida ao longo do seu eixo de rolagem. Uma repetição dentro desse `Column` ou `Row` cria todas as linhas de antemão: um `ForEach` em um `VStack`, ou um `Column` em uma caixa `verticalScroll`. Uma [`List`](/pt/guide/list-position) cria apenas as linhas perto da área visível: uma `List` ou `LazyVStack` do SwiftUI, e um `LazyColumn` do Compose.
- As imagens decodificadas ficam em um cache na memória durante todo o app. Os alvos da Apple usam `NSCache`, que o sistema esvazia quando a memória acaba. O Compose limita o cache a um oitavo do heap e descarta primeiro as imagens usadas há mais tempo. [Imagens](/pt/guide/images#decoding-and-caching)
