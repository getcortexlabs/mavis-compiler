# Formulários e validação

Coloque `Form` dentro de uma tela. Agrupe campos e ações com filhos `Section` diretos. Cada seção tem um `title` em string e pode conter campos, texto, botões ou condições. Os destinos Apple geram `Form` e `Section` do SwiftUI. O Compose usa um layout rolável, títulos acessíveis e campos Material.

::: code-group

```vue [Vue]
<Form>
  <Section title="Account">
    <Input v-model="email" keyboard="email" placeholder="Email" :error="emailError" />
    <Input v-model="password" secure placeholder="Password" submit-label="send" @submit="save" />
    <Button :disabled="saving" @click="save">Save</Button>
  </Section>
</Form>
```

```tsx [React]
<Form>
  <Section title="Account">
    <Input
      value={email}
      onChange={setEmail}
      keyboard="email"
      placeholder="Email"
      error={emailError}
    />
    <Input
      value={password}
      onChange={setPassword}
      secure
      placeholder="Password"
      submitLabel="send"
      onSubmit={save}
    />
    <Button disabled={saving} onClick={save}>
      Save
    </Button>
  </Section>
</Form>
```

```dart [Dart]
Form(children: [
  Section(title: 'Account', children: [
    Input(value: email, onChange: (value) => email = value,
        keyboard: 'email', placeholder: 'Email', error: emailError),
    Input(value: password, onChange: (value) => password = value,
        secure: true, placeholder: 'Password', submitLabel: 'send', onSubmit: save),
    Button('Save', disabled: saving, onClick: save),
  ]),
])
```

:::

## Input {#input}

| Opção                                     | Comportamento                                                                                                                                                   |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `value` e `onChange`, ou `v-model` do Vue | O valor editável de uma linha é sempre uma string.                                                                                                              |
| `placeholder`                             | O texto de sugestão do campo.                                                                                                                                   |
| `secure`                                  | Mascara o texto digitado com um controle de senha nativo ou uma transformação de senha.                                                                         |
| `keyboard`                                | `text`, `email`, `number` ou `decimal` pede o layout de entrada para celular. O desktop usa o teclado conectado. Valide o texto antes de convertê-lo em número. |
| `submitLabel`                             | `done`, `go`, `next`, `search` ou `send` para a ação do teclado virtual, onde a plataforma oferece uma.                                                         |
| `onSubmit` ou `@submit` do Vue            | Executa o handler para o Return ou a ação do IME. Inclua um botão de envio visível para teclados sem Return.                                                    |
| `error`                                   | Uma string não vazia mostra uma mensagem de validação específica do campo. Uma string vazia a limpa.                                                            |

Para um erro de validação do servidor, encaminhe o callback `fieldError(field, message)` para o estado de erro do campo correspondente. Em `start`, limpe as mensagens anteriores. Deixe as edições no lugar depois de um salvamento que falhou, e feche ou atualize a tela apenas em `success`. [Requisições HTTP e erros de campo](/pt/guide/http)

## Progress {#progress}

Use `Progress` para uma operação de duração desconhecida. O `label` opcional, em string, dá nome à atividade. Combine-o com a mesma flag de carregamento que você limpa em caso de sucesso ou de erro.

::: code-group

```vue [Vue]
<Progress v-if="loading" label="Loading books" />
```

```tsx [React]
{
  loading && <Progress label="Loading books" />
}
```

```dart [Dart]
if (loading) Progress(label: 'Loading books')
```

:::
