<template>
  <div class="strike-selector">
    <button type="button" class="strike-adjust decrease" :aria-label="`Decrease ${label} strike`"
      :disabled="index <= 0" @click="select(strikes[index - 1])">−</button>
    <select :id="`${label}Strike`" v-model="selected" class="form-select form-select-sm w-auto"
      :aria-label="`${label} Strike`" @wheel.prevent="$emit('wheel', $event)">
      <option v-for="strike in strikes" :key="strike.securityId" :value="strike">{{ strike.strikePrice }}</option>
    </select>
    <button type="button" class="strike-adjust increase" :aria-label="`Increase ${label} strike`"
      :disabled="index < 0 || index >= strikes.length - 1" @click="select(strikes[index + 1])">+</button>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import type { SymbolStrike } from '@/types/domain'

const props = defineProps<{ label: 'Call' | 'Put'; modelValue: SymbolStrike; strikes: SymbolStrike[] }>()
const emit = defineEmits<{
  'update:modelValue': [strike: SymbolStrike]
  change: [strike: SymbolStrike]
  wheel: [event: WheelEvent]
}>()
const index = computed(() => props.strikes.findIndex(strike =>
  strike.securityId && strike.securityId === props.modelValue?.securityId))
const select = (strike: SymbolStrike) => {
  emit('update:modelValue', strike)
  emit('change', strike)
}
const selected = computed({ get: () => props.modelValue, set: select })
</script>

<style scoped>
.strike-selector { display: inline-flex; align-items: center; gap: .3rem; max-width: 100%; }
.strike-selector select { min-width: 0; }
.strike-adjust { padding: 0; width: 1.1rem; height: 1.1rem; line-height: .9rem; border: 1px solid currentColor; border-radius: 50%; background: transparent; flex-shrink: 0; }
.decrease { color: var(--bs-danger); }
.increase { color: var(--bs-success); }
.strike-adjust:disabled { opacity: .4; }
</style>
