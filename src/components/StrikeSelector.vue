<template>
  <div class="strike-selector">
    <button type="button" class="strike-adjust decrease" :aria-label="`Decrease ${label} strike`"
      :disabled="index <= 0" @pointerdown="startPress(-1)" @pointerup="stopPress" @pointercancel="stopPress"
      @pointerleave="stopPress" @mousedown="startPress(-1)" @mouseup="stopPress" @mouseleave="stopPress"
      @click="select(strikes[index - 1])">−</button>
    <select :id="`${label}Strike`" v-model="selected" class="form-select form-select-sm w-auto"
      :aria-label="`${label} Strike`" @wheel.prevent="$emit('wheel', $event)">
      <option v-for="strike in strikes" :key="strike.securityId" :value="strike">{{ strike.strikePrice }}</option>
    </select>
    <button type="button" class="strike-adjust increase" :aria-label="`Increase ${label} strike`"
      :disabled="index < 0 || index >= strikes.length - 1" @pointerdown="startPress(1)" @pointerup="stopPress"
      @pointercancel="stopPress" @pointerleave="stopPress" @mousedown="startPress(1)" @mouseup="stopPress"
      @mouseleave="stopPress" @click="select(strikes[index + 1])">+</button>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted } from 'vue'
import type { SymbolStrike } from '@/types/domain'
import { usePressRepeat } from '@/composables/usePressRepeat'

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
const pressRepeat = usePressRepeat()
onUnmounted(() => pressRepeat.stop())
const startPress = (direction: number) => pressRepeat.start(() => {
  const next = strikesNext(direction)
  if (next) select(next)
})
const stopPress = () => pressRepeat.stop()
const strikesNext = (direction: number) => {
  const nextIndex = index.value + direction
  return nextIndex >= 0 && nextIndex < props.strikes.length ? props.strikes[nextIndex] : undefined
}
</script>

<style scoped>
.strike-selector { display: inline-flex; align-items: center; gap: .3rem; max-width: 100%; }
.strike-selector select { min-width: 0; }
.strike-adjust { padding: 0; width: 1.1rem; height: 1.1rem; line-height: .9rem; border: 1px solid currentColor; border-radius: 50%; background: transparent; flex-shrink: 0; }
.decrease { color: var(--bs-danger); }
.increase { color: var(--bs-success); }
.strike-adjust:disabled { opacity: .4; }
</style>
