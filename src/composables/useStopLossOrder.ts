import { computed, ref } from 'vue'
import axios from 'axios'
import { usesServerManagedAccount } from '@/config/profile'
import { logRequestError } from '@/api/requestError'
import { syncLots, updateLotProtection } from '@/api/lots'
import { placeOrder } from './useOrderManagement'
import { refreshBrokerLots } from './useLotPositions'
import { syncRiskRules } from './useRiskManagement'
import { getExchangeSegment, getProductTypeValue, getTransactionType } from './useTradeConfiguration'
import {
  selectedBroker, selectedCallStrike, selectedPutStrike, latestCallLTP, latestPutLTP,
  selectedProductType, selectedQuantity, stoplossValue, toastMessage, showToast
} from '@/stores/globalStore'

export const stopLossPrices = (ltp: number, points: number, entrySide: string) => {
  if (!Number.isFinite(ltp) || ltp <= 0 || !Number.isFinite(points) || points <= 0) {
    throw new Error('A current option LTP and positive stop-loss points are required')
  }
  const direction = getTransactionType(entrySide) === 'B' ? -1 : 1
  const triggerPrice = Number((ltp + direction * points).toFixed(2))
  const limitPrice = Number((triggerPrice + direction).toFixed(2))
  if (triggerPrice <= 0 || limitPrice <= 0) throw new Error('Stop-loss prices must be greater than zero')
  return { triggerPrice, limitPrice }
}

interface StopGroup {
  lotId: string
  groupId: string
  quantity: number
}

export const useStopLossOrder = () => {
  const triggerPrice = ref<number | string>('')
  const limitPrice = ref<number | string>('')
  const entrySide = ref('BUY')
  const optionType = ref('CALL')
  const strike = ref(selectedCallStrike.value)
  const groups = ref<StopGroup[]>([])
  const groupId = ref('')
  const busy = ref(false)
  const error = ref('')
  let context: { broker: string; account: string; symbol: string; exchange: string; product: string; quantity: number } | null = null
  const managed = computed(() => usesServerManagedAccount && selectedBroker.value?.brokerName === 'Flattrade')
  const priceError = computed(() => {
    const trigger = Number(triggerPrice.value)
    const limit = Number(limitPrice.value)
    if (!Number.isFinite(trigger) || trigger <= 0) return 'Enter a positive SL trigger price.'
    if (!Number.isFinite(limit) || limit <= 0) return 'Enter a positive SL limit price.'
    const direction = getTransactionType(entrySide.value) === 'B' ? -1 : 1
    if (direction * (limit - trigger) < 0) return 'SL limit must be below the trigger for SELL, or above it for BUY.'
    if (managed.value && Math.abs(limit - trigger - direction) > 0.001) {
      return 'Managed SL limit must be exactly ₹1 beyond the trigger.'
    }
    return ''
  })
  const valid = computed(() => !busy.value && !error.value && !priceError.value &&
    (!managed.value || groups.value.some(group => group.groupId === groupId.value)))
  const notify = (message: string) => {
    toastMessage.value = message
    showToast.value = true
  }
  const captureContext = () => ({
    broker: selectedBroker.value?.brokerName,
    account: selectedBroker.value?.clientId,
    symbol: (optionType.value === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value)?.tradingSymbol,
    exchange: getExchangeSegment(),
    product: getProductTypeValue(selectedProductType.value),
    quantity: Number(selectedQuantity.value)
  })
  const open = async (side: string, option: string) => {
    if (busy.value) return
    entrySide.value = side
    optionType.value = option
    strike.value = option === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value
    groups.value = []
    groupId.value = ''
    triggerPrice.value = ''
    limitPrice.value = ''
    error.value = ''
    busy.value = true
    context = captureContext()
    try {
      if (usesServerManagedAccount && selectedBroker.value?.brokerName !== 'Flattrade') {
        throw new Error('Managed stop-loss orders require Flattrade')
      }
      if (!strike.value?.tradingSymbol || !strike.value?.securityId) throw new Error('Select an option strike first')
      const prices = stopLossPrices(Number(option === 'CALL' ? latestCallLTP.value : latestPutLTP.value),
        Number(stoplossValue.value), side)
      triggerPrice.value = prices.triggerPrice
      limitPrice.value = prices.limitPrice
      if (managed.value) {
        const { lots } = await syncLots()
        const grouped = new Map<string, StopGroup>()
        for (const lot of lots) {
          if (lot.symbol !== context.symbol || lot.exchange !== context.exchange ||
              lot.productType !== context.product || Number(lot.remainingQuantity) <= 0 ||
              ![side, getTransactionType(side) === 'B' ? 'long' : 'short'].includes(lot.side)) continue
          const id = lot.entryOrderId || `legacy:${lot.lotId}`
          const group = grouped.get(id) ?? { lotId: lot.lotId, groupId: id, quantity: 0 }
          group.quantity += Number(lot.remainingQuantity)
          grouped.set(id, group)
        }
        groups.value = [...grouped.values()].filter(group => group.quantity === context.quantity)
        if (!groups.value.length) throw new Error('No verified open group matches this side and quantity. Select its quantity or use the position SL control.')
        if (groups.value.length === 1) groupId.value = groups.value[0].groupId
      }
    } catch (cause) {
      logRequestError('Unable to prepare stop-loss order', cause)
      error.value = cause instanceof Error ? cause.message : 'Unable to prepare stop-loss order'
      notify(error.value)
    } finally {
      busy.value = false
    }
  }
  const submit = async () => {
    if (!valid.value) {
      notify(error.value || priceError.value || 'Select a protected group before placing the order.')
      return false
    }
    if (JSON.stringify(context) !== JSON.stringify(captureContext())) {
      error.value = 'Broker, strike, product or quantity changed. Close and reopen this dialog.'
      notify(error.value)
      return false
    }
    busy.value = true
    try {
      if (!managed.value) {
        return await placeOrder(getTransactionType(entrySide.value) === 'B' ? 'SELL' : 'BUY', optionType.value,
          { triggerPrice: Number(triggerPrice.value), limitPrice: Number(limitPrice.value) })
      }
      const group = groups.value.find(item => item.groupId === groupId.value)
      await updateLotProtection(group.lotId, { stopLoss: Number(triggerPrice.value) })
      notify('Stop-loss submitted/updated. Check confirmed broker status; a triggered limit may remain unfilled.')
      await Promise.all([refreshBrokerLots(), syncRiskRules()])
      return true
    } catch (cause) {
      logRequestError('Unable to submit stop-loss order', cause)
      notify(axios.isAxiosError(cause) && typeof cause.response?.data?.message === 'string'
        ? cause.response.data.message
        : 'Stop-loss status could not be confirmed. Check broker status before retrying.')
      return false
    } finally {
      busy.value = false
    }
  }
  return { triggerPrice, limitPrice, entrySide, optionType, strike, groups, groupId, busy, error, priceError, valid, open, submit }
}
