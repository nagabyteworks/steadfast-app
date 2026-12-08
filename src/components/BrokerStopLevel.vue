<template>
  <span v-if="row?.kind === 'emergency_exit'" :title="statusMessage">
    {{ row.state === 'uncertain' ? 'Exit unconfirmed' : 'Exit pending' }}
  </span>
  <div v-else-if="row" class="risk-level" :title="statusMessage">
    <template v-if="field === 'trigger'">
      <span>{{ formatPrice(value) }}</span>
      <button class="risk-action text-success" aria-label="Update SL-LMT from SL" :disabled="disabled || syncTrigger == null"
        @click="syncFromSL"><font-awesome-icon icon="sync" /></button>
      <button class="risk-action text-danger" aria-label="Cancel SL-LMT" :disabled="disabled"
        @click="cancelStop"><font-awesome-icon icon="trash" /></button>
    </template>
    <template v-else>
    <button class="risk-adjust decrease" :aria-label="`Decrease ${field} by Rs 1`" :disabled="disabled"
      @pointerdown="startPress(-1)" @pointerup="stopPress" @pointercancel="stopPress" @pointerleave="stopPress"
      @mousedown="startPress(-1)" @mouseup="stopPress" @mouseleave="stopPress"
      @click="changeBy(-1)">−</button>
    <span v-if="mixed">Mixed</span>
    <input v-else class="risk-number risk-input" type="number" min="0.05" step="0.05"
      :value="pendingValue ?? value" :aria-label="`Edit ${field}`" :disabled="disabled"
      @input="editValue" />
    <button class="risk-adjust increase" :aria-label="`Increase ${field} by Rs 1`" :disabled="disabled"
      @pointerdown="startPress(1)" @pointerup="stopPress" @pointercancel="stopPress" @pointerleave="stopPress"
      @mousedown="startPress(1)" @mouseup="stopPress" @mouseleave="stopPress"
      @click="changeBy(1)">+</button>
    </template>
    <small v-if="!confirmed" class="text-warning">{{ row.state === 'uncertain' ? 'Check broker' : 'Pending' }}</small>
  </div>
  <span v-else>{{ formatPrice(value) }}</span>
</template>

<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { debounce } from 'lodash'
import { protectionBusy, stopFor, stopForGroup, stopsFor } from '@/stores/brokerProtection'
import { openBrokerLots } from '@/composables/useBrokerProtection'
import { riskSyncAvailable } from '@/stores/globalStore'
import { changeBrokerLevel } from '@/composables/useBrokerProtection'
import { brokerLots } from '@/composables/useLotPositions'
import { formatPrice } from '@/composables/useFormatters'
import { usePressRepeat } from '@/composables/usePressRepeat'
import { FontAwesomeIcon } from '@/font-awesome'
import { cancelGroupBrokerStop } from '@/composables/useBrokerProtection'
const props = defineProps<{ symbol: string; lotId?: string; groupId?: string; memberLotIds?: string[]; field: 'trigger' | 'target'; readonly?: boolean; syncTrigger?: number | null }>()
const rows = computed(() => {
  if (props.groupId) {
    const members = new Set(props.memberLotIds ?? [])
    return stopsFor(props.symbol).filter(row => row.groupId === props.groupId || members.has(row.lotId))
  }
  return props.lotId ? [stopFor(props.symbol, props.lotId)].filter(Boolean) : stopsFor(props.symbol)
})
const row = computed(() => rows.value.find(row => row.state !== 'armed') ?? rows.value[0])
const confirmed = computed(() => rows.value.length > 0 &&
  (props.groupId
    ? rows.value.some(item => item.groupId === props.groupId) ||
      rows.value.length === (props.memberLotIds?.length ?? 0)
    : props.lotId || rows.value.some(item => item.lotId === null) ||
      rows.value.length === openBrokerLots(props.symbol).length) &&
  rows.value.every(item => item.state === 'armed' && !!item.orderId))
const mixed = computed(() => rows.value.some(row => row[props.field] !== rows.value[0]?.[props.field]))
const lot = computed(() => brokerLots.value.find(item => item.lotId === props.lotId))
const value = computed(() => {
  const field = props.field === 'trigger' ? 'stopLoss' : 'target'
  return rows.value.find(item => item[props.field] != null)?.[props.field] ?? lot.value?.[field] ?? null
})
const statusMessage = computed(() =>
  row.value?.message || (!riskSyncAvailable.value ? 'Refresh protection status before editing'
    : confirmed.value ? 'Adjusts the confirmed broker SL-LMT trigger'
    : `Broker SL-LMT ${row.value?.state}; awaiting confirmation`))
const disabled = computed(() => props.readonly || !confirmed.value || mixed.value ||
  !riskSyncAvailable.value || protectionBusy.value.has(props.symbol) || lot.value?.virtualTrailPendingStop != null)
const pendingValue = ref<number | null>(null)
const syncFromSL = async () => {
  if (!disabled.value && props.syncTrigger != null) {
    await changeBrokerLevel(props.symbol, props.lotId ?? null, 'trigger', props.syncTrigger, props.groupId)
  }
}
const cancelStop = async () => {
  if (!disabled.value && props.lotId) await cancelGroupBrokerStop(props.symbol, props.lotId)
}
const scheduleChange = debounce(async (price: number) => {
  try {
    await changeBrokerLevel(props.symbol, props.lotId ?? null, props.field, price, props.groupId)
  } finally {
    pendingValue.value = null
  }
}, 300)
const pressRepeat = usePressRepeat()
onUnmounted(() => { scheduleChange.cancel(); pressRepeat.stop() })
const changeBy = (delta: number) => {
  if (disabled.value || value.value == null) return
  const next = Number((Number(pendingValue.value ?? value.value) + delta).toFixed(2))
  if (next > 0) {
    pendingValue.value = next
    scheduleChange(next)
  }
}
const editValue = (event: Event) => {
  if (disabled.value) return
  const next = Number((event.target as HTMLInputElement).value)
  if (next > 0) {
    pendingValue.value = next
    scheduleChange(next)
  }
}
const startPress = (delta: number) => pressRepeat.start(() => changeBy(delta))
const stopPress = () => pressRepeat.stop()
</script>

<style scoped>
.risk-level { display: inline-flex; align-items: center; gap: .3rem; white-space: nowrap; }
.risk-action { padding: 0 .15rem; border: 0; background: transparent; }
.risk-number { padding: 0 .35rem; border: 1px solid var(--bs-secondary-color); border-radius: .2rem; }
.risk-input { width: 5.25rem; height: 1.35rem; background: transparent; color: inherit; text-align: center; }
.risk-adjust { padding: 0; width: 1.1rem; height: 1.1rem; line-height: .9rem; border: 1px solid currentColor; border-radius: 50%; background: transparent; }
.decrease { color: var(--bs-danger); }
.increase { color: var(--bs-success); }
</style>
