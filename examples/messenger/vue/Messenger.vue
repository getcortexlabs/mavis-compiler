<script setup lang="ts">
import { ref } from 'vue'
import { request } from '@getcortexlabs/mavis-compiler/http'
interface Message {
  id: string
  text: string
  avatar: string
}
const path = ref<string[]>([])
const messages = ref<Message[]>([
  { id: '1', text: 'Morning!', avatar: '../assets/mara.png' },
  { id: '2', text: 'Did the parcel arrive?', avatar: '../assets/jules.png' },
  { id: '3', text: 'Yes, I left it at the studio.', avatar: '../assets/mara.png' },
  { id: '4', text: 'Thanks. I will pick it up after lunch.', avatar: '../assets/jules.png' },
  { id: '5', text: 'See you there.', avatar: '../assets/mara.png' },
  { id: '6', text: 'The side door is open.', avatar: '../assets/jules.png' },
  { id: '7', text: 'Perfect.', avatar: '../assets/mara.png' },
  { id: '8', text: 'On my way.', avatar: '../assets/jules.png' },
])
const draft = ref('')
const focused = ref(false)
const revision = ref(0)
const sequence = ref(0)
const loaded = ref(false)
const error = ref('')
function loadEarlier() {
  request<Message[]>('http://localhost:8788/history', {
    onData: (older) => {
      messages.value = [...older, ...messages.value]
      loaded.value = true
    },
    onStart: () => {
      error.value = ''
    },
    onError: (message) => {
      error.value = message
    },
  })
}
function send() {
  sequence.value++
  const message: Message = {
    id: 'out-' + sequence.value,
    text: draft.value,
    avatar: '../assets/jules.png',
  }
  messages.value.push(message)
  draft.value = ''
  focused.value = false
}
</script>
<template>
  <Navigation v-model="path">
    <Screen
      ><Toolbar title="Inbox" />
      <Pressable
        accessibility-label="Open Studio chat"
        vertical-alignment="top"
        padding="12"
        @click="path.push('Studio')"
      >
        <Row
          ><Image src="../assets/mara.png" width="40" height="40" /><Column padding-left="12"
            ><Text>Studio</Text><Text>Open conversation</Text></Column
          ></Row
        >
      </Pressable>
    </Screen>
    <Screen v-for="room in path" :key="room"
      ><Toolbar :title="room">
        <Action text="Earlier" :disabled="loaded" @click="loadEarlier" />
        <Action text="Pinned" @click="revision++" />
      </Toolbar>
      <Grid rows="*,auto,auto">
        <List
          row="0"
          initial-anchor="end"
          follow-end
          :scroll-to="revision > 0 ? '3' : ''"
          scroll-align="center"
          :scroll-trigger="revision"
        >
          <Row v-for="item in messages" :key="item.id" padding="8">
            <Image
              :src="item.avatar"
              :assets="['../assets/mara.png', '../assets/jules.png']"
              width="32"
              height="32"
            />
            <Text class="bubble" text-wrap="true">{{ item.text }}</Text>
          </Row>
        </List>
        <TextArea
          row="1"
          v-model="draft"
          :focused="focused"
          @focus="focused = true"
          @blur="focused = false"
          min-lines="1"
          max-lines="4"
          placeholder="Message"
        />
        <Column row="2"
          ><Text v-if="error.length > 0">{{ error }}</Text
          ><Row>
            <Button text="Compose" @click="focused = true" /><Button
              text="Send"
              :disabled="draft.trim().length === 0"
              @click="send"
            /> </Row
        ></Column> </Grid
    ></Screen>
  </Navigation>
</template>
<style scoped>
.bubble {
  max-width: 83%;
  margin-left: 6;
  padding: 8;
  background-color: #deefe9;
  border-radius: 9;
}
</style>
