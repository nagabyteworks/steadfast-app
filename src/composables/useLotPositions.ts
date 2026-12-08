import { computed, ref } from 'vue'
import {
  flatTradePositionBook,
  shoonyaPositionBook,
  flatTradeBook,
  shoonyaTradeBook,
  positionLTPs,
  selectedBroker,
  quantities,
  toastMessage,
  showToast,
  stoplossValue,
  currentTime
} from '@/stores/globalStore'
import { fetchLots, syncLots, updateLotProtection, updateVirtualStop, updateVirtualTarget, updateVirtualTrailing, exitLots, exitLot } from '@/api/lots'
import { logRequestError } from '@/api/requestError'
import { syncRiskRules } from '@/composables/useRiskManagement'
import { ownsLot, protectionBusy, stopFor, stopForGroup } from '@/stores/brokerProtection'
import { placeOrderForPosition } from './useOrderManagement'
import { associatedManualStop } from './usePendingOrderEdits'

export const brokerLots = ref([])
export const displayedVirtualStop = (lot: { side: string; virtualStopLoss?: number | null;
  virtualTrailPendingStop?: number | null }, ltp: number | string | null | undefined) => {
  if (lot.virtualTrailPendingStop != null) return lot.virtualTrailPendingStop
  if (lot.virtualStopLoss != null) return lot.virtualStopLoss
  const price = Number(ltp)
  const points = Number(stoplossValue.value)
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(points) || points <= 0) return null
  return Math.max(0.05, Number((price + (['BUY', 'long'].includes(lot.side) ? -1 : 1) * points).toFixed(2)))
}
let latestRead = 0
let virtualWrites = 0
let virtualRefreshPending = false

export const refreshBrokerLots = async () => {
  const read = ++latestRead
  const data = await fetchLots()
  if (read === latestRead) brokerLots.value = data.lots
}

export const refreshVirtualLevels = async () => {
  if (virtualWrites) {
    virtualRefreshPending = true
    return
  }
  await refreshBrokerLots()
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

const priceFactor = (position) => {
  const factor = Number(position.prcftr ?? position.multiplier ?? 1)
  return Number.isFinite(factor) && factor > 0 ? factor : null
}

const unrealizedLotPnl = (lot, livePrice, factor) => {
  if (Number(lot.remainingQuantity) === 0) return 0
  const entry = Number(lot.entryAveragePrice)
  if (lot.entryAveragePrice == null || !Number.isFinite(entry) || entry <= 0 ||
      !Number.isFinite(livePrice) || livePrice <= 0 || factor == null ||
      !['long', 'short', 'BUY', 'SELL'].includes(lot.side)) return null
  const sign = lot.side === 'long' || lot.side === 'BUY' ? 1 : -1
  return (livePrice - entry) * Number(lot.remainingQuantity) * sign * factor
}

const fillTime = (value) => {
  const text = String(value ?? '')
  const dateFirst = text.match(/^(\d{2})-(\d{2})-(\d{4})\s+(\d{2}):(\d{2}):(\d{2})$/)
  const timeFirst = text.match(/^(\d{2}):(\d{2}):(\d{2})\s+(\d{2})-(\d{2})-(\d{4})$/)
  const parts = dateFirst?.slice(1) ?? (timeFirst && [
    timeFirst[4], timeFirst[5], timeFirst[6], timeFirst[1], timeFirst[2], timeFirst[3]
  ])
  if (parts) {
    const [day, month, year, hour, minute, second] = parts.map(Number)
    return Date.UTC(year, month - 1, day, hour, minute, second) - 330 * 60_000
  }
  const parsed = Date.parse(text)
  return Number.isFinite(parsed) ? parsed : null
}

export const deriveLotPositions = (position, trades = [], ltp = null, lotSize = null) => {
  if (!position?.tsym) return []
  const netQty = Number(position.netqty ?? position.netQty ?? 0)
  if (!Number.isSafeInteger(netQty)) return []
  const inferredSize = Number(position.ls ?? lotSize)
  const seenFills = new Set()
  const fills = trades.map((trade, index) => ({
    ...trade, index, time: fillTime(trade.fltm),
    orderId: trade.norenordno || trade.orderId || `history-${index}`,
    quantity: Number(trade.flqty ?? trade.qty), price: Number(trade.flprc ?? trade.prc)
  })).filter(fill => {
    if (fill.tsym !== position.tsym || fill.exch !== position.exch || fill.prd !== position.prd ||
        !['B', 'S'].includes(fill.trantype) || !Number.isSafeInteger(fill.quantity) ||
        fill.quantity <= 0 || !Number.isFinite(fill.price) || fill.price <= 0) return false
    if (!fill.flid) return true
    const key = `${fill.orderId}:${fill.flid}`
    if (seenFills.has(key)) return false
    seenFills.add(key)
    return true
  }).sort((a, b) => a.time != null && b.time != null ? a.time - b.time || a.index - b.index : a.index - b.index)

  const groups = []
  for (const fill of fills) {
    let remaining = fill.quantity
    for (const group of groups) {
      if (!remaining) break
      if (group.side === fill.trantype || !group.remainingQuantity) continue
      const closed = Math.min(remaining, group.remainingQuantity)
      group.remainingQuantity -= closed
      remaining -= closed
      group.exitValue += closed * fill.price
      group.exitOrderIds = [...new Set([...group.exitOrderIds, fill.orderId])]
      group.exitTimestamp = fill.time
    }
    if (!remaining) continue
    let group = groups.find(item => item.orderId === fill.orderId && item.side === fill.trantype)
    if (!group) {
      group = { orderId: fill.orderId, side: fill.trantype, quantity: 0, remainingQuantity: 0,
        entryValue: 0, exitValue: 0, exitOrderIds: [], entryTimestamp: fill.fltm, exitTimestamp: null }
      groups.push(group)
    }
    group.quantity += remaining
    group.remainingQuantity += remaining
    group.entryValue += remaining * fill.price
  }
  const lots = []
  for (const entry of groups) {
    const chunks = Number.isSafeInteger(inferredSize) && inferredSize > 0
      ? Math.ceil(entry.quantity / inferredSize)
      : 1
    let remainingEntryQty = entry.quantity
    let closedQuantity = entry.quantity - entry.remainingQuantity
    const entryPrice = entry.entryValue / entry.quantity
    const exitPrice = closedQuantity ? entry.exitValue / closedQuantity : null
    for (let index = 0; index < chunks && remainingEntryQty > 0; index++) {
      const quantity = chunks === 1 ? remainingEntryQty : Math.min(inferredSize, remainingEntryQty)
      remainingEntryQty -= quantity
      const exited = Math.min(quantity, closedQuantity)
      closedQuantity -= exited
      const remainingQuantity = quantity - exited
      lots.push({
        lotId: `${position.tsym}:${entry.orderId}:L${index + 1}`,
        positionId: `${position.exch}:${position.prd}:${position.tsym}`,
        symbol: position.tsym,
        exchange: position.exch,
        productType: position.prd,
        side: entry.side === 'B' ? 'BUY' : 'SELL',
        quantity,
        remainingQuantity,
        entryOrderId: entry.orderId,
        entryAveragePrice: entryPrice,
        exitOrderIds: entry.exitOrderIds,
        exitAveragePrice: exited ? exitPrice : null,
        stopLoss: null,
        target: null,
        trailingStopLoss: null,
        realizedPnl: exited ? (exitPrice - entryPrice) * exited * (entry.side === 'B' ? 1 : -1) : 0,
        unrealizedPnl: 0,
        status: remainingQuantity === 0 ? 'closed' : exited ? 'partially_filled' : 'open',
        legacy: false,
        historyDerived: true,
        serverOwned: false,
        entryTimestamp: entry.entryTimestamp,
        exitTimestamp: exited ? entry.exitTimestamp : null,
      })
    }
  }
  const derivedNet = lots.reduce((sum, lot) =>
    sum + lot.remainingQuantity * (lot.side === 'BUY' ? 1 : -1), 0)
  if (!lots.length || derivedNet !== netQty) {
    if (netQty === 0) return []
    const entryPrice = [
      position.netavgprc, netQty > 0 ? position.totbuyavgprc : position.totsellavgprc,
      netQty > 0 ? position.daybuyavgprc : position.daysellavgprc
    ].map(Number).find(price => Number.isFinite(price) && price > 0) ?? null
    lots.splice(0, lots.length, {
      lotId: `${position.exch}:${position.prd}:${position.tsym}:legacy`,
      positionId: `${position.exch}:${position.prd}:${position.tsym}`,
      symbol: position.tsym,
      exchange: position.exch,
      productType: position.prd,
      side: netQty > 0 ? 'BUY' : 'SELL',
      quantity: Math.abs(netQty),
      remainingQuantity: Math.abs(netQty),
      entryOrderId: null,
      entryAveragePrice: entryPrice,
      exitOrderIds: [],
      exitAveragePrice: null,
      stopLoss: null,
      target: null,
      trailingStopLoss: null,
      realizedPnl: Number(position.rpnl) || 0,
      unrealizedPnl: 0,
      status: 'open',
      legacy: true,
      serverOwned: false,
      lotSize: inferredSize > 0 ? inferredSize : null,
    })
  }
  const livePrice = Number(ltp ?? position.lp)
  const factor = priceFactor(position)
  for (const lot of lots) {
    lot.unrealizedPnl = unrealizedLotPnl(lot, livePrice, factor)
    lot.realizedPnl = factor == null ||
      (lot.quantity > lot.remainingQuantity && lot.exitAveragePrice == null)
      ? null : lot.realizedPnl * factor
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
  const allocations = positions.map((position): [string, ReturnType<typeof deriveLotPositions>] => {
    const symbol = position.tsym
    const persisted = brokerLots.value.filter((lot) => lot.symbol === symbol &&
      (!lot.exchange || lot.exchange === position.exch) &&
      (!lot.productType || lot.productType === position.prd) &&
      (!lot.account || !selectedBroker.value?.clientId || lot.account === selectedBroker.value.clientId))
    const master = Object.keys(quantities.value).find((key) => symbol?.startsWith(key))
    const derived = deriveLotPositions(position, trades,
      positionLTPs.value[symbol] ?? position.lp, quantities.value[master]?.lotSize)
    if (derived.some(lot => lot.historyDerived)) {
      const historyGroups = new Map()
      for (const lot of derived) {
        const members = historyGroups.get(lot.entryOrderId) || []
        members.push(lot)
        historyGroups.set(lot.entryOrderId, members)
      }
      return [symbol, derived.map(lot => {
        const history = historyGroups.get(lot.entryOrderId)
        const owned = persisted.filter(item => item.entryOrderId === lot.entryOrderId &&
          item.exchange === position.exch && item.productType === position.prd &&
          (item.side === 'long' ? 'BUY' : item.side === 'short' ? 'SELL' : item.side) === lot.side)
        if (!owned.length || owned.reduce((sum, item) => sum + Number(item.remainingQuantity), 0) !==
            history.reduce((sum, item) => sum + item.remainingQuantity, 0) ||
            owned.reduce((sum, item) => sum + Number(item.quantity), 0) !==
            history.reduce((sum, item) => sum + item.quantity, 0)) return lot
        const representative = owned.find(item => item.remainingQuantity > 0) || owned[0]
        return { ...lot, serverOwned: true,
          ownedLotIds: [representative.lotId, ...owned.filter(item => item !== representative).map(item => item.lotId)],
          stopLoss: representative.stopLoss, virtualStopLoss: representative.virtualStopLoss, virtualTarget: representative.virtualTarget,
          virtualTargetTrailStep: representative.virtualTargetTrailStep,
          virtualTrailPendingStop: representative.virtualTrailPendingStop,
          target: representative.target, status: representative.status }
      })]
    }
    const persistedNet = persisted.reduce((sum, lot) => sum +
      Number(lot.remainingQuantity) * (['long', 'BUY'].includes(lot.side) ? 1 : -1), 0)
    if (persisted.length && persistedNet === Number(position.netqty ?? position.netQty)) {
      const ltp = Number(positionLTPs.value[symbol] ?? position.lp)
      const factor = priceFactor(position)
      return [symbol, persisted.map((lot) => ({
        ...lot,
        serverOwned: true,
        side: lot.side === 'long' ? 'BUY' : lot.side === 'short' ? 'SELL' : lot.side,
        realizedPnl: Number(lot.remainingQuantity) < Number(lot.quantity) &&
          (!(Number(lot.exitAveragePrice) > 0) || !(Number(lot.entryAveragePrice) > 0))
          || factor == null || lot.realizedPnl == null || !Number.isFinite(Number(lot.realizedPnl))
          ? null : Number(lot.realizedPnl) * factor,
        unrealizedPnl: unrealizedLotPnl(lot, ltp, factor),
      }))]
    }
    return [symbol, derived]
  })
  const bySymbol: Record<string, ReturnType<typeof deriveLotPositions>> = {}
  for (const [symbol, lots] of allocations) bySymbol[symbol] = [...(bySymbol[symbol] || []), ...lots]
  return bySymbol
})

export const groupedLotPositionsBySymbol = computed(() => {
  const grouped = {}
  for (const [symbol, lots] of Object.entries(lotPositionsBySymbol.value)) {
    const groups = new Map()
    for (const lot of lots) {
      if (!lot.historyDerived && lot.remainingQuantity <= 0 &&
          (!lot.exitTimestamp || currentTime.value - lot.exitTimestamp > 60_000)) continue
      const groupId = lot.entryOrderId || `legacy:${lot.lotId}`
      const members = groups.get(groupId) || []
      members.push(lot)
      groups.set(groupId, members)
    }
    grouped[symbol] = [...groups.entries()].map(([groupId, members]) => {
      const representative = members.find(lot => lot.remainingQuantity > 0) || members[0]
      const quantity = members.reduce((sum, lot) => sum + Number(lot.quantity || 0), 0)
      const remainingQuantity = members.reduce((sum, lot) => sum + Number(lot.remainingQuantity || 0), 0)
      const closedQuantity = quantity - remainingQuantity
      const exitValue = members.reduce((sum, lot) => sum +
        Number(lot.exitAveragePrice || 0) * (Number(lot.quantity || 0) - Number(lot.remainingQuantity || 0)), 0)
      const commonLevel = (field) => {
        const withValue = members.find(lot => lot.remainingQuantity > 0 && lot[field] != null)
        return withValue?.[field] ?? members.find(lot => lot[field] != null)?.[field] ?? null
      }
      return {
        ...representative,
        lotId: representative.ownedLotIds?.[0] ?? representative.lotId,
        groupId,
        groupLotIds: [...new Set(members.flatMap(lot => lot.ownedLotIds ??
          (lot.serverOwned ? [lot.lotId] : [])))],
        lotCount: representative.legacy
          ? Math.ceil(quantity / (representative.lotSize || quantity)) : members.length,
        quantity,
        remainingQuantity,
        entryAveragePrice: quantity
          ? members.reduce((sum, lot) => sum + Number(lot.entryAveragePrice || 0) * Number(lot.quantity || 0), 0) / quantity
          : null,
        exitAveragePrice: closedQuantity ? exitValue / closedQuantity : null,
        stopLoss: commonLevel('stopLoss'),
        virtualStopLoss: commonLevel('virtualStopLoss'),
        virtualTarget: commonLevel('virtualTarget'),
        virtualTargetTrailStep: commonLevel('virtualTargetTrailStep'),
        virtualTrailPendingStop: commonLevel('virtualTrailPendingStop'),
        target: commonLevel('target'),
        realizedPnl: members.some(lot => lot.realizedPnl == null) ? null :
          members.reduce((sum, lot) => sum + Number(lot.realizedPnl), 0),
        unrealizedPnl: members.some(lot => lot.unrealizedPnl == null) ? null :
          members.reduce((sum, lot) => sum + Number(lot.unrealizedPnl), 0),
        status: remainingQuantity > 0
          ? members.some(lot => ['EXIT_PENDING', 'EXIT_PARTIALLY_FILLED', 'EXIT_COMPLETED'].includes(lot.status))
            ? 'EXIT_PENDING'
            : representative.status
          : 'closed',
        exitTimestamp: Math.max(...members.map(lot => Number(lot.exitTimestamp || 0))) || null,
      }
    })
  }
  return grouped
})

const notify = (message) => {
  toastMessage.value = message
  showToast.value = true
}

const saveVirtualLevel = async (lot, value: number | null, level: 'stop' | 'target' | 'trailing', target?: number) => {
  if (protectionBusy.value.has(lot.symbol)) {
    notify('Protection is changing; wait before updating the virtual level.')
    return
  }
  protectionBusy.value.add(lot.symbol)
  virtualWrites++
  ++latestRead
  try {
    const id = lot.groupLotIds?.[0] ?? lot.lotId
    const orderId = associatedManualStop(lot)
    const response = level === 'trailing'
      ? await updateVirtualTrailing(id, value, target, orderId)
      : level === 'stop' ? await updateVirtualStop(id, value, orderId) : await updateVirtualTarget(id, value)
    if (!Array.isArray(response.lots)) throw new Error('Virtual level acknowledgement is incomplete.')
    ++latestRead
    const updated = new Map(response.lots.map(item => [item.lotId, item]))
    brokerLots.value = brokerLots.value.map(item => updated.get(item.lotId) ?? item)
    await syncRiskRules()
    if (level === 'stop' && value != null) {
      await refreshBrokerLots()
      notify(response.lots.some(item => item.virtualTrailPendingStop != null)
        ? 'SL update submitted; awaiting confirmation of the corresponding broker SL-LMT.'
        : response.brokerSynchronized ? 'Virtual SL and broker trigger are synchronized.'
        : 'Virtual SL saved. No linked broker SL-LMT was available; verify protection.')
    }
    if (level === 'target' && value != null) {
      notify('Virtual target saved. Monitoring requires the broker stream; manage pending broker stops to prevent a reversal.')
    }
    if (level === 'target' && value == null) {
      notify('Group target removed and target trailing disabled. Existing SL protection is unchanged.')
    }
    if (level === 'trailing') {
      notify(value == null
        ? 'Target trailing disabled. The fixed target exit remains active and may trigger immediately.'
        : 'Target trailing enabled. Linked group SL-LMT orders follow the virtual SL after broker confirmation.')
    }
  } catch (error) {
    const message = error.response?.data?.message || error.message || 'Unable to update virtual level.'
    notify(message)
    if (level !== 'target') {
      try {
        await syncRiskRules()
        await refreshBrokerLots()
      } catch (refreshError) {
        logRequestError('Unable to refresh protection after a virtual-level error', refreshError)
        notify(`${message} Unable to refresh protection; check broker status before retrying.`)
      }
    }
  } finally {
    protectionBusy.value.delete(lot.symbol)
    virtualWrites--
    if (!virtualWrites && virtualRefreshPending) {
      virtualRefreshPending = false
      try {
        await refreshBrokerLots()
      } catch (error) {
        logRequestError('Unable to refresh virtual levels after a change', error)
        notify('Unable to refresh virtual levels. Check the connection and refresh before retrying.')
      }
    }
  }
}
export const saveVirtualStop = (lot, value: number | null) => saveVirtualLevel(lot, value, 'stop')
export const saveVirtualTarget = (lot, value: number | null) => saveVirtualLevel(lot, value, 'target')
export const saveVirtualTrailing = (lot, step: number | null, target?: number) => saveVirtualLevel(lot, step, 'trailing', target)

const isExitInFlight = (lot) => ['EXIT_PENDING', 'EXIT_PARTIALLY_FILLED', 'EXIT_COMPLETED'].includes(lot.status)
export const isLotExitable = (lot) => {
  const groupId = lot.groupId || lot.entryOrderId || `legacy:${lot.lotId}`
  const stop = stopForGroup(lot.symbol, groupId) ?? stopFor(lot.symbol, lot.lotId)
  return lot.remainingQuantity > 0 && !isExitInFlight(lot) && stop?.kind !== 'emergency_exit' &&
    !['splitting', 'exiting', 'working'].includes(stop?.state)
}

export const exitableLotCount = (position) => {
  const lotSize = Number(position.ls)
  const quantity = Math.abs(Number(position.netqty ?? position.netQty ?? 0))
  return Number.isSafeInteger(lotSize) && lotSize > 0 && Number.isSafeInteger(quantity) && quantity > 0
    ? Math.max(1, Math.floor(quantity / lotSize)) : 0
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
    message = `${position.tsym}: ${result.submitted} of ${result.requested} lot-group exit(s) acknowledged.${complete ? '' : ' Check broker status before retrying.'}`
    return complete
  } catch (error) {
    const body = error.response?.data
    message = body?.message || 'Lot exit status uncertain. Check broker status before retrying.'
    if (Number.isSafeInteger(body?.submitted) && Number.isSafeInteger(body?.requested)) {
      message = `${position.tsym}: ${body.submitted} of ${body.requested} lot-group exit(s) acknowledged. ${message}`
    }
    return false
  } finally {
    await Promise.all([syncRiskRules(), syncLotLedger()])
    notify(message)
  }
}

export const exitSingleLot = async (lot, requestedLots?: number, lotSize?: number) => {
  if (!isLotExitable(lot) || protectionBusy.value.has(lot.symbol)) return
  protectionBusy.value.add(lot.symbol)
  try {
    const size = Number(lotSize ?? lot.lotSize)
    if (requestedLots != null && (!Number.isSafeInteger(requestedLots) || requestedLots <= 0 ||
        !Number.isSafeInteger(size) || size <= 0 || requestedLots * size > lot.remainingQuantity)) {
      notify('Select a valid number of open contract lots.')
      return
    }
    const quantityToExit = requestedLots == null ? lot.remainingQuantity : requestedLots * size
    if (!lot.serverOwned) {
      const positions = selectedBroker.value?.brokerName === 'Flattrade'
        ? flatTradePositionBook.value : shoonyaPositionBook.value
      const position = positions.find(item => item.tsym === lot.symbol && item.exch === lot.exchange &&
        item.prd === lot.productType)
      const quantity = Number(position?.netqty ?? position?.netQty)
      const sign = lot.side === 'BUY' ? 1 : -1
      if (!position || quantity * sign <= 0 || Math.abs(quantity) < quantityToExit) {
        notify('Position changed; refresh before exiting this group.')
        return
      }
      await placeOrderForPosition(sign > 0 ? 'S' : 'B', null, {
        ...position, netqty: quantityToExit * sign, netQty: quantityToExit * sign
      })
      return
    }
    const ltp = Number(positionLTPs.value[lot.symbol])
    await exitLot(lot.groupLotIds?.[0] ?? lot.lotId, Number.isFinite(ltp) && ltp > 0 ? ltp : null,
      quantityToExit === lot.remainingQuantity ? undefined : requestedLots)
    notify(`${lot.symbol}: lot-group exit acknowledged; fill not confirmed.`)
  } catch (error) {
    notify(error.response?.data?.message || 'Lot exit status uncertain. Check broker status before retrying.')
  } finally {
    await Promise.all([syncRiskRules(), syncLotLedger()])
    protectionBusy.value.delete(lot.symbol)
  }
}
