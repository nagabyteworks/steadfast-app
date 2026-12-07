import axios from 'axios'
import { ref, watch } from 'vue'
import { BASE_URL, showToast, toastMessage, pendingManualStopGroups, manualStopOrderGroupKey, selectedBroker, flatOrderBook } from '@/stores/globalStore'
import { protectionBusy, stopsFor } from '@/stores/brokerProtection'
import { updateOrdersAndPositions } from '@/composables/usePositionManagement'
import { syncRiskRules } from '@/composables/useRiskManagement'
import { refreshBrokerLots } from '@/composables/useLotPositions'
import { linkLotBrokerStop } from '@/api/lots'
import { logRequestError } from '@/api/requestError'
import type { BrokerOrder } from '@/types/domain'

type PendingChange = { tsym: string; exch: string; prd: string; trantype: string; prctyp: string;
  token: string; ret: string; qty: number; prc: number; trgprc?: number }
export const pendingOrderChanges = ref<Record<string, PendingChange>>({})
watch(flatOrderBook, orders => {
  for (const [id, wanted] of Object.entries(pendingOrderChanges.value)) {
    const matches = orders.filter(order => order.norenordno === id)
    if (matches.length !== 1) continue
    const order = matches[0]
    if (!['tsym', 'exch', 'prd', 'trantype', 'prctyp', 'ret'].every(key => order[key] === wanted[key]) ||
      String(order.token) !== wanted.token) continue
    const status = String(order.status).toUpperCase().replace(/ /g, '_')
    if (['COMPLETE', 'CANCELED', 'CANCELLED', 'REJECTED'].includes(status) ||
      pendingOrderEditable(order) && ['qty', 'prc', ...(wanted.trgprc == null ? [] : ['trgprc'])]
        .every(key => Number(order[key]) === wanted[key])) delete pendingOrderChanges.value[id]
  }
})

export const pendingOrderEditable = (order: BrokerOrder) => !!order.norenordno &&
  ['LMT', 'SL-LMT'].includes(String(order.prctyp)) &&
  ['OPEN', 'TRIGGER_PENDING', 'PARTIAL', 'PARTIALLY_FILLED'].includes(String(order.status).toUpperCase().replace(/ /g, '_'))

export const associatedManualStop = (lot: { symbol: string; groupId?: string }) => {
  const broker = selectedBroker.value
  if (broker?.brokerName !== 'Flattrade' || !broker.clientId || !lot.groupId) return undefined
  const matches = flatOrderBook.value.filter(order => order.tsym === lot.symbol && order.prctyp === 'SL-LMT' &&
    pendingManualStopGroups.value[manualStopOrderGroupKey('Flattrade', broker.clientId, String(order.norenordno))] === lot.groupId)
  return matches.length === 1 ? matches[0].norenordno : undefined
}

export const modifyPendingOrder = async (order: BrokerOrder, patch: { quantity?: number; price?: number; trigger?: number }) => {
  const symbol = String(order.tsym)
  if (protectionBusy.value.has(symbol)) {
    toastMessage.value = 'Protection is changing; wait before editing the order.'
    showToast.value = true
    return false
  }
  protectionBusy.value.add(symbol)
  let acknowledged = false
  const trigger = patch.trigger ?? Number(order.trgprc)
  const automaticPrice = Number((trigger + (order.trantype === 'S' ? -1 : 1)).toFixed(2))
  const wanted: PendingChange = {
    tsym: symbol, exch: String(order.exch), prd: String(order.prd), trantype: String(order.trantype), prctyp: String(order.prctyp),
    token: String(order.token), ret: String(order.ret),
    qty: patch.quantity ?? Number(order.qty),
    prc: patch.price ?? (patch.trigger == null || automaticPrice <= 0 ? Number(order.prc) : automaticPrice),
    ...(order.prctyp === 'SL-LMT' && { trgprc: trigger })
  }
  try {
    const response = await axios.patch(`${BASE_URL}/flattrade/orders/${encodeURIComponent(String(order.norenordno))}`, {
      ...patch, expected: {
        tsym: order.tsym, exch: order.exch, prd: order.prd, trantype: order.trantype, prctyp: order.prctyp,
        token: String(order.token),
        qty: Number(order.qty), prc: Number(order.prc), fillshares: Number(order.fillshares || 0),
        ...(order.prctyp === 'SL-LMT' && { trgprc: Number(order.trgprc) })
      }
    })
    acknowledged = true
    if (response.data?.awaitingConfirmation) pendingOrderChanges.value[String(order.norenordno)] = wanted
    await updateOrdersAndPositions()
    await syncRiskRules()
    await refreshBrokerLots()
    toastMessage.value = 'Modification submitted. Verify the updated price and quantity in the broker book.'
    return true
  } catch (error) {
    const uncertain = !error.response || error.response?.data?.uncertain === true
    if (uncertain) pendingOrderChanges.value[String(order.norenordno)] = wanted
    logRequestError('Unable to modify pending order', error)
    const message = acknowledged ? 'Modification acknowledged, but refreshing failed. Check broker status before retrying.'
      : error.response?.data?.message || (uncertain
        ? 'Modification status is uncertain. Check broker status before retrying.'
        : 'Unable to modify the order. Refresh broker status before retrying.')
    toastMessage.value = message
    if (error.response?.status >= 500 || uncertain) {
      try {
        await syncRiskRules()
        await refreshBrokerLots()
      } catch (refreshError) {
        logRequestError('Unable to refresh protection after a pending-order error', refreshError)
        toastMessage.value = `${message} Protection refresh failed; check broker status.`
      }
    }
    return false
  } finally {
    showToast.value = true
    protectionBusy.value.delete(symbol)
  }
}

const linking = new Map<string, Promise<void>>()
export const linkManualGroupStop = (order: BrokerOrder, lotId: string) => {
  const key = String(order.norenordno)
  const owned = stopsFor(String(order.tsym)).find(row => row.orderId === key)
  if (owned || linking.has(key)) return linking.get(key)
  const request = (async () => {
    try {
      await linkLotBrokerStop(lotId, key)
      await syncRiskRules()
      await refreshBrokerLots()
    } catch (error) {
      logRequestError('Unable to link manual group SL-LMT', error)
      toastMessage.value = error.response?.data?.message || 'Unable to link the group stop. Check broker status.'
      showToast.value = true
    } finally {
      linking.delete(key)
    }
  })()
  linking.set(key, request)
  return request
}
