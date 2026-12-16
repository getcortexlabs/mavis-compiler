<script setup lang="ts">
import { ref } from 'nativescript-vue'
const tab = ref('explore')
</script>

<template>
  <RouterTabs
    v-model:selected="tab"
    :rail="600"
    labelVisibility="labeled"
    tabBackgroundColor="#ffffff"
    tabTextColor="#58576b"
    selectedTabTextColor="#7035ce"
  >
    <RouterTab
      name="explore"
      title="Explore"
      icon="magnifyingglass"
      androidIcon="sys://ic_menu_search"
    >
      <RouterView name="explore" initial="/" backToRootOnReselect />
    </RouterTab>
    <RouterTab
      name="saved"
      title="Saved"
      icon="heart"
      androidIcon="sys://btn_star_big_off"
      :badge="2"
    >
      <RouterView name="saved" initial="/saved" backToRootOnReselect />
    </RouterTab>
  </RouterTabs>
</template>
