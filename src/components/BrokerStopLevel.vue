<template>
  <EditableRiskValue v-if="confirmed && riskSyncAvailable && !protectionBusy.has(symbol)" :value="row[field]"
    :bg-class="field === 'target' ? 'bg-success text-white' : 'bg-danger text-white'"
    @commit="price => changeBrokerLevel(symbol, lotId ?? null, field, price)" />
  <span v-else-if="row">{{ confirmed ? 'Last reported' : 'Recorded' }}: {{ row[field] ?? '—' }}</span>
  <span v-else>{{ lotId && stopFor(symbol) ? 'Position stop' : lotWiseSymbols.has(symbol) ? 'Per lot' : '—' }}</span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { lotWiseSymbols, protectionBusy, stopFor } from '@/stores/brokerProtection'
import { riskSyncAvailable } from '@/stores/globalStore'
import { changeBrokerLevel } from '@/composables/useBrokerProtection'
import EditableRiskValue from './EditableRiskValue.vue'
const props = defineProps<{ symbol: string; lotId?: string; field: 'trigger' | 'target' }>()
const row = computed(() => stopFor(props.symbol, props.lotId ?? null))
const confirmed = computed(() => row.value?.state === 'armed' && !!row.value.orderId)
</script>
