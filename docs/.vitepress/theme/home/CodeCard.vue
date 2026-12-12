<script setup lang="ts">
import { ref } from 'vue'
import { useMotion, pressable } from '../motion'
import CodePane from './CodePane.vue'
import { useText } from './text'
import {
  filenames,
  languages,
  source,
  targets,
  written,
  type Language,
  type Part,
  type Target,
} from './excerpts'

const part = defineModel<Part>({ required: true })
const text = useText()
const language = ref<Language>('vue')
const target = ref<Target>('swift')
const motion = useMotion()
const vPress = pressable(motion)
</script>

<template>
  <div class="code-card">
    <div class="code-tabs" role="group" :aria-label="text.code.part">
      <button
        v-for="(label, name) in text.code.parts"
        :key="name"
        v-press="0.94"
        type="button"
        :aria-pressed="part === name"
        @click="part = name"
      >
        {{ label }}
      </button>
    </div>
    <p class="code-note">{{ text.code.note(part, language) }}</p>
    <div class="code-body">
      <CodePane
        v-memo="[part, language]"
        :file="filenames[language]"
        :syntax="language"
        :excerpt="source[language][part]"
      >
        <div class="code-switch" role="group" :aria-label="text.code.source">
          <button
            v-for="(label, name) in languages"
            :key="name"
            type="button"
            :aria-pressed="language === name"
            @click="language = name"
          >
            {{ label }}
          </button>
        </div>
      </CodePane>
      <CodePane
        :file="filenames[target]"
        :syntax="target"
        :excerpt="written[language][target][part]"
      >
        <div class="code-switch" role="group" :aria-label="text.code.target">
          <button
            v-for="(label, name) in targets"
            :key="name"
            type="button"
            :aria-pressed="target === name"
            @click="target = name"
          >
            {{ label }}
          </button>
        </div>
      </CodePane>
    </div>
  </div>
</template>
