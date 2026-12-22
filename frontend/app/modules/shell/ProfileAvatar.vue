<script setup lang="ts">
const props = defineProps<{ email: string }>()
const hue = computed(() =>
  Array.from(props.email).reduce((value, char) => (value * 31 + char.charCodeAt(0)) % 360, 0),
)
</script>
<template>
  <span aria-hidden="true" :style="{ background: 'hsl(' + hue + ' 48% 35%)' }">{{
    email.slice(0, 1).toUpperCase()
  }}</span>
</template>
<style scoped>
span {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  flex: none;
  border-radius: 50%;
  color: white;
  font-weight: 600;
}
</style>
