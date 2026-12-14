<template>
  <Stack class="page">
    <Text text="Title" class="muted" />
  </Stack>
</template>

<style scoped>
.page {
  padding: 16;
  border-style: dashed;
  color: #333 !important;
}
.page > Text,
Text:highlighted,
#title {
  color: red;
}
@media (min-width: 600) {
  .page {
    padding: 32;
  }
}
.muted {
  opacity: half;
  font-size: 1.5em;
  white-space: pre;
  margin: 1 2 3 4 5;
  .nested {
    color: blue;
  }
}
</style>
