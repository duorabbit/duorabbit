<script setup lang="ts">
import AppBrand from './AppBrand.vue'
import SetupArt from './SetupArt.vue'
import SetupSteps from './SetupSteps.vue'
import { setupTransition } from './setupTransition'
const props = defineProps<{
  installed?: boolean
  step?: 'account' | 'project' | 'installation' | undefined
}>()
const bridge = inject(setupTransition, undefined)
const layout = useTemplateRef<HTMLElement>('layout')
const panel = useTemplateRef<HTMLElement>('panel')
const previous = useTemplateRef<HTMLElement>('previous')
const entering = ref(false)
onBeforeUnmount(() => {
  if (props.step !== 'account' || !bridge?.value || !layout.value) return
  // Only the verification screen may survive the session change.
  if (layout.value.querySelector('input')) return
  bridge.value.replaceChildren(layout.value.cloneNode(true))
})
onMounted(async () => {
  if (props.step !== 'project' || !bridge?.value) return
  const account = bridge.value.querySelector('.setup-panel')
  bridge.value.replaceChildren()
  if (!account) return
  entering.value = true
  await nextTick()
  previous.value?.append(account)
  const animations = panel.value?.getAnimations() ?? []
  await Promise.allSettled(animations.map((animation) => animation.finished))
  entering.value = false
})
</script>
<template>
  <div ref="layout" :class="{ split: step }">
    <aside v-if="step">
      <div class="w-full"><AppBrand large /><SetupArt /></div>
    </aside>
    <article :class="{ installation: step === 'installation' }">
      <template v-if="step">
        <AppBrand class="mobile" />
        <SetupSteps :installed="installed" :step="step" :entering="entering" />
      </template>
      <div class="relative">
        <div v-if="entering" ref="previous" inert class="previous" />
        <div ref="panel" class="setup-panel" :class="{ incoming: entering }"><slot /></div>
      </div>
    </article>
  </div>
</template>
<style scoped>
.previous {
  position: absolute;
  inset: 0;
  opacity: 0;
  animation:
    fade 145ms ease,
    leave 160ms ease-in;
}
.incoming {
  animation:
    reveal 260ms 145ms ease backwards,
    arrive 340ms 145ms cubic-bezier(0.2, 0.8, 0.2, 1) backwards;
}
@keyframes fade {
  from {
    opacity: 1;
  }
}
@keyframes leave {
  to {
    transform: translateX(-14px);
  }
}
@keyframes reveal {
  from {
    opacity: 0;
  }
}
@keyframes arrive {
  from {
    transform: translateX(18px);
  }
}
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
.split article.installation {
  width: min(100%, 530px);
  padding-top: 64px;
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
  .split article,
  .split article.installation {
    padding: max(30px, env(safe-area-inset-top)) 21px 64px;
  }
  .mobile {
    margin-bottom: 32px;
  }
}
</style>
