import { createDefaultRiskRule, editBrokerTriggers, patchRiskRule, setBrokerStop, setLotWise } from '@/api/riskRules'
import { updateLotProtection } from '@/api/lots'
import { usesServerManagedAccount } from '@/config/profile'
import {
  riskRules, riskSyncAvailable, selectedBroker, showToast, stoplossValue, targetTrailValue,
  targetValue, toastMessage,
} from '@/stores/globalStore'
import { brokerStopEnabled, lotWiseSymbols, protectionBusy, stopFor } from '@/stores/brokerProtection'
import { brokerLots, isLotExitable, refreshBrokerLots } from './useLotPositions'
import { currentMonitor, syncRiskRules } from './useRiskManagement'

export const openBrokerLots = (symbol: string) =>
  brokerLots.value.filter(lot => lot.symbol === symbol && isLotExitable(lot))

const notify = (message: string) => {
  toastMessage.value = message
  showToast.value = true
}

const change = async (symbol: string, operation: () => Promise<void>) => {
  if (!usesServerManagedAccount || selectedBroker.value?.brokerName !== 'Flattrade' ||
      protectionBusy.value.has(symbol)) return
  if (!riskSyncAvailable.value) {
    notify('Refresh protection status before changing it.')
    return
  }
  protectionBusy.value.add(symbol)
  let failure: string
  try {
    await operation()
  } catch (error) {
    failure = error.response?.data?.message || error.message || 'Protection change not confirmed.'
  } finally {
    try {
      await Promise.all([syncRiskRules(), refreshBrokerLots()])
      if (!riskSyncAvailable.value) throw new Error()
    } catch {
      failure ||= 'Unable to confirm updated protection. Refresh before retrying.'
    } finally {
      protectionBusy.value.delete(symbol)
      if (failure) notify(failure)
    }
  }
}

export const changeLotWise = (symbol: string) => change(symbol, async () => {
  await setLotWise(symbol, !lotWiseSymbols.value.has(symbol))
})

export const changeBrokerStop = (symbol: string) => change(symbol, async () => {
  await setBrokerStop(symbol, !brokerStopEnabled(symbol), Number(stoplossValue.value))
})

const positive = (value: unknown, name: string) => {
  const points = Number(value)
  if (!Number.isFinite(points) || points <= 0) throw new Error(`Set a positive ${name} first.`)
  return points
}

const level = (entry, side, points, direction) => {
  const price = Number((positive(entry, 'entry price') + direction * (side === 'long' || side === 'BUY' ? 1 : -1) *
    positive(points, 'distance in points')).toFixed(2))
  if (price <= 0) throw new Error(`Reduce the ${direction < 0 ? 'stop-loss' : 'target'} distance in points; the resulting price must be above zero.`)
  return price
}

const lotPatch = (lot, enabled: boolean) => enabled ? {
  targetTrailing: true, monitor: currentMonitor(), trailPoints: positive(targetTrailValue.value, 'trailing step'),
  stopLoss: positive(lot.stopLoss ?? level(lot.entryAveragePrice, lot.side, stoplossValue.value, -1), 'stop-loss'),
  target: positive(lot.target ?? level(lot.entryAveragePrice, lot.side, targetValue.value, 1), 'target'),
} : { targetTrailing: false, monitor: currentMonitor() }

export const changeBrokerLevel = (symbol: string, lotId: string | null, field: 'trigger' | 'target', price: number | null) =>
  change(symbol, async () => {
    if (!lotId && field === 'trigger' && !stopFor(symbol)) {
      await editBrokerTriggers(symbol, positive(price, 'trigger price'))
      return
    }
    const row = stopFor(symbol, lotId)
    if (row?.state !== 'armed' || !row.orderId) throw new Error('Wait for a confirmed broker stop before editing its levels.')
    if (price == null && (field === 'trigger' || row.step != null)) throw new Error('Turn off SL-LMT before removing its trigger; turn off target trailing before removing its target.')
    const value = price == null ? null : positive(price, field)
    if (lotId) {
      await updateLotProtection(lotId, { [field === 'trigger' ? 'stopLoss' : 'target']: value })
    } else {
      await patchRiskRule(symbol, {
        [field === 'trigger' ? 'slPrice' : 'targetPrice']: value, rev: riskRules.value[symbol]?.rev,
      })
    }
  })

export const changeLotTrailing = (lot) => change(lot.symbol, async () => {
  if (!lotWiseSymbols.value.has(lot.symbol)) throw new Error("Enable Lot-wise before changing a lot's target trailing.")
  if (stopFor(lot.symbol)) throw new Error('Disable symbol target trailing and wait for broker cancellation first.')
  if (!isLotExitable(lot)) throw new Error("Wait for this lot's pending exit to finish before changing protection.")
  const persisted = openBrokerLots(lot.symbol).find(item => item.lotId === lot.lotId)
  if (!persisted) throw new Error('Refresh the lot ledger before enabling protection.')
  await updateLotProtection(lot.lotId, lotPatch(persisted, !stopFor(lot.symbol, lot.lotId)?.step))
})

export const changePositionTrailing = (symbol: string) => change(symbol, async () => {
  const active = riskRules.value[symbol]
  const rule = active?.status === 'armed' ? active : null
  const revision = rule?.rev == null ? {} : { rev: rule.rev }
  const disableRule = () => patchRiskRule(symbol, { mode: 'static', trailPoints: null, monitor: currentMonitor(), ...revision })
  if (lotWiseSymbols.value.has(symbol) && !stopFor(symbol)) {
    await refreshBrokerLots()
    const lots = openBrokerLots(symbol)
    if (!lots.length) throw new Error('No open lots available. Refresh the lot ledger.')
    const missing = lots.filter(lot => !stopFor(symbol, lot.lotId)?.step)
    const enabled = missing.length > 0
    const changes = (enabled ? missing : lots).map(lot => [lot.lotId, lotPatch(lot, enabled)] as const)
    let updated = 0
    for (const [lotId, patch] of changes) {
      try {
        await updateLotProtection(lotId, patch)
        updated++
      } catch (error) {
        throw new Error(`${updated}/${changes.length} lot change(s) acknowledged. ${error.response?.data?.message || 'Refresh broker status.'}`)
      }
    }
    return
  }

  if (stopFor(symbol) || rule?.mode === 'target_trail') {
    await disableRule()
    return
  }
  if (rule?.mode === 'trailing_sl') throw new Error('Switch the trailing stop-loss to a fixed stop first.')
  const trailPoints = positive(targetTrailValue.value, 'trailing step')
  if (!rule) {
    await createDefaultRiskRule(symbol, {
      stopPoints: positive(stoplossValue.value, 'stop-loss distance'), targetPoints: positive(targetValue.value, 'target distance'),
      trailingStop: false, targetTrailing: true, trailPoints, monitor: 'server'
    })
  } else {
    await patchRiskRule(symbol, {
      mode: 'target_trail', trailPoints, monitor: 'server', ...revision,
      ...(rule.slPrice == null && { slPrice: positive(level(rule.entry, rule.side, stoplossValue.value, -1), 'stop-loss'), slPoints: Number(stoplossValue.value) }),
      ...(rule.targetPrice == null && { targetPrice: positive(level(rule.entry, rule.side, targetValue.value, 1), 'target') })
    })
  }
})
