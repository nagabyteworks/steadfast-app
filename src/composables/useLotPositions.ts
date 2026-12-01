import { computed, ref, watch } from 'vue'
import {
  flatTradePositionBook,
  shoonyaPositionBook,
  flatTradeBook,
  shoonyaTradeBook,
  positionLTPs,
  selectedBroker,
  quantities,
  useUiTriggers,
  stoplosses,
  trailingStoplosses,
  targets,
  riskSyncAvailable,
  toastMessage,
  showToast,
  riskRules
} from '@/stores/globalStore'
import { fetchLots, syncLots, triggerLot, updateLotProtection, exitLots, exitLot } from '@/api/lots'
import { currentMonitor, syncRiskRules } from '@/composables/useRiskManagement'
import { lotWiseSymbols, ownsLot, protectionBusy, stopFor, stopsFor } from '@/stores/brokerProtection'

export const brokerLots = ref([])
let latestRead = 0

export const refreshBrokerLots = async () => {
  const read = ++latestRead
  const data = await fetchLots()
  if (read === latestRead) brokerLots.value = data.lots
}

export const syncLotLedger = async () => {
  const read = ++latestRead
  try {
    const data = await syncLots()
    if (read === latestRead) brokerLots.value = data.lots || []
  } catch {
    if (read === latestRead) await refreshBrokerLots().catch(() => {})
  }
}

export const deriveLotPositions = (position, trades = [], ltp = null, lotSize = null) => {
  if (!position?.tsym) return []
  const netQty = Number(position.netqty ?? position.netQty ?? 0)
  if (!Number.isSafeInteger(netQty) || netQty === 0) return []

  const relevant = trades.filter((trade) =>
    trade?.tsym === position.tsym &&
    trade?.exch === position.exch &&
    trade?.prd === position.prd
  )
  const entrySide = netQty > 0 ? 'B' : 'S'
  const fills = relevant.filter((trade) => trade.trantype === entrySide)
  if (!fills.length) return []

  const inferredSize = Number(lotSize)
  const aggregateByOrder = new Map()
  for (const fill of fills) {
    const key = fill.norenordno || fill.orderId || fill.flid || 'unknown'
    const current = aggregateByOrder.get(key) || {
      orderId: key,
      qty: 0,
      value: 0,
      timestamp: null,
    }
    const qty = Number(fill.flqty ?? fill.qty)
    const price = Number(fill.flprc ?? fill.prc)
    if (!Number.isSafeInteger(qty) || qty <= 0 || !Number.isFinite(price) || price <= 0) continue
    current.qty += qty
    current.value += qty * price
    if (!current.timestamp) current.timestamp = fill.fltm || null
    aggregateByOrder.set(key, current)
  }

  const lots = []
  for (const [orderId, entry] of aggregateByOrder) {
    const chunks = Number.isSafeInteger(inferredSize) && inferredSize > 0
      ? Math.ceil(entry.qty / inferredSize)
      : 1
    let remainingEntryQty = entry.qty
    for (let index = 0; index < chunks && remainingEntryQty > 0; index++) {
      const quantity = chunks === 1
        ? remainingEntryQty
        : Math.min(inferredSize, remainingEntryQty)
      remainingEntryQty -= quantity
      const lotId = `${position.tsym}:${orderId}:L${index + 1}`
      lots.push({
        lotId,
        positionId: `${position.exch}:${position.prd}:${position.tsym}`,
        symbol: position.tsym,
        exchange: position.exch,
        productType: position.prd,
        side: netQty > 0 ? 'BUY' : 'SELL',
        quantity,
        remainingQuantity: quantity,
        entryOrderId: orderId,
        entryAveragePrice: entry.value / entry.qty,
        exitOrderIds: [],
        exitAveragePrice: null,
        stopLoss: null,
        target: null,
        trailingStopLoss: null,
        realizedPnl: 0,
        unrealizedPnl: 0,
        status: 'open',
        legacy: false,
        entryTimestamp: entry.timestamp,
      })
    }
  }

  // Allocate broker sells FIFO to entries, so partial and complete exits reconcile.
  const exitFills = relevant
    .filter((trade) => trade.trantype !== entrySide)
    .sort((a, b) => String(a.fltm || '').localeCompare(String(b.fltm || '')))
  for (const exitFill of exitFills) {
    let remainingExitQty = Number(exitFill.flqty ?? exitFill.qty)
    const exitPrice = Number(exitFill.flprc ?? exitFill.prc)
    for (const lot of lots) {
      if (remainingExitQty <= 0) break
      if (lot.remainingQuantity <= 0) continue
      const exited = Math.min(lot.remainingQuantity, remainingExitQty)
      remainingExitQty -= exited
      lot.remainingQuantity -= exited
      lot.exitOrderIds = [...lot.exitOrderIds, exitFill.norenordno || exitFill.orderId].filter(Boolean)
      lot.exitAveragePrice = Number.isFinite(exitPrice)
        ? (lot.exitAveragePrice == null
          ? exitPrice
          : (lot.exitAveragePrice * (lot.quantity - lot.remainingQuantity - exited) +
            exitPrice * exited) / (lot.quantity - lot.remainingQuantity))
        : lot.exitAveragePrice
      const sign = netQty > 0 ? 1 : -1
      lot.realizedPnl = lot.exitAveragePrice == null
        ? 0
        : (lot.exitAveragePrice - lot.entryAveragePrice) * (lot.quantity - lot.remainingQuantity) * sign
      lot.status = lot.remainingQuantity === 0 ? 'closed' : 'partially_filled'
    }
  }

  // If there is no entry history, preserve the position as one explicit legacy allocation.
  if (!lots.length && relevant.length === 0) return [{
    lotId: `${position.tsym}:legacy`,
    positionId: `${position.exch}:${position.prd}:${position.tsym}`,
    symbol: position.tsym,
    exchange: position.exch,
    productType: position.prd,
    side: netQty > 0 ? 'BUY' : 'SELL',
    quantity: Math.abs(netQty),
    remainingQuantity: Math.abs(netQty),
    entryOrderId: null,
    entryAveragePrice: Number(position.totbuyavgprc ?? position.netavgprc) || null,
    exitOrderIds: [],
    exitAveragePrice: null,
    stopLoss: null,
    target: null,
    trailingStopLoss: null,
    realizedPnl: Number(position.rpnl) || 0,
    unrealizedPnl: 0,
    status: 'open',
    legacy: true,
  }]

  const livePrice = Number(ltp ?? position.lp)
  for (const lot of lots) {
    lot.unrealizedPnl = Number.isFinite(livePrice) &&
      lot.entryAveragePrice != null
      ? (livePrice - lot.entryAveragePrice) * lot.remainingQuantity * (netQty > 0 ? 1 : -1)
      : 0
  }
  if (lots.length > 0) {
    const openLots = lots.reduce((sum, lot) => sum + lot.remainingQuantity, 0)
    const targetOpenQty = Math.abs(netQty)
    if (openLots > targetOpenQty) {
      let excess = openLots - targetOpenQty
      for (let index = lots.length - 1; index >= 0 && excess > 0; index--) {
        const trim = Math.min(lots[index].remainingQuantity, excess)
        lots[index].remainingQuantity -= trim
        lots[index].quantity -= trim
        excess -= trim
      }
    }
  }
  return lots
}

export const lotPositionsBySymbol = computed(() => {
  const positions = selectedBroker.value?.brokerName === 'Flattrade'
    ? flatTradePositionBook.value
    : shoonyaPositionBook.value
  const trades = selectedBroker.value?.brokerName === 'Flattrade'
    ? flatTradeBook.value
    : shoonyaTradeBook.value
  return Object.fromEntries(positions.map((position) => {
    const symbol = position.tsym
    const persisted = brokerLots.value.filter((lot) => lot.symbol === symbol)
    if (persisted.length) {
      const ltp = Number(positionLTPs.value[symbol] ?? position.lp)
      return [symbol, persisted.map((lot) => ({
        ...lot,
        side: lot.side === 'long' ? 'BUY' : lot.side === 'short' ? 'SELL' : lot.side,
        unrealizedPnl: Number.isFinite(ltp) && lot.entryAveragePrice != null
          ? (ltp - Number(lot.entryAveragePrice)) * lot.remainingQuantity *
            (lot.side === 'long' ? 1 : -1)
          : 0,
      }))]
    }
    const master = Object.keys(quantities.value).find((key) =>
      symbol?.startsWith(key))
    const lotSize = quantities.value[master]?.lotSize
    return [symbol, deriveLotPositions(
      position,
      trades,
      positionLTPs.value[symbol] ?? position.lp,
      lotSize
    )]
  }))
})

// The position-level rule has priority: while it sets a stop-loss (fixed or trailing) the lots' own
// stop-losses are ignored, and while it sets a target the lots' targets are ignored.
export const parentOverrides = (symbol) => ({
  stopLoss: !lotWiseSymbols.value.has(symbol) && (stoplosses.value[symbol] != null || trailingStoplosses.value[symbol] != null),
  target: !lotWiseSymbols.value.has(symbol) && targets.value[symbol] != null,
})

const lotTriggerInFlight = new Set()
export const checkLotProtectionTriggers = async () => {
  // Server-monitored lots are triggered by the WebSocket service, never from this tab.
  if (!useUiTriggers.value || !riskSyncAvailable.value) return
  for (const lot of brokerLots.value) {
    if (protectionBusy.value.has(lot.symbol)) continue
    const lotWise = lotWiseSymbols.value.has(lot.symbol) || stopsFor(lot.symbol).length > 0
    const parent = riskRules.value[lot.symbol]
    const activeParent = lotWise && parent?.status === 'armed' && parent.mode !== 'target_trail' ? parent : null
    const brokerManaged = ownsLot(lot.symbol, lot.lotId) || lot.targetTrailing
    const row = stopFor(lot.symbol, lot.lotId)
    if (brokerManaged && !activeParent && (row?.step != null || lot.target == null) || stopFor(lot.symbol)) continue
    if ((activeParent?.monitor ?? lot.monitor) !== 'ui') continue
    if (lot.status === 'EXIT_PENDING' || lot.status === 'EXIT_PARTIALLY_FILLED' ||
        lot.status === 'EXIT_COMPLETED' || lot.remainingQuantity <= 0 ||
        (!lot.protectionEnabled && !activeParent)) continue
    const ltp = Number(positionLTPs.value[lot.symbol])
    if (!Number.isFinite(ltp) || ltp <= 0 || lotTriggerInFlight.has(lot.lotId)) continue
    const overridden = parentOverrides(lot.symbol)
    const first = (own, parentLevel, stop) => {
      if (own == null) return parentLevel ?? null
      if (parentLevel == null) return own
      return (lot.side === 'long') === stop ? Math.max(own, parentLevel) : Math.min(own, parentLevel)
    }
    const ownStop = brokerManaged || !lot.protectionEnabled ? null : lot.stopLoss
    const ownTarget = !lot.protectionEnabled || row?.step != null ? null : lot.target
    const stopLoss = activeParent ? first(ownStop, activeParent.slPrice, true)
      : brokerManaged || overridden.stopLoss ? null : ownStop
    const target = activeParent ? first(ownTarget, activeParent.targetPrice, false)
      : !lotWise && overridden.target ? null : ownTarget
    const sign = lot.side === 'long' ? 1 : -1
    let reason = null
    if (stopLoss != null && sign * (ltp - Number(stopLoss)) <= 0) reason = 'Stop-loss'
    else if (target != null && sign * (ltp - Number(target)) >= 0) reason = 'Target'
    if (!reason) continue
    lotTriggerInFlight.add(lot.lotId)
    try {
      await triggerLot(lot.lotId, { reason, ltp })
      await syncLotLedger()
    } catch (error) {
      notify(error.response?.data?.message || `${lot.symbol}: Unable to confirm the lot exit. Refresh broker orders before retrying.`)
    } finally {
      lotTriggerInFlight.delete(lot.lotId)
    }
  }
}

const notify = (message) => {
  toastMessage.value = message
  showToast.value = true
}

const isExitInFlight = (lot) => ['EXIT_PENDING', 'EXIT_PARTIALLY_FILLED', 'EXIT_COMPLETED'].includes(lot.status)
export const isLotExitable = (lot) => lot.remainingQuantity > 0 && !isExitInFlight(lot)

// Lots of a position that can still be exited; positions without lot records count whole contract lots.
export const exitableLotCount = (position) => {
  const lots = lotPositionsBySymbol.value[position.tsym] || []
  if (lots.some(lot => lot.remainingQuantity > 0)) return lots.filter(isLotExitable).length
  const lotSize = Number(position.ls)
  const quantity = Math.abs(Number(position.netqty ?? position.netQty ?? 0))
  return lotSize > 0 ? Math.ceil(quantity / lotSize) : Number(quantity > 0)
}

export const saveLotProtection = async (lotId, patch) => {
  let current = brokerLots.value.find((lot) => lot.lotId === lotId)
  if (!current) {
    await syncLotLedger()
    current = brokerLots.value.find((lot) => lot.lotId === lotId)
    if (!current) {
      notify('Lot details are not available in the server ledger. Refresh positions before setting protection.')
      return
    }
  }
  const monitorOnly = Object.keys(patch).length === 1 && 'monitor' in patch
  if (current && ((!monitorOnly && ownsLot(current.symbol, lotId)) || protectionBusy.value.has(current.symbol))) return
  ++latestRead
  try {
    const { lot } = await updateLotProtection(lotId, patch)
    ++latestRead
    brokerLots.value = brokerLots.value.map((item) => item.lotId === lotId ? lot : item)
  } catch (error) {
    notify(error.response?.data?.message || 'Unable to save the lot stop-loss/target')
  }
}

export const exitLotCount = async (position, lots?: number) => {
  const ltp = Number(positionLTPs.value[position.tsym] ?? position.lp)
  let message: string
  try {
    const result = await exitLots({
      symbol: position.tsym, exchange: position.exch, productType: position.prd,
      ...(lots == null ? { all: true as const } : { lots }),
      ltp: Number.isFinite(ltp) && ltp > 0 ? ltp : null,
    })
    if (!Number.isSafeInteger(result.requested) || !Number.isSafeInteger(result.submitted)) {
      message = `${position.tsym}: lot exit acknowledgment unavailable. Check broker status before retrying.`
      return false
    }
    const complete = result.submitted > 0 && result.submitted === result.requested
    message = `${position.tsym}: ${result.submitted} of ${result.requested} lot exit(s) acknowledged.${complete ? '' : ' Check broker status before retrying.'}`
    return complete
  } catch (error) {
    const body = error.response?.data
    message = body?.message || 'Lot exit status uncertain. Check broker status before retrying.'
    if (Number.isSafeInteger(body?.submitted) && Number.isSafeInteger(body?.requested)) {
      message = `${position.tsym}: ${body.submitted} of ${body.requested} lot exit(s) acknowledged. ${message}`
    }
    return false
  } finally {
    await Promise.all([syncRiskRules(), syncLotLedger()])
    notify(message)
  }
}

export const exitSingleLot = async (lot) => {
  if (!isLotExitable(lot) || protectionBusy.value.has(lot.symbol)) return
  protectionBusy.value.add(lot.symbol)
  try {
    const ltp = Number(positionLTPs.value[lot.symbol])
    await exitLot(lot.lotId, Number.isFinite(ltp) && ltp > 0 ? ltp : null)
    notify(`${lot.symbol}: lot exit acknowledged; fill not confirmed.`)
  } catch (error) {
    notify(error.response?.data?.message || 'Lot exit status uncertain. Check broker status before retrying.')
  } finally {
    await Promise.all([syncRiskRules(), syncLotLedger()])
    protectionBusy.value.delete(lot.symbol)
  }
}

// Moves every protected lot to the monitor chosen with the SL/Target Monitor switch.
watch([useUiTriggers, () => brokerLots.value.length], () => {
  const monitor = currentMonitor()
  for (const lot of brokerLots.value) {
    if (lot.remainingQuantity > 0 && lot.monitor !== monitor && (lot.stopLoss != null || lot.target != null)) {
      void saveLotProtection(lot.lotId, { monitor })
    }
  }
})
