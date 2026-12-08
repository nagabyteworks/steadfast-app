import { usesServerManagedAccount } from '@/config/profile'
import axios from 'axios'
import qs from 'qs'
import { logRequestError } from '@/api/requestError'
import { brokerLots } from '@/composables/useLotPositions'

// Global State
import {
  BASE_URL,
  selectedCallStrike,
  selectedPutStrike,
  quantities,
  selectedMasterSymbol,
  selectedOrderType,
  selectedQuantity,
  selectedBroker,
  selectedProductType,
  token,
  toastMessage,
  showToast,
  flatTradePositionBook,
  flattradePositionsStale,
  shoonyaPositionBook,
  flatOrderBook,
  shoonyaOrderBook,
  pendingManualStopGroups,
  manualStopOrderGroupKey,
  selectedExchange,
  stoplossValue,
  targetValue,
  targetTrailValue,
  limitPrice,
  selectedFlattradePositionsSet,
  selectedShoonyaPositionsSet,
  latestCallLTP,
  latestPutLTP,
  positionLTPs
} from '@/stores/globalStore'

// Trade Configuration Composables
import { getExchangeSegment, getProductTypeValue } from '@/composables/useTradeConfiguration'

// Order Management Composables
import { selectedLots, getTransactionType } from '@/composables/useTradeConfiguration'

// Portfolio Management Composables
import {
  updateOrdersAndPositions,
  updateFundLimits,
  findNewPosition,
  getSymbol,
  fetchFlattradeOrdersTradesBook,
  fetchShoonyaOrdersTradesBook
} from '@/composables/usePositionManagement'

import { requiresManagedExit, protectionBusy } from '@/stores/brokerProtection'
import type { SymbolStrike } from '@/types/domain'

const getCurrentLTP = (optionType) => {
  const price = Number(optionType === 'CALL' ? latestCallLTP.value : latestPutLTP.value)
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error('Current option price is unavailable; order was not sent')
  }
  return price
}
// Flattrade rejects MKT orders from the API (ALGO_CHK), so a "market" order is sent as a
// limit order priced through the market by a small buffer.
const MAX_LOTS = 10
const MARKET_BUFFER = 0.02
export const marketableLimitPrice = (ltp, transactionType) => {
  const price = Number(ltp)
  if (!Number.isFinite(price) || price <= 0) {
    throw new Error('Current price is unavailable; order was not sent')
  }
  const selling = transactionType === 'S' || transactionType === 'SELL'
  const ticks = (price * (selling ? 1 - MARKET_BUFFER : 1 + MARKET_BUFFER)) / 0.05
  return Math.max(0.05, (selling ? Math.floor(ticks) : Math.ceil(ticks)) * 0.05).toFixed(2)
}
export const prepareOrderPayload = (
  transactionType,
  drvOptionType,
  selectedStrike,
  exchangeSegment,
  stopOrder?: { triggerPrice: number; limitPrice: number }
) => {
  let price = '0'
  let priceType = 'MKT'

  if (!stopOrder) switch (selectedOrderType.value) {
    case 'LMT':
      price = limitPrice.value.toString()
      priceType = 'LMT'
      break
    case 'LMT_LTP':
      price = getCurrentLTP(drvOptionType).toString()
      priceType = 'LMT'
      break
    default:
      if (selectedBroker.value?.brokerName === 'Flattrade') {
        price = marketableLimitPrice(getCurrentLTP(drvOptionType), transactionType)
        priceType = 'LMT'
      }
  }

  const commonPayload = {
    uid: selectedBroker.value.clientId,
    actid: selectedBroker.value.clientId,
    exch: exchangeSegment,
    tsym: selectedStrike.tradingSymbol,
    qty: selectedQuantity.value.toString(),
    prc: price,
    prd: getProductTypeValue(selectedProductType.value),
    trantype: getTransactionType(transactionType),
    prctyp: priceType,
    ret: 'DAY',
    ordersource: 'API'
  }
  if (stopOrder) {
    if (!Number.isFinite(stopOrder.triggerPrice) || stopOrder.triggerPrice <= 0 ||
        !Number.isFinite(stopOrder.limitPrice) || stopOrder.limitPrice <= 0 ||
        (getTransactionType(transactionType) === 'S'
          ? stopOrder.limitPrice > stopOrder.triggerPrice
          : stopOrder.limitPrice < stopOrder.triggerPrice &&
            Number((stopOrder.triggerPrice - stopOrder.limitPrice).toFixed(2)) !== 1)) {
      throw new Error('Invalid stop-loss limit or trigger price')
    }
    Object.assign(commonPayload, {
      prc: stopOrder.limitPrice.toFixed(2), prctyp: 'SL-LMT',
      trgprc: stopOrder.triggerPrice.toFixed(2)
    })
  }

  switch (selectedBroker.value?.brokerName) {
    case 'Flattrade':
      return {
        ...commonPayload
        // Add any additional fields specific to Flattrade here
      }
    case 'Shoonya':
      return {
        ...commonPayload
        // Add any additional fields specific to Shoonya here
      }
    default:
      throw new Error('Unsupported broker')
  }
}
export const submitStopLossOrder = async (details: {
  strike: SymbolStrike; optionType: string; transactionType: string; exchange: string;
  product: string; quantity: number; lotSize?: number; triggerPrice: number; limitPrice: number;
  groupId?: string | null;
}) => {
  let requestInFlight = false
  let acknowledged = false
  try {
    if (!Number.isSafeInteger(details.quantity) || details.quantity <= 0) {
      throw new Error('Enter a positive whole-contract lot quantity')
    }
    const order = prepareOrderPayload(details.transactionType, details.optionType, details.strike,
      details.exchange, details)
    order.qty = String(details.quantity)
    order.prd = getProductTypeValue(details.product)
    const broker = selectedBroker.value?.brokerName
    if (!['Flattrade', 'Shoonya'].includes(broker)) throw new Error('Unsupported broker')
    const brokerPath = broker === 'Flattrade' ? 'flattrade' : 'shoonya'
    const payload = broker === 'Flattrade' && details.lotSize ? { ...order, lotSize: String(details.lotSize) } : order
    const credential = localStorage.getItem(broker === 'Flattrade' ? 'FLATTRADE_API_TOKEN' : 'SHOONYA_API_TOKEN')
    const groupMembers = broker === 'Flattrade' && details.groupId
      ? brokerLots.value.filter(lot => (lot.entryOrderId || `legacy:${lot.lotId}`) === details.groupId &&
          lot.symbol === details.strike.tradingSymbol && lot.exchange === details.exchange &&
          lot.productType === order.prd && lot.remainingQuantity > 0)
      : []
    const groupLot = groupMembers.reduce((sum, lot) => sum + lot.remainingQuantity, 0) === details.quantity
      ? groupMembers[0] : undefined
    requestInFlight = true
    const response = await axios.post(`${BASE_URL}/${brokerPath}/placeOrder`,
      qs.stringify(payload), {
        headers: {
          ...(!usesServerManagedAccount && { Authorization: `Bearer ${credential}` }),
          ...(groupLot && { 'X-Steadfast-Lot-Id': groupLot.lotId }),
          'Content-Type': 'application/x-www-form-urlencoded'
        }
      })
    if (response?.data?.stat !== 'Ok' || typeof response.data.norenordno !== 'string' || !response.data.norenordno.trim()) {
      requestInFlight = false
      throw new Error(response?.data?.stat === 'Not_Ok' && typeof response.data.emsg === 'string'
        ? `Broker rejected the stop order: ${response.data.emsg}`
        : 'Stop order status is uncertain. Check broker status before retrying.')
    }
    requestInFlight = false
    acknowledged = true
    if (details.groupId && selectedBroker.value?.clientId) {
      const orderIds = Array.isArray(response.data.orders)
        ? response.data.orders.map(order => order?.orderId).filter((orderId): orderId is string =>
          typeof orderId === 'string' && !!orderId.trim())
        : [response.data.norenordno]
      for (const orderId of orderIds) {
        pendingManualStopGroups.value[manualStopOrderGroupKey(broker, selectedBroker.value.clientId, orderId)] =
          details.groupId
      }
    }
    toastMessage.value = 'Stop order submitted. Check broker status; a triggered limit may remain unfilled.'
    showToast.value = true
    await updateOrdersAndPositions()
    return true
  } catch (error) {
    logRequestError('Unable to submit stop order', error)
    toastMessage.value = acknowledged ? 'Stop order acknowledged, but refreshing broker status failed. Check broker status before retrying.'
      : typeof error.response?.data?.message === 'string' ? error.response.data.message
      : requestInFlight ? 'Stop order status is uncertain. Check broker status before retrying.'
      : error.message || 'Unable to submit stop order.'
    showToast.value = true
    return false
  }
}
export const placeOrder = async (transactionType, drvOptionType, stopOrder?: { triggerPrice: number; limitPrice: number }) => {
  let acknowledgedLots = 0
  let requestInFlight = false
  try {
    if (stopOrder && usesServerManagedAccount) {
      throw new Error('Use the stop-loss order dialog for SL-LMT orders')
    }
    let selectedStrike =
      drvOptionType === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value

    if (!selectedStrike || !selectedStrike.tradingSymbol || !selectedStrike.securityId) {
      throw new Error(`Selected ${drvOptionType.toLowerCase()} strike is not properly defined`)
    }

    const exchangeSegment = getExchangeSegment()
    const previousPositionStale = selectedBroker.value?.brokerName === 'Flattrade' && flattradePositionsStale.value
    if (usesServerManagedAccount && !['NFO', 'BFO'].includes(exchangeSegment)) {
      throw new Error('Server-managed live orders are limited to NSE and BSE index derivatives')
    }

    if (!Number.isFinite(Number(stoplossValue.value)) || Number(stoplossValue.value) <= 0) {
      throw new Error('Stop-loss must be greater than zero points')
    }
    if (!Number.isFinite(Number(targetValue.value)) || Number(targetValue.value) <= 0) {
      throw new Error('Target must be greater than zero points')
    }
    const trailPoints = Number(targetTrailValue.value)
    if (!Number.isFinite(trailPoints) || trailPoints < 0.01 ||
        Math.abs(trailPoints * 100 - Math.round(trailPoints * 100)) > 1e-6) {
      throw new Error('Target trailing step must be greater than zero and specified in paise')
    }

    const instrument = quantities.value[selectedMasterSymbol.value]
    const liveLotSize = Number(selectedStrike.lotSize)
    if (usesServerManagedAccount && (!Number.isSafeInteger(liveLotSize) || liveLotSize <= 0)) {
      throw new Error('NSE contract lot size is unavailable; order was not sent')
    }
    const freezeLimit = usesServerManagedAccount ? MAX_LOTS : instrument.freezeLimit
    const orderLots = selectedLots.value
    const fullOrderQuantity = usesServerManagedAccount ? orderLots * liveLotSize : selectedQuantity.value
    if (usesServerManagedAccount) {
      selectedQuantity.value = fullOrderQuantity
    }

    const managed = usesServerManagedAccount && selectedBroker.value?.brokerName === 'Flattrade'
    const tsym = selectedStrike.tradingSymbol
    const position = managed && flatTradePositionBook.value.find(p => p.tsym === tsym &&
      p.exch === exchangeSegment && p.prd === getProductTypeValue(selectedProductType.value))
    const open = Number(position?.netqty ?? position?.netQty ?? 0)
    const reducing = open * (getTransactionType(transactionType) === 'B' ? 1 : -1) < 0
    if (reducing && requiresManagedExit(tsym)) {
      throw new Error('Use the position Exit control to coordinate this exit with its broker protection.')
    }
    if (reducing && managed && fullOrderQuantity > Math.abs(open)) {
      throw new Error('Close the existing position before entering the opposite side with target trailing.')
    }
    const brokerProtection = managed && !reducing
    if (brokerProtection && (!Number.isFinite(Number(stoplossValue.value)) || Number(stoplossValue.value) <= 0)) {
      throw new Error('Set a positive stop-loss distance for the default-On broker SL-LMT orders')
    }
    const trailHeaders = brokerProtection ? {
      'X-Steadfast-Target-Trail': JSON.stringify({
        stopPoints: Number(stoplossValue.value), targetPoints: Number(targetValue.value),
        targetTrailing: true, trailPoints: Number(targetTrailValue.value), monitor: 'server'
      })
    } : {}

    let remainingLots = orderLots

    while (remainingLots > 0) {
      const lotsToPlace = Math.min(remainingLots, freezeLimit)
      const quantityToPlace = usesServerManagedAccount
        ? lotsToPlace * liveLotSize
        : lotsToPlace * instrument.lotSize

      const orderData = prepareOrderPayload(
        transactionType,
        drvOptionType,
        selectedStrike,
        exchangeSegment,
        stopOrder
      )
      orderData.qty = quantityToPlace.toString()

      // Handle dynamic price updates for LMT_LTP
      if (!stopOrder && ['LMT_LTP'].includes(selectedOrderType.value)) {
        const currentLTP = getCurrentLTP(drvOptionType)
        orderData.prc = currentLTP.toString()
      }

      let response
      requestInFlight = true
      if (selectedBroker.value?.brokerName === 'Flattrade') {
        const FLATTRADE_API_TOKEN = usesServerManagedAccount ? null : localStorage.getItem('FLATTRADE_API_TOKEN')
        const payload = qs.stringify(orderData)
        response = await axios.post(`${BASE_URL}/flattrade/placeOrder`, payload, {
          headers: {
            ...(!usesServerManagedAccount && { Authorization: `Bearer ${FLATTRADE_API_TOKEN}` }),
            ...trailHeaders,
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        })
      } else if (selectedBroker.value?.brokerName === 'Shoonya') {
        const SHOONYA_API_TOKEN = localStorage.getItem('SHOONYA_API_TOKEN')
        const payload = qs.stringify(orderData)
        response = await axios.post(`${BASE_URL}/shoonya/placeOrder`, payload, {
          headers: {
            Authorization: `Bearer ${SHOONYA_API_TOKEN}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        })
      } else {
        requestInFlight = false
        throw new Error('Unsupported broker')
      }

      if (response?.data?.stat !== 'Ok' || !response.data.norenordno) {
        requestInFlight = false
        const brokerMessage = response?.data?.stat === 'Not_Ok' && typeof response.data.emsg === 'string'
          ? response.data.emsg.trim()
          : ''
        throw new Error(brokerMessage
          ? `Broker rejected the order: ${brokerMessage}`
          : 'Order status is uncertain; automatic reconciliation is in progress. Do not retry yet.')
      }
      requestInFlight = false
      console.log(`Placed order for ${lotsToPlace} lots (${quantityToPlace} quantity)`)
      remainingLots -= lotsToPlace
      acknowledgedLots += lotsToPlace

      // Add a small delay between orders for LMT_LTP to get updated LTP
      if (!stopOrder && ['LMT_LTP'].includes(selectedOrderType.value)) {
        await new Promise((resolve) => setTimeout(resolve, 500))
      }
    }

    console.log(
      `All orders submitted. Total: ${acknowledgedLots} lots (${fullOrderQuantity} quantity)`
    )
    toastMessage.value = `Order(s) submitted for ${acknowledgedLots} lots. Broker status synchronizes automatically.`
    showToast.value = true

    // Add a delay before fetching updated data
    await new Promise((resolve) => setTimeout(resolve, 1000))

    // Update both orders and positions
    await updateOrdersAndPositions()

    // Find the new position after updating positions
    const newPosition = findNewPosition(selectedStrike.tradingSymbol)
    if (selectedBroker.value?.brokerName === 'Flattrade' &&
        (previousPositionStale || flattradePositionsStale.value)) {
      toastMessage.value = 'Order submitted; position data is stale, and status is recovering automatically.'
      showToast.value = true
      await updateFundLimits()
      return true
    }
    const exitTicket = reducing && fullOrderQuantity <= Math.abs(open)
    const protectionArmed = brokerProtection || exitTicket

    if (managed && !protectionArmed && (!newPosition || !Number(newPosition.netqty ?? newPosition.netQty))) {
      toastMessage.value = 'Order accepted; waiting for the Flattrade position before server-side stop-loss/target automation can arm.'
      showToast.value = true
    }

    // Update fund limits
    await updateFundLimits()
    return true
  } catch (error) {
    logRequestError('Error placing order', error)
    if (acknowledgedLots > 0) {
      toastMessage.value = 'An order was submitted; automatic order and position reconciliation is in progress. Do not retry yet.'
    } else if (typeof error.response?.data?.message === 'string') {
      toastMessage.value = error.response.data.message
    } else if (requestInFlight) {
      toastMessage.value = 'Order status is uncertain; automatic reconciliation is in progress. Do not retry yet.'
    } else {
      toastMessage.value = error.message || 'Failed to place order.'
    }
    showToast.value = true
    return false
  }
}
export const placeOrderForPosition = async (transactionType, optionType, position) => {
  let requestInFlight = false
  let placedQuantity = 0
  try {
    const quantity = Math.abs(Number(position.netQty || position.netqty))
    const instrument = quantities.value[selectedMasterSymbol.value]
    const freezeLimit = usesServerManagedAccount
      ? Number(position.ls) * MAX_LOTS
      : instrument.freezeLimit * instrument.lotSize
    if (!Number.isSafeInteger(freezeLimit) || freezeLimit <= 0) {
      throw new Error('Position lot size is unavailable; close order was not sent')
    }

    if (quantity === 0) {
      console.log('Quantity is zero, no order will be placed.')
      return
    }

    let remainingQuantity = quantity

    while (remainingQuantity > 0) {
      const quantityToPlace = Math.min(remainingQuantity, freezeLimit)

      let orderData
      if (
        selectedBroker.value?.brokerName === 'Flattrade' ||
        selectedBroker.value?.brokerName === 'Shoonya'
      ) {
        orderData = {
          uid: selectedBroker.value.clientId,
          actid: selectedBroker.value.clientId,
          exch: position.exch || (selectedExchange.value === 'NFO' ? 'NFO' : 'BFO'),
          tsym: position.tsym,
          qty: quantityToPlace.toString(),
          prc: '0',
          prd: position.prd,
          trantype: transactionType,
          prctyp: 'MKT',
          ret: 'DAY'
        }
        if (selectedBroker.value?.brokerName === 'Flattrade') {
          orderData.prc = marketableLimitPrice(positionLTPs.value[position.tsym] ?? position.lp, transactionType)
          orderData.prctyp = 'LMT'
        }
      }

      let response
      requestInFlight = true
      if (selectedBroker.value?.brokerName === 'Flattrade') {
        const FLATTRADE_API_TOKEN = usesServerManagedAccount ? null : localStorage.getItem('FLATTRADE_API_TOKEN')
        const payload = qs.stringify(orderData)
        response = await axios.post(`${BASE_URL}/flattrade/${usesServerManagedAccount ? 'exitOrder' : 'placeOrder'}`, payload, {
          headers: {
            ...(!usesServerManagedAccount && { Authorization: `Bearer ${FLATTRADE_API_TOKEN}` }),
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        })
      } else if (selectedBroker.value?.brokerName === 'Shoonya') {
        const SHOONYA_API_TOKEN = localStorage.getItem('SHOONYA_API_TOKEN')
        const payload = qs.stringify(orderData)
        response = await axios.post(`${BASE_URL}/shoonya/placeOrder`, payload, {
          headers: {
            Authorization: `Bearer ${SHOONYA_API_TOKEN}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          }
        })
      }

      if (response?.data?.stat !== 'Ok' || !response.data.norenordno) {
        requestInFlight = false
        throw new Error(response?.data?.stat === 'Not_Ok' && typeof response.data.emsg === 'string'
          ? `Broker rejected the exit: ${response.data.emsg}`
          : 'Exit status is uncertain. Check broker status before retrying.')
      }
      requestInFlight = false
      console.log(`Placed order for ${quantityToPlace} quantity`)

      remainingQuantity -= quantityToPlace
      placedQuantity += quantityToPlace
    }

    console.log(`All orders placed successfully. Total: ${placedQuantity} quantity`)
    toastMessage.value = `${getSymbol(position)}: EXITING`
    showToast.value = true

    // Add a delay before fetching updated data
    await new Promise((resolve) => setTimeout(resolve, 1000))

    // Update both orders and positions
    await updateOrdersAndPositions()

    // Update fund limits
    await updateFundLimits()
    return true
  } catch (error) {
    logRequestError('Failed to place order for position', error)
    toastMessage.value = placedQuantity > 0
      ? 'Some exit quantity was submitted. Check broker status before retrying.'
      : typeof error.response?.data?.message === 'string' ? error.response.data.message
      : requestInFlight ? 'Exit status is uncertain. Check broker status before retrying.'
      : error.message || 'Failed to submit the exit order.'
    showToast.value = true
    return false
  }
}
export const closePositionLots = async (position, lots?: number) => {
  const netqty = Number(position.netqty ?? position.netQty)
  if (!netqty) return
  const symbol = position.tsym
  if (protectionBusy.value.has(symbol)) {
    toastMessage.value = `${symbol}: request in progress. Check broker status before retrying.`
    showToast.value = true
    return false
  }
  protectionBusy.value.add(symbol)
  try {
    const lotSize = Number(position.ls)
    if (lots != null && (!Number.isSafeInteger(lots) || lots <= 0 ||
        !Number.isSafeInteger(lotSize) || lotSize <= 0 || lots * lotSize > Math.abs(netqty))) {
      throw new Error('Select a valid number of open contract lots to exit')
    }
    const requestedQuantity = lots != null ? lots * lotSize : Math.abs(netqty)
    const quantity = Math.min(Math.abs(netqty), requestedQuantity)
    const qty = String(Math.sign(netqty) * quantity)
    return await placeOrderForPosition(netqty > 0 ? 'S' : 'B', symbol.includes('C') ? 'CALL' : 'PUT',
      { ...position, netqty: qty, netQty: qty })
  } catch (error) {
    logRequestError('Unable to close position', error)
    toastMessage.value = error.message || 'Unable to close position.'
    showToast.value = true
    return false
  } finally {
    protectionBusy.value.delete(symbol)
  }
}
export const closePosition = (position) => closePositionLots(position)
export const closeAllPositions = async () => {
  try {
    let positionsClosed = false

    if (selectedBroker.value?.brokerName === 'Flattrade') {
      const sortedPositions = [...flatTradePositionBook.value].sort(
        (a, b) => Number(b.netqty) - Number(a.netqty)
      )
      for (const position of sortedPositions) {
        const netqty = Number(position.netqty)
        if (netqty !== 0) {
          if (!await closePosition(position)) return
          positionsClosed = true
        }
      }
    } else if (selectedBroker.value?.brokerName === 'Shoonya') {
      const sortedPositions = [...shoonyaPositionBook.value].sort(
        (a, b) => Number(b.netqty) - Number(a.netqty)
      )
      for (const position of sortedPositions) {
        const netqty = Number(position.netqty)
        if (netqty !== 0) {
          if (!await closePosition(position)) return
          positionsClosed = true
        }
      }
    }

    // Add a delay before fetching updated data
    await new Promise((resolve) => setTimeout(resolve, 1000))

    // Update both orders and positions
    await updateOrdersAndPositions()

    // Update fund limits
    await updateFundLimits()

    if (positionsClosed) {
      toastMessage.value = 'Close orders submitted. Broker status synchronizes automatically.'
    } else {
      toastMessage.value = `No positions to close for ${selectedBroker.value?.brokerName}`
    }
    showToast.value = true
  } catch (error) {
    logRequestError('Error closing positions', error)
    toastMessage.value = 'Failed to close all positions'
    showToast.value = true
  }
}
export const cancelOrder = async (order) => {
  const orderId = order.norenordno
  const orderStatus = order.status

  console.log(`Attempting to cancel order ${orderId} with status ${orderStatus}`)
  // console.log(`Broker: ${selectedBroker.value?.brokerName}`);

  if (!['OPEN', 'TRIGGER_PENDING', 'PARTIAL', 'PARTIALLY_FILLED', 'PARTIALLY FILLED'].includes(String(orderStatus).toUpperCase())) {
    throw new Error(`Order ${orderId} is not in a cancellable state. Refresh broker status.`)
  }

  try {
    let response
    if (selectedBroker.value?.brokerName === 'Flattrade') {
      const jKey = usesServerManagedAccount ? null : localStorage.getItem('FLATTRADE_API_TOKEN')
      const clientId = selectedBroker.value.clientId
      console.log(`Sending request to cancel Flattrade order ${orderId}`)
      response = await axios.post(
        `${BASE_URL}/flattrade/cancelOrder`,
        {
          norenordno: orderId,
          uid: clientId
        },
        {
          params: usesServerManagedAccount ? {} : {
            FLATTRADE_API_TOKEN: jKey
          }
        }
      )
    } else if (selectedBroker.value?.brokerName === 'Shoonya') {
      const jKey = localStorage.getItem('SHOONYA_API_TOKEN') || token.value
      const clientId = selectedBroker.value.clientId
      console.log(`Sending request to cancel Shoonya order ${orderId}`)
      response = await axios.post(
        `${BASE_URL}/shoonya/cancelOrder`,
        {
          norenordno: orderId,
          uid: clientId
        },
        {
          params: {
            SHOONYA_API_TOKEN: jKey
          }
        }
      )
    }
    if (response?.data?.stat !== 'Ok' || !response.data.result) {
      throw new Error('Broker did not acknowledge the cancellation')
    }
    console.log(`Cancellation request acknowledged for order ${orderId}.`)
    // Update fund limits
    await updateFundLimits()
  } catch (error) {
    logRequestError(`Failed to cancel order ${orderId}`, error)
    toastMessage.value = 'Failed to cancel order'
    showToast.value = true
    throw error // Rethrow to handle in cancelPendingOrders
  }
}
export const cancelPendingOrders = async () => {
  // Fetch orders based on the selected broker
  if (selectedBroker.value?.brokerName === 'Flattrade') {
    await fetchFlattradeOrdersTradesBook()
  } else if (selectedBroker.value?.brokerName === 'Shoonya') {
    await fetchShoonyaOrdersTradesBook()
  }

  let pendingOrders
  if (selectedBroker.value?.brokerName === 'Flattrade') {
    pendingOrders = flatOrderBook.value.filter((order) => order.status === 'OPEN')
  } else if (selectedBroker.value?.brokerName === 'Shoonya') {
    pendingOrders = shoonyaOrderBook.value.filter((order) => order.status === 'OPEN')
  } else {
    console.error('Unknown broker')
    return
  }

  const cancelPromises = pendingOrders.map((order) => cancelOrder(order))
  console.log(`Canceling pending orders for broker: ${selectedBroker.value?.brokerName}`) // placed here to prevent delay and debugging if required

  try {
    await Promise.all(cancelPromises)
    toastMessage.value = 'Cancellation requests submitted. Broker status synchronizes automatically.'
    showToast.value = true

    // Refresh the orders list based on the selected broker
    if (selectedBroker.value?.brokerName === 'Flattrade') {
      await fetchFlattradeOrdersTradesBook()
    } else if (selectedBroker.value?.brokerName === 'Shoonya') {
      await fetchShoonyaOrdersTradesBook()
    }
  } catch (error) {
    logRequestError('Failed to cancel orders', error)
    toastMessage.value = 'Failed to cancel some orders'
    showToast.value = true
  }
}
export const closeSelectedPositions = async () => {
  try {
    let positionsClosed = false

    if (selectedBroker.value?.brokerName === 'Shoonya') {
      // Create a copy of the selected positions to iterate over
      const positionsToClose = [...selectedShoonyaPositionsSet.value]

      for (const tsym of positionsToClose) {
        const position = shoonyaPositionBook.value.find((p) => p.tsym === tsym)
        const netqty = Number(position.netqty)
        if (netqty !== 0) {
          if (!await closePosition(position)) return
          positionsClosed = true

          // Remove the closed position from the selected positions
          selectedShoonyaPositionsSet.value.delete(tsym)
        }
      }
    } else if (selectedBroker.value?.brokerName === 'Flattrade') {
      // Create a copy of the selected positions to iterate over
      const positionsToClose = [...selectedFlattradePositionsSet.value]

      for (const tsym of positionsToClose) {
        const position = flatTradePositionBook.value.find((p) => p.tsym === tsym)
        const netqty = Number(position.netqty)
        if (netqty !== 0) {
          if (!await closePosition(position)) return
          positionsClosed = true

          // Remove the closed position from the selected positions
          selectedFlattradePositionsSet.value.delete(tsym)
        }
      }
    }

    // Add a delay before fetching updated data
    await new Promise((resolve) => setTimeout(resolve, 1000))

    // Update both orders and positions
    await updateOrdersAndPositions()

    // Update fund limits
    await updateFundLimits()

    if (positionsClosed) {
      toastMessage.value = 'Close orders submitted. Broker status synchronizes automatically.'
    } else {
      toastMessage.value = `No positions to close`
    }
    showToast.value = true
  } catch (error) {
    logRequestError('Error closing selected positions', error)
    toastMessage.value = 'Failed to close selected positions'
    showToast.value = true
  }
}
