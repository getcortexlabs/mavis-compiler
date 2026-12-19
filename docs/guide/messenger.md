# Messenger

Open **Studio** from the inbox. The whole row is one accessible button. The history opens at the latest message, selects a bundled avatar for each author and limits bubble width to 83% of the available space. **Pinned** jumps to the same message each time. **Compose** focuses the input, which grows to four lines. **Send** adds a local message and clears focus.

**Earlier** uses `request()` from its click handler to prepend older messages. Run the example API in a separate terminal for this action.

```sh
node examples/messenger/server.mjs
```

From a built repository checkout, generate a desktop app and run it.

```sh
node packages/compiler/dist/cli.js build examples/messenger/vue/Messenger.vue --target compose --platform desktop --app Messenger --out /tmp/mavis-chat
cd /tmp/mavis-chat/Messenger
./gradlew run
```

Use `examples/messenger/react/Messenger.tsx` or `examples/messenger/dart/messenger.dart` in the same command to switch frontend. For Android local HTTP, use the Catalog example's debug overlay and forward `tcp:8788`. [Local Android API setup](/guide/http#run-the-catalog)

[Vue source](https://github.com/getcortexlabs/mavis-compiler/blob/main/examples/messenger/vue/Messenger.vue) · [React source](https://github.com/getcortexlabs/mavis-compiler/blob/main/examples/messenger/react/Messenger.tsx) · [Dart source](https://github.com/getcortexlabs/mavis-compiler/blob/main/examples/messenger/dart/messenger.dart)
