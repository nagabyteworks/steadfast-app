<template>
  <div class="risk-level" :title="description">
    <button class="risk-adjust decrease" :aria-label="`Decrease virtual ${label} by Rs 1`" :disabled="busy || shownValue == null"
      @pointerdown="startPress(-1)" @pointerup="stopPress" @pointercancel="stopPress" @pointerleave="stopPress"
      @mousedown="startPress(-1)" @mouseup="stopPress" @mouseleave="stopPress"
      @click="adjust(-1)">−</button>
    <input class="risk-number risk-input" :class="{ suggested: value == null, trailing: trailing }"
      type="number" min="0.05" step="0.05" :value="formatPrice(shownValue)"
      :disabled="busy || shownValue == null" :aria-label="`Edit virtual ${label}`"
      @input="editValue" />
    <button class="risk-adjust increase" :aria-label="`Increase virtual ${label} by Rs 1`" :disabled="busy || shownValue == null"
      @pointerdown="startPress(1)" @pointerup="stopPress" @pointercancel="stopPress" @pointerleave="stopPress"
      @mousedown="startPress(1)" @mouseup="stopPress" @mouseleave="stopPress"
      @click="adjust(1)">+</button>
    <button v-if="level === 'stop' && value != null" class="delete-stop" aria-label="Delete virtual SL"
      :disabled="busy" @click="removeStop">
      <font-awesome-icon icon="trash" />
    </button>
    <button v-if="level === 'target'" class="trail-toggle"
      :aria-label="trailing ? 'Disable target trailing' : 'Enable target trailing'" :aria-pressed="trailing"
      :disabled="busy || (!trailing && (shownValue == null || !validStep))" @click="toggleTrailing">T</button>
    <button v-if="level === 'target' && value != null" class="delete-stop" aria-label="Delete virtual target"
      :disabled="busy" @click="removeTarget">
      <font-awesome-icon icon="trash" />
    </button>
    <small v-if="lot.virtualTrailPendingStop != null" class="text-warning"
      aria-label="SL update awaiting broker confirmation">Pending</small>
  </div>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { debounce } from 'lodash'
import { FontAwesomeIcon } from '@/font-awesome'
import { formatPrice } from '@/composables/useFormatters'
import { displayedVirtualStop, saveVirtualStop, saveVirtualTarget, saveVirtualTrailing } from '@/composables/useLotPositions'
import { protectionBusy } from '@/stores/brokerProtection'
import { targetValue, targetTrailValue } from '@/stores/globalStore'
import { usePressRepeat } from '@/composables/usePressRepeat'

const props = withDefaults(defineProps<{ lot: {
  symbol: string; lotId: string; groupLotIds?: string[]; side: 'BUY' | 'SELL';
  virtualStopLoss?: number | null; virtualTarget?: number | null;
  virtualTargetTrailStep?: number | null;
  virtualTrailPendingStop?: number | null;
}; ltp?: number | string | null; level?: 'stop' | 'target' }>(), { level: 'stop', ltp: null })
const emit = defineEmits<{ 'editing-change': [editing: boolean] }>()
const label = computed(() => props.level === 'stop' ? 'SL' : 'target')
const value = computed(() => props.level === 'stop' ? props.lot.virtualStopLoss ?? null : props.lot.virtualTarget ?? null)
const busy = computed(() => protectionBusy.value.has(props.lot.symbol) || props.lot.virtualTrailPendingStop != null)
const trailing = computed(() => props.level === 'target' && props.lot.virtualTargetTrailStep != null)
const validStep = computed(() => Number.isFinite(Number(targetTrailValue.value)) && Number(targetTrailValue.value) >= 0.01)
const suggested = computed(() => {
  if (props.level === 'stop') return displayedVirtualStop(props.lot, props.ltp)
  const ltp = Number(props.ltp)
  const points = Number(targetValue.value)
  if (!Number.isFinite(ltp) || ltp <= 0 || !Number.isFinite(points) || points <= 0) return null
  const direction = props.lot.side === 'BUY' ? 1 : -1
  const price = Number((ltp + direction * points).toFixed(2))
  return price > 0 ? price : null
})
const draft = ref<number | null>(null)
watch(draft, value => {
  if (props.level === 'stop') emit('editing-change', value != null)
}, { flush: 'sync' })
const shownValue = computed(() => draft.value ??
  (props.level === 'stop' ? props.lot.virtualTrailPendingStop : null) ?? value.value ?? suggested.value)
const pressRepeat = usePressRepeat()
onUnmounted(() => { pressRepeat.stop(); scheduleEdit.cancel(); emit('editing-change', false) })
const description = computed(() => props.lot.virtualTrailPendingStop != null
  ? 'SL update awaits broker confirmation; verify the broker SL-LMT'
  : value.value == null
  ? `Suggested virtual ${label.value}; not active until adjusted${props.level === 'target' ? ' or T is enabled' : ''}`
  : props.level === 'stop' ? 'SL edits also update the linked broker trigger after a 300ms pause; broker edits do not change this SL'
    : trailing.value ? 'Target trailing advances virtual SL and the linked broker stop after confirmation'
    : 'Virtual target exits the group; pending broker stops may remain active')
const toggleTrailing = () => {
  if (busy.value) return
  if (trailing.value) void saveVirtualTrailing(props.lot, null)
  else if (shownValue.value != null && validStep.value) void saveVirtualTrailing(props.lot, Number(targetTrailValue.value), shownValue.value)
}
const adjust = (delta: number) => {
  if (busy.value || shownValue.value == null) return
  const next = Number((shownValue.value + delta).toFixed(2))
  if (next <= 0 && props.level === 'target') return
  if (props.level === 'stop') {
    draft.value = Math.max(0.05, next)
    scheduleEdit(draft.value)
  }
  else void saveVirtualTarget(props.lot, next)
}
const scheduleEdit = debounce(async (next: number) => {
  try {
    if (props.level === 'stop') await saveVirtualStop(props.lot, Math.max(0.05, next))
    else if (next > 0) await saveVirtualTarget(props.lot, next)
  } finally {
    draft.value = null
  }
}, 300)
const editValue = (event: Event) => {
  const next = Number((event.target as HTMLInputElement).value)
  if (!busy.value && Number.isFinite(next) && next > 0) {
    draft.value = next
    scheduleEdit(next)
  }
}
const removeStop = () => {
  scheduleEdit.cancel()
  draft.value = null
  void saveVirtualStop(props.lot, null)
}
const removeTarget = () => {
  scheduleEdit.cancel()
  draft.value = null
  void saveVirtualTarget(props.lot, null)
}
const startPress = (delta: number) => pressRepeat.start(() => adjust(delta))
const stopPress = () => pressRepeat.stop()
</script>

<style scoped>
.risk-level { display: inline-flex; align-items: center; gap: .3rem; white-space: nowrap; }
.risk-number { padding: 0 .35rem; border: 1px solid var(--bs-gray-600); border-radius: .2rem; }
.risk-input { width: 5.25rem; height: 1.35rem; background: transparent; color: inherit; text-align: center; }
.risk-number.trailing { color: white; background: var(--bs-success); border-color: var(--bs-success); }
.suggested { border-style: dashed; }
.risk-adjust { padding: 0; width: 1.1rem; height: 1.1rem; line-height: .9rem; border: 1px solid currentColor; border-radius: 50%; background: transparent; }
.decrease, .delete-stop { color: var(--bs-danger); }
.increase { color: var(--bs-success); }
.delete-stop { padding: 0 .15rem; border: 0; background: transparent; }
.trail-toggle { padding: 0 .15rem; border: 0; background: transparent; color: var(--bs-success); font-weight: 600; }
@media (prefers-color-scheme: dark) {
  .risk-number { border-color: var(--bs-gray-400); }
}
</style>
