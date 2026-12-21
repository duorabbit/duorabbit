<script setup lang="ts">
import AppBrand from './AppBrand.vue'
import SetupArt from './SetupArt.vue'
import SetupSteps from './SetupSteps.vue'
defineProps<{ step?: 'account' | 'project' | undefined }>()
</script>
<template>
  <div :class="{ split: step }">
    <aside v-if="step">
      <div class="w-full"><AppBrand large /><SetupArt /></div>
    </aside>
    <article>
      <template v-if="step">
        <AppBrand class="mobile" />
        <SetupSteps :step="step" />
      </template>
      <slot />
    </article>
  </div>
</template>
<style scoped>
.split {
  display: grid;
  grid-template-columns: 46% minmax(0, 1fr);
  min-height: 100svh;
}
aside {
  background: var(--mast);
}
aside > div {
  display: grid;
  align-content: center;
  min-height: 100svh;
  padding: 40px 20px;
}
.split article {
  width: min(100%, 446px);
  margin-inline: auto;
  padding: max(64px, 50svh - 300px) 24px 64px;
}
@media (min-width: 661px) {
  .mobile {
    display: none;
  }
}
@media (max-width: 660px) {
  .split {
    display: block;
  }
  aside {
    display: none;
  }
  .split article {
    padding: max(30px, env(safe-area-inset-top)) 21px 64px;
  }
  .mobile {
    margin-bottom: 32px;
  }
}
</style>
