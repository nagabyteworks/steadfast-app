<template>
  <div v-if="supported && compact" class="risk-level" title="Adjusts this broker trigger, not the virtual SL">
    <template v-if="syncTrigger !== undefined">
      <span>{{ formatPrice(order.trgprc) }}</span>
      <button class="risk-action text-success" aria-label="Update SL-LMT from SL"
        :disabled="triggerDisabled || syncTrigger == null" @click="syncFromSL">
        <font-awesome-icon icon="sync" />
      </button>
      <button class="risk-action text-danger" aria-label="Cancel SL-LMT" :disabled="disabled" @click="cancelStop">
        <font-awesome-icon icon="trash" />
      </button>
    </template>
    <template v-else>
    <button class="risk-adjust text-danger" aria-label="Decrease SL-LMT trigger by Rs 1" :disabled="triggerDisabled"
      @click="adjust(-1)">−</button>
    <input class="risk-input" type="number" min="0.01" step="0.05" aria-label="Edit SL-LMT trigger"
      :value="draftTrigger ?? order.trgprc" :disabled="triggerDisabled" @input="editTrigger" />
    <button class="risk-adjust text-success" aria-label="Increase SL-LMT trigger by Rs 1" :disabled="triggerDisabled"
      @click="adjust(1)">+</button>
    </template>
    <small v-if="pending || !editable" class="text-warning">Check broker</small>
  </div>
  <div v-else-if="supported">
    <button type="button" class="btn btn-outline-primary btn-sm" :disabled="disabled"
      :aria-label="`Edit pending order ${order.norenordno}`" @click="openEditor">Edit</button>
    <small v-if="pending" class="text-warning ms-1">Awaiting broker</small>
    <form v-if="editing" class="order-editor" @submit.prevent="submit">
      <label>Limit price
        <input type="number" min="0.01" step="0.05" v-model.number="price" :disabled="disabled"
          aria-label="Pending order limit price" @input="manualPrice = true" />
      </label>
      <label v-if="order.prctyp === 'SL-LMT'">SL trigger
        <input type="number" min="0.01" step="0.05" :value="trigger" :disabled="triggerDisabled"
          aria-label="Pending order SL trigger" @input="changeFormTrigger" />
      </label>
      <label>Total quantity
        <input type="number" min="1" step="1" v-model.number="quantity" :disabled="disabled || !!owned"
          aria-label="Pending order quantity" />
      </label>
      <small v-if="owned">Protection quantity follows the entry group; use position exit controls.</small>
      <div class="d-flex gap-2">
        <button type="submit" class="btn btn-primary btn-sm" :disabled="disabled">Save</button>
        <button type="button" class="btn btn-outline-secondary btn-sm" @click="editing = false">Cancel</button>
      </div>
    </form>
  </div>
  <span v-else-if="compact">{{ formatPrice(order.trgprc) }}</span>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { debounce } from 'lodash'
import type { BrokerOrder } from '@/types/domain'
import { usesServerManagedAccount } from '@/config/profile'
import { protectionBusy, stopsFor } from '@/stores/brokerProtection'
import { pendingOrderEditable, modifyPendingOrder, linkManualGroupStop, pendingOrderChanges } from '@/composables/usePendingOrderEdits'
import { formatPrice } from '@/composables/useFormatters'
import { brokerLots } from '@/composables/useLotPositions'
import { FontAwesomeIcon } from '@/font-awesome'
import { cancelOrder } from '@/composables/useOrderManagement'
import { updateOrdersAndPositions } from '@/composables/usePositionManagement'
import { logRequestError } from '@/api/requestError'
import { showToast, toastMessage } from '@/stores/globalStore'

const props = defineProps<{ order: BrokerOrder; brokerName: string; compact?: boolean; lotId?: string; syncTrigger?: number | null; readonly?: boolean }>()
const supported = computed(() => usesServerManagedAccount && props.brokerName === 'Flattrade')
const editable = computed(() => pendingOrderEditable(props.order))
const pending = computed(() => !!pendingOrderChanges.value[String(props.order.norenordno)])
const owned = computed(() => stopsFor(String(props.order.tsym)).find(row => row.orderId === props.order.norenordno))
const virtualPending = computed(() => owned.value && brokerLots.value.some(lot =>
  lot.lotId === owned.value.lotId && lot.virtualTrailPendingStop != null))
const disabled = computed(() => props.readonly || !editable.value || pending.value || protectionBusy.value.has(String(props.order.tsym)) ||
  !!virtualPending.value || !!owned.value && owned.value.state !== 'armed')
const triggerDisabled = computed(() => disabled.value || props.order.status !== 'TRIGGER_PENDING')
const editing = ref(false)
const editingOrder = ref<BrokerOrder | null>(null)
const price = ref(0)
const trigger = ref(0)
const quantity = ref(0)
const manualPrice = ref(false)
const draftTrigger = ref<number | null>(null)
const draftOrder = ref<BrokerOrder | null>(null)
const syncFromSL = async () => {
  if (!triggerDisabled.value && props.syncTrigger != null) {
    await modifyPendingOrder(props.order, { trigger: props.syncTrigger })
  }
}
const cancelStop = async () => {
  if (disabled.value) return
  const symbol = String(props.order.tsym)
  protectionBusy.value.add(symbol)
  try {
    await cancelOrder(props.order)
    await updateOrdersAndPositions()
  } catch (error) {
    logRequestError('Unable to cancel or refresh group SL-LMT', error)
    toastMessage.value = 'Cancellation was not confirmed. Check broker status before retrying.'
    showToast.value = true
  } finally {
    protectionBusy.value.delete(symbol)
  }
}
const openEditor = () => {
  editingOrder.value = { ...props.order }
  price.value = Number(props.order.prc)
  trigger.value = Number(props.order.trgprc)
  quantity.value = Number(props.order.qty)
  manualPrice.value = false
  editing.value = true
}
const changeFormTrigger = (event: Event) => {
  trigger.value = Number((event.target as HTMLInputElement).value)
  const next = Number((trigger.value + (props.order.trantype === 'S' ? -1 : 1)).toFixed(2))
  if (!manualPrice.value && next > 0) price.value = next
}
const submit = async () => {
  if (!editingOrder.value) return
  if (await modifyPendingOrder(editingOrder.value, {
    quantity: quantity.value, price: price.value, ...(props.order.prctyp === 'SL-LMT' && { trigger: trigger.value })
  })) editing.value = false
}
const schedule = debounce(async (value: number) => {
  try { if (draftOrder.value) await modifyPendingOrder(draftOrder.value, { trigger: value }) }
  finally { draftTrigger.value = null; draftOrder.value = null }
}, 300)
const adjust = (delta: number) => {
  if (triggerDisabled.value) return
  const next = Number((Number(draftTrigger.value ?? props.order.trgprc) + delta).toFixed(2))
  if (next > 0) {
    if (draftTrigger.value == null) draftOrder.value = { ...props.order }
    draftTrigger.value = next
    schedule(next)
  }
}
const editTrigger = (event: Event) => {
  const value = Number((event.target as HTMLInputElement).value)
  if (!triggerDisabled.value && value > 0) {
    if (draftTrigger.value == null) draftOrder.value = { ...props.order }
    draftTrigger.value = value
    schedule(value)
  }
}
onMounted(() => {
  if (supported.value && props.lotId && editable.value && props.order.status === 'TRIGGER_PENDING') {
    void linkManualGroupStop(props.order, props.lotId)
  }
})
onUnmounted(() => schedule.cancel())
</script>

<style scoped>
.risk-level { display: inline-flex; align-items: center; gap: .3rem; white-space: nowrap; }
.risk-input { width: 5.25rem; height: 1.35rem; background: transparent; color: inherit; text-align: center; border: 1px solid var(--bs-secondary-color); border-radius: .2rem; }
.risk-adjust { padding: 0; width: 1.1rem; height: 1.1rem; line-height: .9rem; border: 1px solid currentColor; border-radius: 50%; background: transparent; }
.risk-action { padding: 0 .15rem; border: 0; background: transparent; }
.order-editor { display: flex; flex-direction: column; gap: .4rem; margin-top: .4rem; }
.order-editor label { display: flex; flex-direction: column; }
.order-editor input { max-width: 10rem; }
</style>
