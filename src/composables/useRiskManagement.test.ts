import { beforeEach, expect, it, vi } from 'vitest'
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

vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))
vi.mock('@/api/riskRules', () => ({ fetchRiskRules: vi.fn() }))
vi.mock('@/api/requestError', () => ({ logRequestError: vi.fn() }))

import { fetchRiskRules } from '@/api/riskRules'
import { logRequestError } from '@/api/requestError'
import { currentMonitor, getPositionRiskStatus, invalidateRiskReads, syncRiskRules } from './useRiskManagement'

const rule = {
  tsym: 'NIFTYCE',
  status: 'armed',
  mode: 'target_trail',
  monitor: 'server',
  rev: 3,
  slPrice: 90,
  targetPrice: 120,
  trailPoints: 5
}

beforeEach(() => {
  vi.clearAllMocks()
  brokerStops.value = []
  brokerStopsDisabledSymbols.value = new Set()
  lotWiseSymbols.value = new Set()
  reconciliationRequired.value = {}
  reconciliationStatus.value = null
  riskRules.value = {}
  riskSyncAvailable.value = false
  showToast.value = false
  toastMessage.value = ''
})

it('uses the server monitor exclusively', () => {
  expect(currentMonitor()).toBe('server')
})

it('reports protection only for a fresh successful server reconciliation', () => {
  const scheduler = {
    currentStatus: 'success',
    lastSuccessfulAt: 5000,
    positions: { NIFTYCE: 'OPEN – PROTECTED' }
  }
  expect(getPositionRiskStatus({
    tsym: 'NIFTYCE', scheduler, riskSyncAvailable: true, now: 6000
  })).toBe('OPEN – PROTECTED')
  expect(getPositionRiskStatus({
    tsym: 'NIFTYCE', scheduler: { ...scheduler, currentStatus: 'failed' },
    riskSyncAvailable: true, now: 6000
  })).toBe('OPEN – RECOVERING')
  expect(getPositionRiskStatus({
    tsym: 'NIFTYCE', recovery: { recoveryStatus: 'ACTION_REQUIRED' },
    scheduler, riskSyncAvailable: true, now: 6000
  })).toBe('ACTION REQUIRED')
})

it('loads the server rule, broker stops, grouping mode, and recovery state together', async () => {
  const stop = { symbol: 'NIFTYCE', groupId: 'entry-order-1', state: 'armed', orderId: 'stop-1' }
  vi.mocked(fetchRiskRules).mockResolvedValue({
    rules: [rule],
    brokerStops: [stop],
    lotWiseSymbols: ['NIFTYCE'],
    brokerStopsDisabledSymbols: [],
    reconciliation: [{ tsym: 'OTHER', status: 'RECONCILIATION_REQUIRED' }],
    reconciliationStatus: { currentStatus: 'success', positions: {} }
  })

  await syncRiskRules()

  expect(riskRules.value.NIFTYCE).toEqual(rule)
  expect(brokerStops.value).toEqual([stop])
  expect(lotWiseSymbols.value.has('NIFTYCE')).toBe(true)
  expect(reconciliationRequired.value.OTHER.status).toBe('RECONCILIATION_REQUIRED')
  expect(reconciliationStatus.value.currentStatus).toBe('success')
  expect(riskSyncAvailable.value).toBe(true)
})

it('ignores an older snapshot that resolves after a newer server refresh', async () => {
  let resolveOlder
  let resolveNewer
  vi.mocked(fetchRiskRules)
    .mockReturnValueOnce(new Promise(resolve => { resolveOlder = resolve }))
    .mockReturnValueOnce(new Promise(resolve => { resolveNewer = resolve }))

  const older = syncRiskRules()
  const newer = syncRiskRules()
  resolveNewer({ rules: [{ ...rule, rev: 4 }], brokerStops: [], lotWiseSymbols: [] })
  await newer
  resolveOlder({ rules: [rule], brokerStops: [], lotWiseSymbols: [] })
  await older

  expect(riskRules.value.NIFTYCE.rev).toBe(4)
})

it('invalidates an in-flight snapshot before a protection edit', async () => {
  let resolveOlder
  vi.mocked(fetchRiskRules).mockReturnValueOnce(new Promise(resolve => { resolveOlder = resolve }))
  const older = syncRiskRules()

  invalidateRiskReads()
  vi.mocked(fetchRiskRules).mockResolvedValueOnce({
    rules: [{ ...rule, rev: 5 }], brokerStops: [], lotWiseSymbols: []
  })
  await syncRiskRules()
  resolveOlder({ rules: [rule], brokerStops: [], lotWiseSymbols: [] })
  await older

  expect(riskRules.value.NIFTYCE.rev).toBe(5)
})

it('marks protection status unavailable when the server snapshot is incomplete', async () => {
  vi.mocked(fetchRiskRules).mockResolvedValue({ rules: [] })

  await syncRiskRules()

  expect(riskSyncAvailable.value).toBe(false)
  expect(logRequestError).toHaveBeenCalledWith(
    'Unable to load stop-loss and target rules',
    expect.any(Error)
  )
})

it('announces recent server outcomes once with the reconciliation detail', async () => {
  vi.spyOn(Date, 'now').mockReturnValue(100_000)
  vi.mocked(fetchRiskRules).mockResolvedValue({
    rules: [{ ...rule, status: 'closed', updatedAt: 99_999 }],
    brokerStops: [],
    lotWiseSymbols: [],
    reconciliation: [{ tsym: 'NIFTYCE', message: 'broker fill is pending' }]
  })

  await syncRiskRules()
  const message = 'NIFTYCE: CLOSED: broker fill is pending'
  expect(toastMessage.value).toBe(message)
  expect(showToast.value).toBe(true)
  await syncRiskRules()
  expect(toastMessage.value).toBe(message)
})
