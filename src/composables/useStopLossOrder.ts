import { computed, ref, watch } from 'vue'
import { logRequestError } from '@/api/requestError'
import { submitStopLossOrder } from './useOrderManagement'
import { getExchangeSegment, getProductTypeValue, getTransactionType, selectedLots } from './useTradeConfiguration'
import { formatTradingSymbol } from './useFormatters'
import type { BrokerPosition, SymbolStrike } from '@/types/domain'
import {
  selectedBroker, selectedCallStrike, selectedPutStrike, optionLTPQuotes,
  selectedProductType, selectedMasterSymbol, selectedExchange, quantities, allSymbolsData,
  stoplossValue, toastMessage, showToast, positionLTPQuotes, defaultCallSecurityId, defaultPutSecurityId,
  wsConnectionState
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
  const symbolLabel = computed(() => formatTradingSymbol(strike.value.tradingSymbol))
  const quantity = computed(() => Number(lots.value) * lotSize.value)
  const position = ref<BrokerPosition | null>(null)
  const active = ref(false)
  const triggerEdited = ref(false)
  let initialPoints = 0
  let groupId: string | null = null
  let context: { broker: string; account: string; symbol: string; exchange: string; product: string } | null = null
  const captureContext = () => ({
    broker: selectedBroker.value?.brokerName,
    account: selectedBroker.value?.clientId,
    symbol: position.value?.tsym ?? (optionType.value === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value)?.tradingSymbol,
    exchange: position.value ? position.value.exch : getExchangeSegment(),
    product: position.value ? position.value.prd : getProductTypeValue(selectedProductType.value)
  })
  const positivePrice = (value: unknown) => {
    const price = Number(value)
    return Number.isFinite(price) && price > 0 ? price : null
  }
  const ltp = computed(() => {
    if (!active.value || !context || wsConnectionState.value !== 'connected' ||
        selectedBroker.value?.brokerName !== context.broker ||
        selectedBroker.value?.clientId !== context.account) return null
    const symbol = strike.value.tradingSymbol
    if (position.value && symbol) {
      const quote = positionLTPQuotes.value[symbol]
      if (quote && quote.exchange === context.exchange && quote.broker === context.broker &&
          quote.account === context.account) return positivePrice(quote.price)
    }
    const selected = optionType.value === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value
    const subscribedId = optionType.value === 'CALL' ? defaultCallSecurityId.value : defaultPutSecurityId.value
    if (selectedExchange.value !== context.exchange || !strike.value.securityId ||
        selected?.tradingSymbol !== symbol || String(selected.securityId) !== String(strike.value.securityId) ||
        String(subscribedId) !== String(strike.value.securityId)) return null
    const quote = optionLTPQuotes.value[optionType.value === 'CALL' ? 'CALL' : 'PUT']
    if (!quote || quote.symbol !== symbol || quote.exchange !== context.exchange ||
        quote.broker !== context.broker || quote.account !== context.account ||
        quote.securityId !== String(strike.value.securityId)) return null
    return positivePrice(quote.price)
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
  const prepare = () => {
    active.value = false
    limitEditing.value = false
    triggerEdited.value = false
    triggerPrice.value = ''
    limitPrice.value = ''
    error.value = ''
    context = null
    try {
      context = captureContext()
      if (!strike.value.tradingSymbol || !Number.isSafeInteger(lotSize.value) || lotSize.value <= 0 ||
          !['NFO', 'BFO'].includes(context.exchange) || !['I', 'M'].includes(context.product)) {
        throw new Error('Contract symbol, lot size, exchange or product is unavailable. Refresh contract data.')
      }
      initialPoints = Number(stoplossValue.value)
      active.value = true
      const referencePrice = ltp.value ?? positivePrice(position.value?.lp)
      if (!Number.isFinite(initialPoints) || initialPoints <= 0) {
        notify('Default stop-loss points are unavailable. Enter the trigger price manually.')
      } else if (referencePrice != null) {
        const prices = stopLossPrices(referencePrice, initialPoints, entrySide.value)
        triggerPrice.value = prices.triggerPrice
        limitPrice.value = prices.limitPrice
      }
    } catch (cause) {
      logRequestError('Unable to prepare stop-loss order', cause)
      error.value = cause instanceof Error ? cause.message : 'Unable to prepare stop-loss order'
      notify(error.value)
    }
  }
  const open = (side: string, option: string) => {
    if (busy.value) return
    position.value = null
    groupId = null
    entrySide.value = side
    optionType.value = option
    strike.value = { ...(option === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value) }
    lotSize.value = Number(strike.value.lotSize ?? quantities.value[selectedMasterSymbol.value]?.lotSize)
    lots.value = selectedLots.value
    prepare()
  }
  const openPosition = (current: BrokerPosition, openQuantity = Math.abs(Number(current.netqty ?? current.netQty)),
    selectedGroupId?: string) => {
    if (busy.value) return
    position.value = { ...current }
    groupId = selectedGroupId ?? null
    entrySide.value = Number(current.netqty ?? current.netQty) > 0 ? 'BUY' : 'SELL'
    optionType.value = /PE$|P\d+$/.test(current.tsym) ? 'PUT' : 'CALL'
    const contract = Object.values(allSymbolsData).flatMap(data => [
      ...(Array.isArray(data?.callStrikes) ? data.callStrikes : []),
      ...(Array.isArray(data?.putStrikes) ? data.putStrikes : [])
    ])
      .find(item => item.tradingSymbol === current.tsym)
    strike.value = { ...contract, tradingSymbol: current.tsym,
      securityId: contract?.securityId ?? (current.token ? String(current.token) : undefined) }
    lotSize.value = [current.ls, contract?.lotSize].map(Number)
      .find(size => Number.isSafeInteger(size) && size > 0) ?? 0
    lots.value = openQuantity / lotSize.value
    prepare()
  }
  watch(ltp, (price) => {
    if (price == null || triggerEdited.value || triggerPrice.value !== '' ||
        !Number.isFinite(initialPoints) || initialPoints <= 0) return
    try {
      triggerPrice.value = stopLossPrices(price, initialPoints, entrySide.value).triggerPrice
    } catch (cause) {
      logRequestError('Stop-loss default prices unavailable', cause)
      error.value = cause instanceof Error ? cause.message : 'Unable to calculate stop-loss prices'
      notify(error.value)
    }
  }, { flush: 'sync' })
  watch(triggerPrice, (trigger) => {
    if (!limitEditing.value) {
      const triggerValue = Number(trigger)
      limitPrice.value = Number.isFinite(triggerValue) && triggerValue > 0
        ? Number(Math.max(0.05, triggerValue - 1).toFixed(2)) : ''
    }
  }, { flush: 'sync' })
  watch(limitEditing, (editing) => {
    if (!editing) {
      const triggerValue = Number(triggerPrice.value)
      if (Number.isFinite(triggerValue) && triggerValue > 0) {
        limitPrice.value = Number(Math.max(0.05, triggerValue - 1).toFixed(2))
      }
    }
  }, { flush: 'sync' })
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
    busy, error, priceError, lotsError, valid, open, openPosition, submit, limitEditing, ltp,
    markTriggerEdited: () => { triggerEdited.value = true } }
}
