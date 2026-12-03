<template>
  <span v-if="row?.kind === 'emergency_exit'" :title="statusMessage">
    {{ row.state === 'uncertain' ? 'Exit unconfirmed' : 'Exit pending' }}
  </span>
  <div v-else-if="editable && riskSyncAvailable && !protectionBusy.has(symbol)" class="btn-group btn-group-sm">
    <button class="btn btn-outline-secondary btn-xs" :aria-label="`Decrease ${field} by Rs 1`"
      @click="changeBy(-1)">−</button>
    <EditableRiskValue :value="value" :bg-class="field === 'target' ? 'bg-success text-white' : 'bg-danger text-white'"
      :title="field === 'trigger' ? 'Edit the broker SL-LMT trigger; the limit is offset by Rs 1' : 'Edit the server virtual target'"
      @commit="price => debouncedChange(price)">
      {{ mixed ? 'Mixed' : value ?? 'Set' }}
    </EditableRiskValue>
    <button class="btn btn-outline-secondary btn-xs" :aria-label="`Increase ${field} by Rs 1`"
      @click="changeBy(1)">+</button>
  </div>
  <span v-else-if="row" :title="statusMessage"
    :aria-label="`${field === 'trigger' ? 'Stop-loss' : 'Target'} ${mixed ? 'varies' : value ?? 'unavailable'}; ${statusMessage}`">
    {{ mixed ? 'Mixed' : value ?? (row.state === 'uncertain' ? 'Check broker' : 'Pending') }}
  </span>
  <span v-else-if="value != null">{{ value }}</span>
  <span v-else title="No confirmed broker stop for this group">Check broker</span>
</template>

<script setup lang="ts">
import { computed, onUnmounted } from 'vue'
import { debounce } from 'lodash'
import { protectionBusy, stopFor, stopForGroup, stopsFor } from '@/stores/brokerProtection'
import { openBrokerLots } from '@/composables/useBrokerProtection'
import { riskSyncAvailable } from '@/stores/globalStore'
import { changeBrokerLevel } from '@/composables/useBrokerProtection'
import { brokerLots } from '@/composables/useLotPositions'
import EditableRiskValue from './EditableRiskValue.vue'
const props = defineProps<{ symbol: string; lotId?: string; groupId?: string; memberLotIds?: string[]; field: 'trigger' | 'target' }>()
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
  row.value?.message || `Broker SL-LMT ${row.value?.state}; awaiting confirmation`)
const editable = computed(() => confirmed.value || !rows.value.length && value.value != null)
const scheduleChange = debounce((price: number) => {
  void changeBrokerLevel(props.symbol, props.lotId ?? null, props.field, price, props.groupId)
}, 300)
const debouncedChange = (price: number | null) => {
  if (price == null) return
  scheduleChange(price)
}
onUnmounted(() => scheduleChange.cancel())
const changeBy = (delta: number) => {
  if (value.value == null) return
  scheduleChange(Number((Number(value.value) + delta).toFixed(2)))
}
</script>
