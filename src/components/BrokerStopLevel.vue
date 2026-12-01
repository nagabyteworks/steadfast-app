<template>
  <EditableRiskValue v-if="confirmed && riskSyncAvailable && !protectionBusy.has(symbol)" :value="row[field]"
    :bg-class="field === 'target' ? 'bg-success text-white' : 'bg-danger text-white'"
    @commit="price => changeBrokerLevel(symbol, lotId ?? null, field, price)" />
  <span v-else-if="row" :title="row.message || `Broker SL-LMT ${row.state}; awaiting confirmation`">
    {{ confirmed ? row[field] ?? '—' : row.state === 'uncertain' ? 'Check broker' : 'Pending' }}
  </span>
  <span v-else>—</span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { protectionBusy, stopFor } from '@/stores/brokerProtection'
import { riskSyncAvailable } from '@/stores/globalStore'
import { changeBrokerLevel } from '@/composables/useBrokerProtection'
import EditableRiskValue from './EditableRiskValue.vue'
const props = defineProps<{ symbol: string; lotId?: string; field: 'trigger' | 'target' }>()
const row = computed(() => stopFor(props.symbol, props.lotId ?? null))
const confirmed = computed(() => row.value?.state === 'armed' && !!row.value.orderId)
</script>
