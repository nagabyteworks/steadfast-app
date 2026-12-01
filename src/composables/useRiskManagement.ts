import { usesServerManagedAccount } from '@/config/profile'
import { fetchRiskRules } from '@/api/riskRules'
import { logRequestError } from '@/api/requestError'
import {
  brokerStops,
  brokerStopsDisabledSymbols,
  lotWiseSymbols
} from '@/stores/brokerProtection'
import {
  reconciliationRequired,
  reconciliationStatus,
  riskRules,
  riskSyncAvailable,
  showToast,
  toastMessage
} from '@/stores/globalStore'

const OUTCOME_WINDOW_MS = 5 * 60 * 1000
const announcedOutcomes = new Set<string>()
let latestRead = 0

const notify = (message: string) => {
  toastMessage.value = message
  showToast.value = true
}

export const currentMonitor = () => 'server'
export const invalidateRiskReads = () => { ++latestRead }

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
    reconciliationRequired.value = Object.fromEntries((data.reconciliation ?? []).map((item) => [item.tsym, item]))
    reconciliationStatus.value = data.reconciliationStatus ?? null
    const next = {}
    for (const rule of data.rules) {
      next[rule.tsym] = rule
      announceOutcome(rule)
    }
    riskRules.value = next
    riskSyncAvailable.value = true
  } catch (error) {
    if (read !== latestRead) return
    riskSyncAvailable.value = false
    reconciliationStatus.value = null
    logRequestError('Unable to load stop-loss and target rules', error)
  }
}
