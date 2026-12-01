import { watch } from 'vue'
import type { RiskRule } from '@/types/domain'
import { usesServerManagedAccount } from '@/config/profile'
import {
  stoplossValue,
  targetValue,
  targetTrailValue,
  enableTarget,
  enableStoploss,
  enableTrailingStoploss,
  enableTargetTrail,
  stoplosses,
  targets,
  trailingStoplosses,
  riskRules,
  reconciliationRequired,
  riskSyncAvailable,
  reconciliationStatus,
  flatTradePositionBook,
  shoonyaPositionBook,
  useUiTriggers,
  toastMessage,
  showToast
} from '@/stores/globalStore'
import { fetchRiskRules, createDefaultRiskRule, createManualRiskRule, patchRiskRule, deleteRiskRule } from '@/api/riskRules'
import { logRequestError } from '@/api/requestError'
import { brokerStopEnabled, brokerStops, brokerStopsDisabledSymbols, lotWiseSymbols, ownsParent, protectionBusy, stopsFor } from '@/stores/brokerProtection'

// The API owns all protection rules and broker exits. Prices may be monitored by its
// WebSocket service or by the active browser tab; this module edits rules and mirrors them.

const pendingDefaultProtection = new Set<string>()
const armingDefaultProtection = new Set<string>()
const announcedOutcomes = new Set<string>()
const OUTCOME_WINDOW_MS = 5 * 60 * 1000
let saveQueue: Promise<boolean | void> = Promise.resolve()
let pendingSaves = 0
let monitorPreferenceApplied = false
let latestRead = 0

const notify = (message) => {
  toastMessage.value = message
  showToast.value = true
}

const allPositions = () => [...flatTradePositionBook.value, ...shoonyaPositionBook.value]
const armedRule = (tsym) => {
  const rule = riskRules.value[tsym]
  return rule?.status === 'armed' && !reconciliationRequired.value[tsym] ? rule : null
}
export const currentMonitor = () => !enableTargetTrail.value && useUiTriggers.value ? 'ui' : 'server'
export const getPositionRiskStatus = ({
  tsym, recovery = null, scheduler, riskSyncAvailable: syncAvailable, now = Date.now()
}) => {
  const lastSuccessfulAt = Number(scheduler?.lastSuccessfulAt)
  const statusFresh = scheduler?.currentStatus === 'success' &&
    Number.isFinite(lastSuccessfulAt) && now - lastSuccessfulAt <= 9000
  const brokerStatus = statusFresh ? scheduler.positions?.[tsym] : null
  if (recovery?.recoveryStatus === 'ACTION_REQUIRED') return 'ACTION REQUIRED'
  if (recovery || !statusFresh || !syncAvailable) return 'OPEN – RECOVERING'
  return brokerStatus || 'ACTION REQUIRED'
}
const round = (value) => Number(value.toFixed(2))

export const getArmedRule = armedRule

export const syncRiskMirrors = () => {
  const stop: Record<string, number | null> = {}
  const trailing: Record<string, number | null> = {}
  const target: Record<string, number | null> = {}
  for (const position of allPositions()) {
    stop[position.tsym] = null
    trailing[position.tsym] = null
    target[position.tsym] = null
  }
  for (const [tsym, rule] of Object.entries(riskRules.value)) {
    if (rule.status !== 'armed' || reconciliationRequired.value[tsym]) continue
    if (lotWiseSymbols.value.has(tsym) && rule.mode === 'target_trail') continue
    stop[tsym] = rule.mode !== 'trailing_sl' ? rule.slPrice ?? null : null
    trailing[tsym] = rule.mode === 'trailing_sl' ? rule.slPrice ?? null : null
    target[tsym] = rule.targetPrice ?? null
  }
  stoplosses.value = stop
  trailingStoplosses.value = trailing
  targets.value = target
}

const preserveMonitorProgress = (rule: RiskRule) => {
  const local = riskRules.value[rule.tsym]
  if (rule.status === 'armed' && rule.monitor === 'server' && rule.mode === 'trailing_sl' &&
      local?.status === 'armed' && local.monitor === rule.monitor && local.mode === rule.mode &&
      local.rev === rule.rev && local.slPrice != null && rule.slPrice != null &&
      (rule.side === 'long' ? local.slPrice > rule.slPrice : local.slPrice < rule.slPrice)) {
    return { ...rule, slPrice: local.slPrice }
  }
  return rule
}

export const applyWebSocketRiskProgress = (updates: unknown) => {
  if (!Array.isArray(updates)) throw new Error('Invalid WebSocket risk progress')
  for (const update of updates) {
    if (!update || typeof update.tsym !== 'string' || !Number.isSafeInteger(update.rev) ||
        typeof update.slPrice !== 'number' || !Number.isFinite(update.slPrice) || update.slPrice <= 0) {
      throw new Error('Invalid WebSocket risk progress')
    }
    const rule = riskRules.value[update.tsym]
    if (!rule || rule.status !== 'armed' || rule.monitor !== 'server' ||
        rule.mode !== 'trailing_sl' || rule.rev !== update.rev || rule.slPrice == null) continue
    riskRules.value[update.tsym] = preserveMonitorProgress({ ...rule, slPrice: update.slPrice })
  }
  syncRiskMirrors()
}

const announceOutcome = (rule) => {
  const key = `${rule.tsym}:${rule.updatedAt}`
  if (rule.status === 'armed' || announcedOutcomes.has(key)) return
  announcedOutcomes.add(key)
  if (Date.now() - rule.updatedAt >= OUTCOME_WINDOW_MS) return
  const status = rule.status === 'closed'
    ? 'CLOSED'
    : rule.status === 'exit_partially_filled'
      ? 'EXIT PARTIALLY FILLED'
      : ['exit_pending', 'triggered'].includes(rule.status)
        ? 'EXITING'
        : reconciliationStatus.value?.positions?.[rule.tsym] === 'ACTION REQUIRED' ||
          reconciliationRequired.value[rule.tsym]?.recoveryStatus === 'ACTION_REQUIRED'
          ? 'ACTION REQUIRED'
          : 'OPEN – RECOVERING'
  const detail = reconciliationRequired.value[rule.tsym]?.message || rule.message
  notify(`${rule.tsym}: ${status}${detail ? `: ${detail}` : ''}`)
}

export const syncRiskRules = async () => {
  if (!usesServerManagedAccount) return
  const read = ++latestRead
  try {
    const data = await fetchRiskRules()
    if (read !== latestRead) return
    if (!Array.isArray(data?.rules) || !Array.isArray(data.brokerStops) || !Array.isArray(data.lotWiseSymbols)) {
      throw new Error('Incomplete broker protection snapshot')
    }
    brokerStops.value = data.brokerStops
    lotWiseSymbols.value = new Set(data.lotWiseSymbols)
    brokerStopsDisabledSymbols.value = new Set(data.brokerStopsDisabledSymbols ?? [])
    if (pendingSaves > 0) return
    reconciliationRequired.value = Object.fromEntries((data.reconciliation ?? []).map((item) => [item.tsym, item]))
    reconciliationStatus.value = data.reconciliationStatus ?? null
    const next = {}
    for (const rule of data.rules) {
      next[rule.tsym] = preserveMonitorProgress(rule)
      announceOutcome(rule)
    }
    riskRules.value = next
    riskSyncAvailable.value = true
    syncRiskMirrors()
    if (!monitorPreferenceApplied) {
      monitorPreferenceApplied = true
      queueMicrotask(switchArmedMonitors)
    }
  } catch (error) {
    if (read !== latestRead) return
    riskSyncAvailable.value = false
    reconciliationStatus.value = null
    logRequestError('Unable to load stop-loss and target rules', error)
  }
}

const enqueue = (request) => {
  ++latestRead
  pendingSaves++
  saveQueue = saveQueue
    .then(request)
    .then(() => false, (error) => {
      logRequestError('Unable to save the stop-loss/target rule', error)
      const responseMessage = error.response?.data?.message
      const message = error.response?.data?.reason || responseMessage ||
        'Unable to save the stop-loss/target rule on the server. Refresh positions and retry.'
      notify(message)
      return true
    })
    .then(async (failed) => {
      ++latestRead
      pendingSaves--
      if (failed) await syncRiskRules()
      return !failed
    })
  return saveQueue
}

export const keepSaved = (rule) => {
  riskRules.value = { ...riskRules.value, [rule.tsym]: rule }
  syncRiskMirrors()
}

// Broker-affecting changes are displayed only after the server acknowledges them.
export const updateRule = (
  position,
  fields,
  deltas: { slDelta?: number; targetDelta?: number } = {}
) => {
  if (!usesServerManagedAccount) {
    notify('Server-side stop-loss and target need the server-managed Flattrade account.')
    return false
  }
  const tsym = position.tsym
  const monitorOnly = Object.keys(fields).length === 1 && 'monitor' in fields && !Object.keys(deltas).length
  if ((!monitorOnly && ownsParent(tsym)) || protectionBusy.value.has(tsym)) return false
  const existing = armedRule(tsym)
  if (!existing) {
    notify(`${tsym}: ${reconciliationRequired.value[tsym]?.message ||
      'No confirmed protection rule. Refresh positions, then use + to add a stop-loss or target.'}`)
    return false
  }
  const next = { ...existing, ...fields }
  if (deltas.slDelta && next.slPrice != null) next.slPrice = round(next.slPrice + deltas.slDelta)
  if (deltas.targetDelta && next.targetPrice != null) next.targetPrice = round(next.targetPrice + deltas.targetDelta)

  console.log(`[risk] ${existing ? 'update' : 'create'} ${tsym}`, { fields, deltas, monitor: next.monitor })
  if (!brokerStopEnabled(tsym) && !stopsFor(tsym).length) keepSaved(next)
  enqueue(async () => {
    keepSaved({ ...next, ...(await patchRiskRule(tsym, { ...fields, ...deltas })) })
    if (stopsFor(tsym).length) await syncRiskRules()
  })
  return true
}

const switchArmedMonitors = () => {
  const monitor = currentMonitor()
  for (const position of allPositions()) {
    const rule = riskRules.value[position.tsym]
    const nextMonitor = rule?.mode === 'target_trail' ? 'server' : monitor
    if (rule?.status === 'armed' && rule.monitor !== nextMonitor) {
      updateRule(position, { monitor: nextMonitor })
    }
  }
}
watch(useUiTriggers, switchArmedMonitors)

export const dropRule = (tsym) => {
  if (ownsParent(tsym) || protectionBusy.value.has(tsym)) return
  if (stopsFor(tsym).length) {
    notify('Turn off SL-LMT and wait for broker cancellation before removing protection.')
    return
  }
  console.log(`[risk] removing rule ${tsym}`)
  const { [tsym]: _removed, ...rest } = riskRules.value
  riskRules.value = rest
  syncRiskMirrors()
  enqueue(() => deleteRiskRule(tsym))
}

const positionQuantity = (position) => Math.abs(Number(position.netQty || position.netqty))

const setReconciledLevel = (position, settings) => {
  if (ownsParent(position.tsym) || protectionBusy.value.has(position.tsym)) return false
  if (!usesServerManagedAccount) {
    notify('Server-side stop-loss and target need the server-managed Flattrade account.')
    return false
  }
  return enqueue(async () => {
    const saved = await createManualRiskRule(position.tsym, { ...settings, monitor: currentMonitor() })
    const { [position.tsym]: _cleared, ...remaining } = reconciliationRequired.value
    reconciliationRequired.value = remaining
    keepSaved(saved)
  })
}

export const scheduleDefaultProtection = (tradingSymbol) => {
  if (enableStoploss.value || enableTarget.value) {
    pendingDefaultProtection.add(tradingSymbol)
  }
}

export const setStoploss = (position, type) => {
  const existing = armedRule(position.tsym)
  if (lotWiseSymbols.value.has(position.tsym) &&
      (type === 'convert_to_tsl' || type === 'trailing' || type === 'static' && enableTrailingStoploss.value)) {
    notify("Turn off Trailing Stoploss to set a fixed symbol SL in Lot-wise mode. Use each lot's Target trailing for broker-managed trailing.")
    return false
  }
  if (type === 'convert_to_tsl') {
    if (!existing || existing.slPrice == null) {
      console.error(`No existing SL to convert for ${position.tsym}`)
      return false
    }
    if (existing.mode === 'target_trail') {
      notify('Remove the trailing target before using a trailing stop-loss.')
      return false
    }
    const points = parseFloat(String(stoplossValue.value))
    return points > 0 && updateRule(position, { mode: 'trailing_sl', slPoints: points })
  }
  if (type === 'convert_to_sl') {
    if (!existing || existing.slPrice == null) return false
    return updateRule(position, { mode: 'static' })
  }

  if (!Number.isFinite(positionQuantity(position)) || positionQuantity(position) === 0) {
    console.log(`Quantity is zero for ${position.tsym}, no stoploss will be set.`)
    return false
  }
  const points = parseFloat(String(stoplossValue.value))
  if (!Number.isFinite(points) || !(points > 0)) {
    console.error(`Invalid stoploss value for ${position.tsym}`)
    notify('Enter a valid predefined stop-loss in points.')
    return false
  }

  const trailing = type === 'trailing' || (type === 'static' && enableTrailingStoploss.value)
  if (trailing && existing?.mode === 'target_trail') {
    notify('Remove the trailing target before using a trailing stop-loss.')
    return false
  }
  return setReconciledLevel(position, {
    kind: 'stop', stopPoints: points, targetPoints: null, trailingStop: trailing,
    targetTrailing: false, trailPoints: null
  })
}

export const removeStoploss = (position) => {
  const rule = armedRule(position.tsym)
  if (!rule) return
  if (rule.targetPrice == null) return dropRule(position.tsym)
  updateRule(position, { slPrice: null, slPoints: null, mode: rule.mode === 'target_trail' ? 'target_trail' : 'static' })
}
export const increaseStoploss = (position) => {
  if (armedRule(position.tsym)?.slPrice != null) updateRule(position, {}, { slDelta: 1 })
}
export const decreaseStoploss = (position) => {
  if (armedRule(position.tsym)?.slPrice != null) updateRule(position, {}, { slDelta: -1 })
}

export const setTarget = (position) => {
  if (!Number.isFinite(positionQuantity(position)) || positionQuantity(position) === 0) {
    console.log(`Quantity is zero for ${position.tsym}, no target will be set.`)
    return false
  }
  const points = parseFloat(String(targetValue.value))
  if (!Number.isFinite(points) || !(points > 0)) {
    console.error(`Invalid target value for ${position.tsym}`)
    notify('Enter a valid predefined target in points.')
    return false
  }
  return setReconciledLevel(position, {
    kind: 'target', stopPoints: null, targetPoints: points, trailingStop: false,
    targetTrailing: false, trailPoints: null
  })
}

export const removeTarget = (position) => {
  const rule = armedRule(position.tsym)
  if (!rule) return
  if (rule.slPrice == null) return dropRule(position.tsym)
  updateRule(position, {
    targetPrice: null,
    trailPoints: null,
    mode: rule.mode === 'target_trail' ? 'static' : rule.mode
  })
}
export const increaseTarget = (position) => {
  if (armedRule(position.tsym)?.targetPrice != null) updateRule(position, {}, { targetDelta: 1 })
}
export const decreaseTarget = (position) => {
  if (armedRule(position.tsym)?.targetPrice != null) updateRule(position, {}, { targetDelta: -1 })
}

// Manual price edits; clearing the field removes that level
export const setStoplossPrice = (position, price) => {
  if (price == null) return removeStoploss(position)
  if (armedRule(position.tsym)?.slPrice != null) updateRule(position, { slPrice: round(price) })
}
export const setTargetPrice = (position, price) => {
  if (price == null) return removeTarget(position)
  if (armedRule(position.tsym)?.targetPrice != null) updateRule(position, { targetPrice: round(price) })
}

// Arms default protection once a new position shows up in the position book.
export const checkStoplossesAndTargets = async () => {
  let success = true
  for (const tsym of pendingDefaultProtection) {
    const position = allPositions().find((item) => item.tsym === tsym)
    const quantity = Number(position?.netqty ?? position?.netQty)
    if (!position || !Number.isFinite(quantity) || quantity === 0 || armingDefaultProtection.has(tsym)) {
      success = false
      continue
    }
    armingDefaultProtection.add(tsym)
    try {
      await saveQueue
      const rule = await createDefaultRiskRule(tsym, {
        stopPoints: enableStoploss.value ? Number(stoplossValue.value) : null,
        targetPoints: enableTarget.value ? Number(targetValue.value) : null,
        trailingStop: enableTrailingStoploss.value,
        targetTrailing: enableTargetTrail.value,
        trailPoints: enableTargetTrail.value ? Number(targetTrailValue.value) : null,
        monitor: currentMonitor()
      })
      const { [tsym]: _cleared, ...remaining } = reconciliationRequired.value
      reconciliationRequired.value = remaining
      keepSaved(rule)
    } catch (error) {
      logRequestError('Unable to reconcile the opening fill', error)
      notify(`${tsym}: ${error.response?.data?.reason || error.response?.data?.message ||
        'Unable to verify opening fills. Refresh broker positions and orders before retrying protection.'}`)
      await syncRiskRules()
      success = false
    } finally {
      armingDefaultProtection.delete(tsym)
      pendingDefaultProtection.delete(tsym)
    }
  }
  return success
}
