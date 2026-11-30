<template>
  <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="disabled"
    :aria-label="label" :aria-pressed="pressed" @click="lot ? changeLotTrailing(lot) : changePositionTrailing(symbol)">
    {{ label }}: {{ display }}
  </button>
  <small v-if="bulk" class="d-block">{{ covered }} / {{ lots.length }} lots with broker stops</small>
  <small v-if="stop" class="d-block">
    {{ riskSyncAvailable ? 'Reported' : 'Last reported' }}: {{ stop.state }}<template v-if="stop.orderId"> · #{{ stop.orderId }}</template>
    · {{ confirmed(stop) ? 'Trigger' : 'Recorded trigger' }} {{ stop.trigger ?? '—' }} · Target {{ stop.target ?? '—' }} · Step {{ stop.step ?? '—' }}
    <span v-if="stop.message" class="d-block text-warning">{{ stop.message }}</span>
  </small>
  <small v-else-if="unconfirmed" class="d-block text-warning">No confirmed broker stop</small>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { lotWiseSymbols, protectionBusy, stopFor, type BrokerStop } from '@/stores/brokerProtection'
import { riskSyncAvailable, riskRules } from '@/stores/globalStore'
import { changeLotTrailing, changePositionTrailing, openBrokerLots } from '@/composables/useBrokerProtection'
const props = defineProps<{ symbol: string; lot?: Record<string, any> }>()
const parent = computed(() => stopFor(props.symbol))
const stop = computed(() => stopFor(props.symbol, props.lot?.lotId ?? null))
const bulk = computed(() => !props.lot && !parent.value && lotWiseSymbols.value.has(props.symbol))
const lots = computed(() => openBrokerLots(props.symbol))
const covered = computed(() => lots.value.filter(lot => stopFor(props.symbol, lot.lotId)).length)
const unconfirmed = computed(() => !props.lot && !stop.value && riskRules.value[props.symbol]?.status === 'armed' &&
  riskRules.value[props.symbol]?.mode === 'target_trail' && (!bulk.value || !covered.value))
const label = computed(() => bulk.value ? 'Target trailing (all lots)' : 'Target trailing')
const pressed = computed(() => bulk.value ? (covered.value === 0 ? false : covered.value < lots.value.length ? 'mixed' : true)
  : !!stop.value || unconfirmed.value)
const confirmed = (row?: BrokerStop) => !!row?.orderId && row.state === 'armed'
const display = computed(() => {
  if (!riskSyncAvailable.value) return 'Status unavailable'
  if (unconfirmed.value) return 'Not confirmed'
  if (pressed.value === 'mixed') return 'Mixed'
  if (pressed.value && (bulk.value ? lots.value.some(lot => !confirmed(stopFor(props.symbol, lot.lotId))) : !confirmed(stop.value))) return 'Check status'
  return pressed.value ? 'On' : 'Off'
})
const disabled = computed(() => !riskSyncAvailable.value || protectionBusy.value.has(props.symbol) ||
  (props.lot && (!!parent.value || !lots.value.some(lot => lot.lotId === props.lot.lotId))))
</script>
