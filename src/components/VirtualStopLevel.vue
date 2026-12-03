<template>
  <div v-if="value != null" class="risk-level" title="Virtual SL is suspended while a broker SL-LMT exists">
    <button class="risk-adjust decrease" aria-label="Decrease virtual SL by Rs 1" :disabled="busy"
      @click="adjust(-1)">−</button>
    <span class="risk-number">{{ formatPrice(value) }}</span>
    <button class="risk-adjust increase" aria-label="Increase virtual SL by Rs 1" :disabled="busy"
      @click="adjust(1)">+</button>
    <button class="delete-stop" aria-label="Delete virtual SL" :disabled="busy" @click="saveVirtualStop(lot, null)">
      <font-awesome-icon icon="trash" />
    </button>
  </div>
  <span v-else>
    - <button class="btn btn-outline-secondary btn-xs" :disabled="busy" @click="setInitial">Set SL</button>
  </span>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { FontAwesomeIcon } from '@/font-awesome'
import { formatPrice } from '@/composables/useFormatters'
import { saveVirtualStop } from '@/composables/useLotPositions'
import { protectionBusy } from '@/stores/brokerProtection'
import { showToast, stoplossValue, toastMessage } from '@/stores/globalStore'

const props = defineProps<{ lot: {
  symbol: string; lotId: string; groupLotIds?: string[]; side: 'BUY' | 'SELL';
  entryAveragePrice: number | null; virtualStopLoss?: number | null;
} }>()
const value = computed(() => props.lot.virtualStopLoss ?? null)
const busy = computed(() => protectionBusy.value.has(props.lot.symbol))
const adjust = (delta: number) => {
  const next = Number((Number(value.value) + delta).toFixed(2))
  if (next > 0) void saveVirtualStop(props.lot, next)
}
const setInitial = () => {
  const entry = Number(props.lot.entryAveragePrice)
  const points = Number(stoplossValue.value)
  const price = Number((entry + (props.lot.side === 'BUY' ? -points : points)).toFixed(2))
  if (!Number.isFinite(entry) || entry <= 0 || !Number.isFinite(points) || points <= 0 ||
      !Number.isFinite(price) || price <= 0) {
    toastMessage.value = 'A valid entry price and SL points are required to set virtual SL.'
    showToast.value = true
    return
  }
  void saveVirtualStop(props.lot, price)
}
</script>

<style scoped>
.risk-level { display: inline-flex; align-items: center; gap: .3rem; white-space: nowrap; }
.risk-number { padding: 0 .35rem; border: 1px solid var(--bs-secondary-color); border-radius: .2rem; }
.risk-adjust { padding: 0; width: 1.1rem; height: 1.1rem; line-height: .9rem; border: 1px solid currentColor; border-radius: 50%; background: transparent; }
.decrease, .delete-stop { color: var(--bs-danger); }
.increase { color: var(--bs-success); }
.delete-stop { padding: 0 .15rem; border: 0; background: transparent; }
.btn-xs { padding: 0 .35rem; font-size: .7rem; }
</style>
