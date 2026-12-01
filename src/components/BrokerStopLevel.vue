<template>
  <EditableRiskValue v-if="confirmed && riskSyncAvailable && !protectionBusy.has(symbol)" :value="value"
    :bg-class="field === 'target' ? 'bg-success text-white' : 'bg-danger text-white'"
    :title="field === 'trigger' ? 'Click to edit the broker SL-LMT trigger; sell limit is trigger minus Rs 1 (buy limit plus Rs 1)' : 'Click to edit'"
    @commit="price => changeBrokerLevel(symbol, lotId ?? null, field, price)">
    {{ mixed ? 'Mixed' : value ?? '+' }}
  </EditableRiskValue>
  <span v-else-if="row" :title="row.message || `Broker SL-LMT ${row.state}; awaiting confirmation`">
    {{ confirmed ? row[field] ?? '—' : row.state === 'uncertain' ? 'Check broker' : 'Pending' }}
  </span>
  <span v-else>—</span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { protectionBusy, stopFor, stopsFor } from '@/stores/brokerProtection'
import { openBrokerLots } from '@/composables/useBrokerProtection'
import { riskSyncAvailable } from '@/stores/globalStore'
import { changeBrokerLevel } from '@/composables/useBrokerProtection'
import EditableRiskValue from './EditableRiskValue.vue'
const props = defineProps<{ symbol: string; lotId?: string; field: 'trigger' | 'target' }>()
const rows = computed(() => props.lotId ? [stopFor(props.symbol, props.lotId)].filter(Boolean) : stopsFor(props.symbol))
const row = computed(() => rows.value.find(row => row.state !== 'armed') ?? rows.value[0])
const confirmed = computed(() => rows.value.length > 0 &&
  (props.lotId || rows.value.some(row => row.lotId === null) || rows.value.length === openBrokerLots(props.symbol).length) &&
  rows.value.every(row => row.state === 'armed' && !!row.orderId))
const mixed = computed(() => rows.value.some(row => row[props.field] !== rows.value[0]?.[props.field]))
const value = computed(() => mixed.value ? null : rows.value[0]?.[props.field] ?? null)
</script>
