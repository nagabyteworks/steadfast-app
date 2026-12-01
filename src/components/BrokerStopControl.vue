<template>
  <span class="text-nowrap" :title="details">
    {{ riskSyncAvailable ? `${confirmedGroups}/${groups.length} protected` : 'Status unavailable' }}
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { brokerLots } from '@/composables/useLotPositions'
import { riskSyncAvailable } from '@/stores/globalStore'
import { stopsFor } from '@/stores/brokerProtection'

const props = defineProps<{ symbol: string }>()
const groups = computed(() => {
  const grouped = new Map<string, string[]>()
  for (const lot of brokerLots.value.filter(item => item.symbol === props.symbol && item.remainingQuantity > 0)) {
    const id = lot.entryOrderId || `legacy:${lot.lotId}`
    grouped.set(id, [...(grouped.get(id) ?? []), lot.lotId])
  }
  return [...grouped.entries()]
})
const confirmedGroups = computed(() => groups.value.filter(([groupId, lotIds]) => {
  const rows = stopsFor(props.symbol).filter(row => row.groupId === groupId || lotIds.includes(row.lotId))
  return rows.some(row => row.groupId === groupId && row.state === 'armed' && !!row.orderId) ||
    rows.length === lotIds.length && rows.every(row => row.state === 'armed' && !!row.orderId)
}).length)
const details = computed(() => `${confirmedGroups.value}/${groups.value.length} entry groups have confirmed SL-LMT orders`)
</script>
