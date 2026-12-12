# Messenger

Abra **Studio** na caixa de entrada. A linha inteira é um único botão acessível. O histórico abre na última mensagem, escolhe um avatar incluído no app para cada autor e limita a largura do balão a 83% do espaço disponível. **Pinned** salta para a mesma mensagem sempre. **Compose** dá foco ao campo de texto, que cresce até quatro linhas. **Send** adiciona uma mensagem local e tira o foco.

**Earlier** usa `request()` no seu handler de clique para inserir mensagens mais antigas no início. Rode a API de exemplo em outro terminal para essa ação.

```sh
node examples/messenger/server.mjs
```

A partir de um checkout do repositório com build feito, gere um app desktop e rode-o.

```sh
node packages/compiler/dist/cli.js build examples/messenger/vue/Messenger.vue --target compose --platform desktop --app Messenger --out /tmp/mavis-chat
cd /tmp/mavis-chat/Messenger
./gradlew run
```

Use `examples/messenger/react/Messenger.tsx` ou `examples/messenger/dart/messenger.dart` no mesmo comando para trocar de frontend. Para HTTP local no Android, use o overlay de debug do exemplo Catalog e encaminhe `tcp:8788`. [Configuração da API local no Android](/pt/guide/http#run-the-catalog)

[Código Vue](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/messenger/vue/Messenger.vue) · [Código React](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/messenger/react/Messenger.tsx) · [Código Dart](https://github.com/rafaelaugustos/mavis-compiler/blob/main/examples/messenger/dart/messenger.dart)
