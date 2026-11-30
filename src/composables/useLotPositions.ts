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
  toastMessage,
  showToast
} from '@/stores/globalStore'
import { fetchLots, syncLots, triggerLot, updateLotProtection, exitLots } from '@/api/lots'
import { currentMonitor } from '@/composables/useRiskManagement'

export const brokerLots = ref([])

export const syncLotLedger = async () => {
  try {
    const data = await syncLots()
    brokerLots.value = data.lots || []
  } catch {
    try {
      brokerLots.value = (await fetchLots()).lots || []
    } catch {
      brokerLots.value = []
    }
  }
}

export const expandedPositionSymbols = ref(
  new Set(JSON.parse(localStorage.getItem('expandedPositionSymbols') || '[]'))
)

export const toggleExpandedPosition = (symbol) => {
  const next = new Set(expandedPositionSymbols.value)
  if (next.has(symbol)) next.delete(symbol)
  else next.add(symbol)
  expandedPositionSymbols.value = next
  localStorage.setItem('expandedPositionSymbols', JSON.stringify([...next]))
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
      const lotId = `${position.tsym}:${orderId}:${index + 1}`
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
  stopLoss: stoplosses.value[symbol] != null || trailingStoplosses.value[symbol] != null,
  target: targets.value[symbol] != null,
})

const lotTriggerInFlight = new Set()
export const checkLotProtectionTriggers = async () => {
  // Server-monitored lots are triggered by the WebSocket service, never from this tab.
  if (!useUiTriggers.value) return
  for (const lot of brokerLots.value) {
    if (lot.monitor !== 'ui') continue
    if (lot.status === 'EXIT_PENDING' || lot.status === 'EXIT_PARTIALLY_FILLED' ||
        lot.status === 'EXIT_COMPLETED' || lot.remainingQuantity <= 0 ||
        !lot.protectionEnabled) continue
    const ltp = Number(positionLTPs.value[lot.symbol])
    if (!Number.isFinite(ltp) || ltp <= 0 || lotTriggerInFlight.has(lot.lotId)) continue
    const overridden = parentOverrides(lot.symbol)
    const stopLoss = overridden.stopLoss ? null : lot.stopLoss
    const target = overridden.target ? null : lot.target
    const sign = lot.side === 'long' ? 1 : -1
    let reason = null
    if (stopLoss != null && sign * (ltp - Number(stopLoss)) <= 0) reason = 'Stop-loss'
    else if (target != null && sign * (ltp - Number(target)) >= 0) reason = 'Target'
    if (!reason) continue
    lotTriggerInFlight.add(lot.lotId)
    try {
      await triggerLot(lot.lotId, { reason, ltp })
      await syncLotLedger()
    } catch {
      // Reconciliation owns unresolved and rejected submissions.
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
  if (lots.length) return lots.filter(isLotExitable).length
  const lotSize = Number(position.ls)
  const quantity = Math.abs(Number(position.netqty ?? position.netQty ?? 0))
  return lotSize > 0 ? Math.max(1, Math.floor(quantity / lotSize)) : 1
}

// Applies a stop-loss/target change to one lot right away, then confirms it with the server.
export const saveLotProtection = async (lotId, patch) => {
  const previous = brokerLots.value
  brokerLots.value = previous.map((lot) => lot.lotId === lotId ? { ...lot, ...patch } : lot)
  try {
    const { lot } = await updateLotProtection(lotId, patch)
    brokerLots.value = brokerLots.value.map((item) => item.lotId === lotId ? lot : item)
  } catch (error) {
    brokerLots.value = previous
    notify(error.response?.data?.message || 'Unable to save the lot stop-loss/target')
  }
}

export const exitLotCount = async (position, lots) => {
  const ltp = Number(positionLTPs.value[position.tsym])
  try {
    const result = await exitLots({
      symbol: position.tsym, exchange: position.exch, productType: position.prd, lots,
      ltp: Number.isFinite(ltp) && ltp > 0 ? ltp : null,
    })
    notify(`${position.tsym}: exiting ${result.submitted} of ${result.requested} lot(s)`)
  } catch (error) {
    notify(error.response?.data?.message || 'Unable to exit the lots')
  } finally {
    await syncLotLedger()
  }
}

// Moves every protected lot to the monitor chosen with the SL/Target Monitor switch.
watch(useUiTriggers, () => {
  const monitor = currentMonitor()
  for (const lot of brokerLots.value) {
    if (lot.remainingQuantity > 0 && lot.monitor !== monitor && (lot.stopLoss != null || lot.target != null)) {
      void saveLotProtection(lot.lotId, { monitor })
    }
  }
})
