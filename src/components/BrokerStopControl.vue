<template>
  <button type="button" class="btn btn-outline-secondary btn-xs text-nowrap"
    aria-label="Broker SL-LMT" :aria-pressed="enabled" :disabled="disabled" :title="details"
    @click="changeBrokerStop(symbol)">
    {{ enabled ? 'On' : 'Off' }}
    <span v-if="rows.length && !confirmed" aria-label="Awaiting broker confirmation">*</span>
    <span v-else-if="enabled && !confirmed" aria-label="Broker orders not placed">!</span>
  </button>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { brokerStopEnabled, protectionBusy, stopsFor } from '@/stores/brokerProtection'
import { riskSyncAvailable } from '@/stores/globalStore'
import { changeBrokerStop, openBrokerLots } from '@/composables/useBrokerProtection'

const props = defineProps<{ symbol: string }>()
const rows = computed(() => stopsFor(props.symbol))
const enabled = computed(() => brokerStopEnabled(props.symbol))
const confirmed = computed(() => riskSyncAvailable.value && rows.value.length > 0 &&
  rows.value.length === openBrokerLots(props.symbol).length &&
  rows.value.every(row => row.lotId && row.state === 'armed' && row.orderId))
const disabled = computed(() => !riskSyncAvailable.value || protectionBusy.value.has(props.symbol) ||
  rows.value.some(row => row.state !== 'armed' && row.state !== 'working'))
const details = computed(() => {
  if (!riskSyncAvailable.value) return 'Broker status unavailable. Refresh before changing SL-LMT.'
  if (!rows.value.length) return enabled.value
    ? 'Enabled by default, but no confirmed broker SL-LMT orders. Set an SL trigger or turn Off then On to arm each lot.'
    : 'Broker SL-LMT is off. Virtual protection remains separate.'
  return `${rows.value.filter(row => row.state === 'armed' && row.orderId).length}/${openBrokerLots(props.symbol).length} lots confirmed. ` +
    rows.value.map(row => `${row.lotId ?? 'Legacy symbol stop'}: ${row.state}${row.orderId ? ` #${row.orderId}` : ''}${row.message ? `: ${row.message}` : ''}`).join('; ')
})
</script>
