<script setup lang="ts">
import copy from './catalog.en.json'
import { ProfileButton } from '~/modules/shell'
import { themes, ThemeOptions } from '~/modules/settings'
import { AppToast, AppBrand, AppButton, AppField, AppDialog, AppTooltip } from '~/shared/ui'
import SetupSteps from '~/shared/ui/SetupSteps.vue'
import { t, formatNumber } from '~/shared/i18n'

const buttonVariants = ['primary', 'secondary', 'danger'] as const
const tokens = [
  '--canvas',
  '--menu',
  '--surface',
  '--text',
  '--accent',
  '--on-accent',
  '--muted',
  '--line',
  '--field',
  '--selection',
  '--warning',
  '--success',
  '--series-primary',
  '--series-secondary',
  '--error',
  '--focus',
  '--mast',
]
const sample = 'mira@example.test'
const email = ref(sample)
const profile = ref(false)
const drawer = ref(false)
const variant = ref<keyof typeof copy.notifications>('success')
const notice = ref(false)
const motion = ref(0)
const alternate = ref(false)
const trigger = useTemplateRef<HTMLElement>('trigger')
function dismiss() {
  notice.value = false
  trigger.value?.querySelector('button')?.focus()
}
</script>
<template>
  <main>
    <header>
      <AppBrand />
      <h1>{{ copy.title }}</h1>
      <p>{{ copy.intro }}</p>
    </header>
    <section>
      <h2>{{ copy.tokens }}</h2>
      <ul>
        <li v-for="token in tokens" :key="token">
          <i :style="{ background: 'var(' + token + ')' }" />
          <code>{{ token }}</code>
        </li>
      </ul>
    </section>
    <section>
      <h2>{{ copy.type }}</h2>
      <strong>{{ copy.sample }}</strong>
      <span class="text-metric font-semibold tabular-nums">{{ formatNumber(24863) }}</span>
      <span class="text-caption">{{ copy.caption }}</span>
      <span class="text-xs text-(--muted)">{{ copy.hint }}</span>
      <p>{{ t('common.product') }}</p>
      <code>{{ email }}</code>
    </section>
    <section>
      <h2>{{ copy.forms }}</h2>
      <SetupSteps step="project" />
      <AppField v-model="email" :label="t('common.email')" type="email" autocomplete="off" />
      <AppField type="password" :label="t('common.password')" disabled />
      <AppField :label="t('common.domain')" :error="t('errors.domain')" />
      <AppField
        :label="t('common.description')"
        type="textarea"
        :hint="t('common.descriptionHint')"
      />

      <AppField type="select" :label="t('settings.theme')">
        <option v-for="theme in themes" :key="theme">{{ t(`settings.${theme}`) }}</option>
      </AppField>
    </section>
    <section>
      <h2>{{ copy.menu }}</h2>
      <ThemeOptions />
      <ProfileButton :compact="false" :email="email || sample" @click="profile = true" />
      <AppDialog v-model="profile" :title="t('shell.profile')">
        <h2>{{ t('shell.profile') }}</h2>
        <p>{{ email || sample }}</p>
        <AppButton @click="profile = false">{{ t('settings.close') }}</AppButton>
      </AppDialog>
      <AppButton variant="secondary" @click="drawer = true">{{ copy.drawer }}</AppButton>
      <AppDialog v-model="drawer" drawer :title="t('shell.navigation')">
        <AppBrand />
        <AppButton @click="drawer = false">{{ t('settings.close') }}</AppButton>
      </AppDialog>
    </section>
    <section>
      <h2>{{ copy.actions }}</h2>
      <div v-for="kind in buttonVariants" :key="kind" inert class="grid grid-cols-2 gap-3">
        <AppButton
          v-for="(label, state) in copy.states"
          :key="state"
          :variant="kind"
          :class="'preview-' + state"
          >{{ label }}</AppButton
        >
        <AppButton :variant="kind" busy>{{ t('common.loading') }}</AppButton>
        <AppButton :variant="kind" disabled>{{ copy.disabled }}</AppButton>
      </div>
      <label
        >{{ copy.notificationType
        }}<select v-model="variant" class="ml-2 min-h-11 inset-field px-2">
          <option v-for="(notification, key) in copy.notifications" :key="key" :value="key">
            {{ notification.label }}
          </option>
        </select></label
      >
      <div ref="trigger">
        <AppTooltip :label="copy.tip">
          <AppButton @click="notice = true">{{ copy.notify }}</AppButton>
        </AppTooltip>
      </div>
      <AppToast
        v-if="notice"
        :key="variant"
        :variant="variant"
        :message="copy.notifications[variant].message"
        @close="dismiss"
      />
      <AppButton disabled>{{ t('common.retry') }}</AppButton>
    </section>
    <section>
      <h2>{{ copy.motion }}</h2>
      <AppButton busy>{{ t('common.loading') }}</AppButton>
      <div :key="motion" class="bar"></div>
      <AppButton variant="ghost" @click="motion++">{{ copy.replay }}</AppButton>
    </section>
    <section :class="{ alternate }">
      <h2>{{ copy.experiment }}</h2>
      <strong>{{ copy.preview }}</strong>
      <AppButton @click="alternate = !alternate">{{
        alternate ? copy.reset : copy.alternate
      }}</AppButton>
    </section>
  </main>
</template>
<style scoped>
main {
  background: var(--canvas);
  padding-inline: max(16px, (100% - 888px) / 2);
  padding-block: 24px;
  display: grid;
  gap: 16px;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
}
header {
  grid-column: 1/-1;
  padding-bottom: 12px;
}
h1 {
  margin: 24px 0 8px;
}
header p,
code {
  color: var(--muted);
}
section {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-content: start;
  gap: 16px;
  padding: 16px;
  background: var(--surface);
  box-shadow: var(--panel-shadow);
  border-radius: var(--radius-xl);
  border: 1px solid var(--line);
}
ul {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(144px, 1fr));
  gap: 12px;
}
i {
  display: block;
  height: 32px;
  border: 1px solid var(--line);
  border-radius: var(--radius-lg);
}
strong {
  font-size: 18px;
  line-height: 24px;
  letter-spacing: -0.04em;
}
.bar {
  height: 6px;
  background: var(--accent);
  transform-origin: left;
  animation: fill 0.6s ease-out;
}
@keyframes fill {
  from {
    transform: scaleX(0);
  }
}
.alternate {
  --accent: light-dark(#6935bf, #cdb5ff);
  font-family: Georgia, serif;
}
</style>
