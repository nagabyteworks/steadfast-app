import { computed, ref, watch } from 'vue'
import { logRequestError } from '@/api/requestError'
import { submitStopLossOrder } from './useOrderManagement'
import { getExchangeSegment, getProductTypeValue, getTransactionType, selectedLots } from './useTradeConfiguration'
import { formatTradingSymbol } from './useFormatters'
import type { BrokerPosition, SymbolStrike } from '@/types/domain'
import {
  selectedBroker, selectedCallStrike, selectedPutStrike, latestCallLTP, latestPutLTP,
  selectedProductType, selectedMasterSymbol, quantities, allSymbolsData,
  stoplossValue, toastMessage, showToast, positionLTPs
} from '@/stores/globalStore'

export const stopLossPrices = (ltp: number, points: number, entrySide: string) => {
  if (!Number.isFinite(ltp) || ltp <= 0 || !Number.isFinite(points) || points <= 0) {
    throw new Error('A current option LTP and positive stop-loss points are required')
  }
  const isSellStop = getTransactionType(entrySide) === 'B'
  const triggerPrice = Number((isSellStop ? Math.max(ltp - points, 1) : ltp + points).toFixed(2))
  const limitPrice = Number(Math.max(0.05, triggerPrice - 1).toFixed(2))
  return { triggerPrice, limitPrice }
}

export const useStopLossOrder = () => {
  const triggerPrice = ref<number | string>('')
  const limitPrice = ref<number | string>('')
  const lots = ref<number | string>(1)
  const lotSize = ref(0)
  const entrySide = ref('BUY')
  const optionType = ref('CALL')
  const strike = ref<SymbolStrike>({})
  const busy = ref(false)
  const error = ref('')
  const limitEditing = ref(false)
  const ltp = ref<number | null>(null)
  const symbolLabel = computed(() => formatTradingSymbol(strike.value.tradingSymbol))
  const quantity = computed(() => Number(lots.value) * lotSize.value)
  let position: BrokerPosition | null = null
  let groupId: string | null = null
  let context: { broker: string; account: string; symbol: string; exchange: string; product: string } | null = null
  const captureContext = () => ({
    broker: selectedBroker.value?.brokerName,
    account: selectedBroker.value?.clientId,
    symbol: position?.tsym ?? (optionType.value === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value)?.tradingSymbol,
    exchange: position ? position.exch : getExchangeSegment(),
    product: position ? position.prd : getProductTypeValue(selectedProductType.value)
  })
  const priceError = computed(() => {
    const trigger = Number(triggerPrice.value)
    const limit = Number(limitPrice.value)
    if (!Number.isFinite(trigger) || trigger <= 0) return 'Enter a positive SL trigger price.'
    if (!Number.isFinite(limit) || limit <= 0) return 'Enter a positive SL limit price.'
    if (getTransactionType(entrySide.value) === 'B') {
      if (limit >= trigger) return 'SL limit must be below the trigger for SELL protection.'
    } else if (limit < trigger && Number((trigger - limit).toFixed(2)) !== 1) {
      return 'SL limit must be above the trigger or exactly 1 point below it.'
    }
    return ''
  })
  const lotsError = computed(() => Number.isSafeInteger(Number(lots.value)) && Number(lots.value) > 0 &&
    Number.isSafeInteger(quantity.value) && quantity.value > 0 ? '' : 'Enter a positive whole number of contract lots.')
  const valid = computed(() => !busy.value && !error.value && !priceError.value && !lotsError.value)
  const notify = (message: string) => { toastMessage.value = message; showToast.value = true }
  const prepare = (currentLtp: number) => {
    triggerPrice.value = ''
    limitPrice.value = ''
    error.value = ''
    try {
      context = captureContext()
      if (!strike.value.tradingSymbol || !Number.isSafeInteger(lotSize.value) || lotSize.value <= 0 ||
          !['NFO', 'BFO'].includes(context.exchange) || !['I', 'M'].includes(context.product)) {
        throw new Error('Contract symbol, lot size, exchange or product is unavailable. Refresh contract data.')
      }
      try {
        const prices = stopLossPrices(currentLtp, Number(stoplossValue.value), entrySide.value)
        triggerPrice.value = prices.triggerPrice
        limitPrice.value = prices.limitPrice
        ltp.value = Number.isFinite(currentLtp) && currentLtp > 0 ? currentLtp : null
        limitEditing.value = false
      } catch (cause) {
        logRequestError('Stop-loss default prices unavailable', cause)
        notify('Default stop-loss prices are unavailable. Enter the trigger and limit prices manually.')
      }
    } catch (cause) {
      logRequestError('Unable to prepare stop-loss order', cause)
      error.value = cause instanceof Error ? cause.message : 'Unable to prepare stop-loss order'
      notify(error.value)
    }
  }
  const open = (side: string, option: string) => {
    if (busy.value) return
    position = null
    groupId = null
    entrySide.value = side
    optionType.value = option
    strike.value = { ...(option === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value) }
    lotSize.value = Number(strike.value.lotSize ?? quantities.value[selectedMasterSymbol.value]?.lotSize)
    lots.value = selectedLots.value
    prepare(Number(option === 'CALL' ? latestCallLTP.value : latestPutLTP.value))
  }
  const openPosition = (current: BrokerPosition, openQuantity = Math.abs(Number(current.netqty ?? current.netQty)),
    selectedGroupId?: string) => {
    if (busy.value) return
    position = { ...current }
    groupId = selectedGroupId ?? null
    entrySide.value = Number(current.netqty ?? current.netQty) > 0 ? 'BUY' : 'SELL'
    optionType.value = /PE$|P\d+$/.test(current.tsym) ? 'PUT' : 'CALL'
    const contract = Object.values(allSymbolsData).flatMap(data => [...data.callStrikes, ...data.putStrikes])
      .find(item => item.tradingSymbol === current.tsym)
    strike.value = { ...contract, tradingSymbol: current.tsym }
    lotSize.value = Number(current.ls ?? contract?.lotSize)
    lots.value = openQuantity / lotSize.value
    prepare(Number(positionLTPs.value[current.tsym] ?? current.lp))
  }
  watch(triggerPrice, (trigger) => {
    if (!limitEditing.value) {
      const triggerValue = Number(trigger)
      if (Number.isFinite(triggerValue) && triggerValue > 0) {
        limitPrice.value = Number(Math.max(0.05, triggerValue - 1).toFixed(2))
      }
    }
  })
  watch(limitEditing, (editing) => {
    if (!editing) {
      const triggerValue = Number(triggerPrice.value)
      if (Number.isFinite(triggerValue) && triggerValue > 0) {
        limitPrice.value = Number(Math.max(0.05, triggerValue - 1).toFixed(2))
      }
    }
  })
  const submit = async () => {
    if (busy.value) return false
    if (!valid.value) {
      notify(error.value || priceError.value || lotsError.value)
      return false
    }
    if (JSON.stringify(context) !== JSON.stringify(captureContext())) {
      error.value = 'Broker, strike or product changed. Close and reopen this dialog.'
      notify(error.value)
      return false
    }
    busy.value = true
    try {
      return await submitStopLossOrder({
        strike: strike.value, optionType: optionType.value,
        transactionType: getTransactionType(entrySide.value) === 'B' ? 'SELL' : 'BUY',
        exchange: context.exchange, product: context.product, quantity: quantity.value, lotSize: lotSize.value,
        triggerPrice: Number(triggerPrice.value), limitPrice: Number(limitPrice.value), groupId
      })
    } finally {
      busy.value = false
    }
  }
  return { triggerPrice, limitPrice, lots, quantity, entrySide, optionType, strike, symbolLabel,
    busy, error, priceError, lotsError, valid, open, openPosition, submit, limitEditing, ltp }
}
