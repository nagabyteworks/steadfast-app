import { usesServerManagedAccount } from '@/config/profile'
import axios from 'axios'
import qs from 'qs'
import { logRequestError } from '@/api/requestError'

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
  selectedExchange,
  enableStoploss,
  enableTarget,
  enableTrailingStoploss,
  stoplossValue,
  targetValue,
  enableTargetTrail,
  targetTrailValue,
  limitPrice,
  selectedFlattradePositionsSet,
  selectedShoonyaPositionsSet,
  latestCallLTP,
  latestPutLTP,
  positionLTPs, riskSyncAvailable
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

// Risk Management Composables
import {
  scheduleDefaultProtection,
  checkStoplossesAndTargets, currentMonitor, syncRiskRules
} from '@/composables/useRiskManagement'
import { brokerLots, exitLotCount } from './useLotPositions'
import { brokerStopEnabled, requiresManagedExit, protectionBusy } from '@/stores/brokerProtection'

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
  exchangeSegment
) => {
  let price = '0'
  let priceType = 'MKT'

  switch (selectedOrderType.value) {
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
export const placeOrder = async (transactionType, drvOptionType) => {
  let acknowledgedLots = 0
  let requestInFlight = false
  try {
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

    if (enableStoploss.value && (!Number.isFinite(Number(stoplossValue.value)) || Number(stoplossValue.value) <= 0)) {
      throw new Error('Enabled stop-loss must be greater than zero points')
    }
    if (enableTarget.value && (!Number.isFinite(Number(targetValue.value)) || Number(targetValue.value) <= 0)) {
      throw new Error('Enabled target must be greater than zero points')
    }
    if (enableTargetTrail.value && (!Number.isFinite(Number(targetTrailValue.value)) || Number(targetTrailValue.value) <= 0)) {
      throw new Error('Enabled target trail must be greater than zero points')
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
    if (reducing && enableTargetTrail.value && fullOrderQuantity > Math.abs(open)) {
      throw new Error('Close the existing position before entering the opposite side with target trailing.')
    }
    const brokerTrailing = managed && !reducing && enableTargetTrail.value
    if (brokerTrailing && (!enableStoploss.value || !enableTarget.value)) {
      throw new Error('Target trailing requires both a predefined stop-loss and target')
    }
    const brokerProtection = managed && !reducing && (brokerStopEnabled(tsym) || brokerTrailing)
    if (brokerProtection && enableTrailingStoploss.value && !brokerTrailing) {
      throw new Error('Turn off SL-LMT before using virtual Trailing Stoploss, or use Target trailing to move broker SL-LMT triggers')
    }
    if (brokerProtection && (!Number.isFinite(Number(stoplossValue.value)) || Number(stoplossValue.value) <= 0)) {
      throw new Error('Set a positive stop-loss distance for the default-On broker SL-LMT orders')
    }
    const trailHeaders = brokerProtection ? {
      'X-Steadfast-Target-Trail': JSON.stringify({
        stopPoints: Number(stoplossValue.value), targetPoints: enableTarget.value ? Number(targetValue.value) : null,
        targetTrailing: brokerTrailing, trailPoints: brokerTrailing ? Number(targetTrailValue.value) : null,
        monitor: currentMonitor()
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
        exchangeSegment
      )
      orderData.qty = quantityToPlace.toString()

      // Handle dynamic price updates for LMT_LTP
      if (['LMT_LTP'].includes(selectedOrderType.value)) {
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
      if (['LMT_LTP'].includes(selectedOrderType.value)) {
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
      return
    }
    const exitTicket = reducing && fullOrderQuantity <= Math.abs(open)
    if (!brokerProtection && !exitTicket) scheduleDefaultProtection(selectedStrike.tradingSymbol)
    const protectionArmed = brokerProtection || exitTicket || await checkStoplossesAndTargets()

    if (!protectionArmed && (!newPosition || !Number(newPosition.netqty ?? newPosition.netQty))) {
      toastMessage.value = 'Order accepted; waiting for the Flattrade position before server-side stop-loss/target automation can arm.'
      showToast.value = true
    }

    // Update fund limits
    await updateFundLimits()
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
  }
}
export const placeOrderForPosition = async (transactionType, optionType, position) => {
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
    let placedQuantity = 0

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
      if (selectedBroker.value?.brokerName === 'Flattrade') {
        const FLATTRADE_API_TOKEN = usesServerManagedAccount ? null : localStorage.getItem('FLATTRADE_API_TOKEN')
        const payload = qs.stringify(orderData)
        response = await axios.post(`${BASE_URL}/flattrade/placeOrder`, payload, {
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
        throw new Error('Broker did not acknowledge the close order')
      }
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
    toastMessage.value = 'Failed to place order for SL/Target'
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
    if (usesServerManagedAccount && selectedBroker.value?.brokerName === 'Flattrade') {
      const needsLedger = () => requiresManagedExit(symbol) ||
        brokerLots.value.some(lot => lot.symbol === symbol && lot.remainingQuantity > 0)
      if (!riskSyncAvailable.value && !needsLedger()) await syncRiskRules()
      if (needsLedger() || !riskSyncAvailable.value) return await exitLotCount(position, lots)
    }
    const lotSize = Number(position.ls)
    const quantity = lots != null && lotSize > 0 ? Math.min(Math.abs(netqty), lots * lotSize) : Math.abs(netqty)
    const qty = String(Math.sign(netqty) * quantity)
    return await placeOrderForPosition(netqty > 0 ? 'S' : 'B', symbol.includes('C') ? 'CALL' : 'PUT',
      { ...position, netqty: qty, netQty: qty })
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

  if (orderStatus !== 'OPEN') {
    console.log(`Order ${orderId} is not in a cancellable state and cannot be canceled.`)
    return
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
