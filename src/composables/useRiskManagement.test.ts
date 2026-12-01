import { nextTick } from 'vue'
import { brokerStops, brokerStopsDisabledSymbols, lotWiseSymbols } from '@/stores/brokerProtection'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  enableStoploss,
  enableTarget,
  enableTargetTrail,
  enableTrailingStoploss,
  flatTradePositionBook,
  positionLTPs,
  reconciliationRequired,
  reconciliationStatus,
  riskRules,
  showToast,
  stoplosses,
  stoplossValue,
  targets,
  targetTrailValue,
  targetValue,
  trailingStoplosses,
  toastMessage,
  useUiTriggers
} from '@/stores/globalStore'

vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))
vi.mock('@/api/riskRules', () => ({
  fetchRiskRules: vi.fn(),
  createRiskRule: vi.fn(async (tsym, body) => ({ ...body, tsym, status: 'armed', rev: 1 })),
  createManualRiskRule: vi.fn(),
  patchRiskRule: vi.fn(),
  deleteRiskRule: vi.fn()
}))
import { createManualRiskRule, deleteRiskRule, fetchRiskRules, patchRiskRule } from '@/api/riskRules'
import {
  decreaseStoploss, decreaseTarget, dropRule, increaseStoploss, increaseTarget,
  removeStoploss, removeTarget, setStoploss, setStoplossPrice, setTarget, setTargetPrice,
  applyWebSocketRiskProgress, currentMonitor, getPositionRiskStatus, syncRiskMirrors, syncRiskRules, updateRule
} from './useRiskManagement'

const position = { tsym: 'NIFTYCE', exch: 'NFO', token: '123', netqty: '50', netavgprc: '100' }

it('never reports protection from a failed or stale reconciliation cycle', () => {
  const previousProtection = {
    currentStatus: 'success',
    lastSuccessfulAt: 1000,
    positions: { NIFTYCE: 'OPEN – PROTECTED' }
  }
  expect(getPositionRiskStatus({
    tsym: 'NIFTYCE', scheduler: { ...previousProtection, currentStatus: 'failed' },
    riskSyncAvailable: true, now: 2000
  })).toBe('OPEN – RECOVERING')
  expect(getPositionRiskStatus({
    tsym: 'NIFTYCE', scheduler: previousProtection, riskSyncAvailable: true, now: 11000
  })).toBe('OPEN – RECOVERING')
})

it('uses fresh broker status and preserves ACTION REQUIRED for unresolved positions', () => {
  const scheduler = {
    currentStatus: 'success', lastSuccessfulAt: 5000,
    positions: { NIFTYCE: 'OPEN – PROTECTED' }
  }
  expect(getPositionRiskStatus({
    tsym: 'NIFTYCE', scheduler, riskSyncAvailable: true, now: 6000
  })).toBe('OPEN – PROTECTED')
  expect(getPositionRiskStatus({
    tsym: 'NIFTYCE',
    recovery: { recoveryStatus: 'ACTION_REQUIRED' },
    scheduler: { ...scheduler, currentStatus: 'failed' },
    riskSyncAvailable: true, now: 6000
  })).toBe('ACTION REQUIRED')
})

beforeEach(() => {
  vi.clearAllMocks()
  enableStoploss.value = true
  enableTarget.value = true
  enableTrailingStoploss.value = false
  enableTargetTrail.value = false
  useUiTriggers.value = false
  stoplossValue.value = 10
  targetValue.value = 20
  targetTrailValue.value = 5
  flatTradePositionBook.value = [position]
  positionLTPs.value = { NIFTYCE: 100 }
  riskRules.value = {}
  brokerStops.value = []
  brokerStopsDisabledSymbols.value = new Set(['NIFTYCE'])
  lotWiseSymbols.value.clear()
  reconciliationRequired.value = {}
  reconciliationStatus.value = null
  showToast.value = false
  vi.mocked(patchRiskRule).mockResolvedValue({})
  vi.mocked(deleteRiskRule).mockResolvedValue({})
  vi.mocked(createManualRiskRule).mockImplementation(async (tsym, settings) => {
    const activePosition = flatTradePositionBook.value.find((item) => item.tsym === tsym)
    const side = Number(activePosition.netqty) > 0 ? 'long' : 'short'
    const sign = side === 'long' ? 1 : -1
    const existing = riskRules.value[tsym] || armed({ side, targetPrice: null, slPrice: null, slPoints: null })
    return settings.kind === 'stop'
      ? { ...existing, slPrice: 100 - sign * settings.stopPoints, slPoints: settings.stopPoints,
          mode: settings.trailingStop ? 'trailing_sl' : 'static' }
      : { ...existing, targetPrice: 100 + sign * settings.targetPoints,
          mode: settings.targetTrailing ? 'target_trail' : existing.mode, trailPoints: settings.trailPoints }
  })

})

const armed = (overrides = {}) => ({
  tsym: 'NIFTYCE', status: 'armed', instrument: 'NFO|123', side: 'long', entry: 100,
  monitor: 'server', mode: 'static', slPrice: 90, slPoints: 10, targetPrice: 120,
  trailPoints: null, ...overrides
})

it('switches armed rules between server and UI monitoring with the monitor toggle', async () => {
  riskRules.value = { NIFTYCE: armed() }
  useUiTriggers.value = true
  await vi.waitFor(() => {
    expect(currentMonitor()).toBe('ui')
    expect(riskRules.value.NIFTYCE.monitor).toBe('ui')
  })
  expect(patchRiskRule).toHaveBeenCalledWith('NIFTYCE', { monitor: 'ui' })

  useUiTriggers.value = false
  await vi.waitFor(() => expect(riskRules.value.NIFTYCE.monitor).toBe('server'))
})

it('adds a fixed target independently of the trailing default for new entries', async () => {
  enableTargetTrail.value = true
  expect(await setStoploss(position, 'static')).toBe(true)
  expect(await setTarget(position)).toBe(true)

  expect(stoplosses.value.NIFTYCE).toBe(90)
  expect(targets.value.NIFTYCE).toBe(120)
  expect(riskRules.value.NIFTYCE.mode).toBe('static')
  expect(createManualRiskRule).toHaveBeenCalledTimes(2)
  expect(vi.mocked(createManualRiskRule).mock.calls[0][1]).toMatchObject({
    kind: 'stop', stopPoints: 10, targetPoints: null
  })
})

it('uses a trailing stop-loss when the toggle is on and mirrors it as a TSL', async () => {
  enableTrailingStoploss.value = true
  await setStoploss(position, 'static')
  expect(riskRules.value.NIFTYCE).toMatchObject({ mode: 'trailing_sl', slPrice: 90, slPoints: 10 })
  expect(trailingStoplosses.value.NIFTYCE).toBe(90)
  expect(stoplosses.value.NIFTYCE).toBeNull()
})

it('keeps trailing stop-loss and target trailing mutually exclusive', async () => {
  enableTrailingStoploss.value = true
  await nextTick()
  enableTargetTrail.value = true
  await vi.waitFor(() => {
    expect(enableTrailingStoploss.value).toBe(false)
    expect(enableTargetTrail.value).toBe(true)
  })
})

it('only allows target trailing while the predefined target is enabled', async () => {
  enableTarget.value = false
  enableTargetTrail.value = true
  await vi.waitFor(() => expect(enableTargetTrail.value).toBe(false))

  enableTarget.value = true
  await nextTick()
  enableTargetTrail.value = true
  await nextTick()
  expect(enableTargetTrail.value).toBe(true)

  enableTarget.value = false
  await vi.waitFor(() => expect(enableTargetTrail.value).toBe(false))
})

it('does not apply a trailing stop-loss to a target-trailing rule', () => {
  riskRules.value = {
    NIFTYCE: { tsym: 'NIFTYCE', status: 'armed', mode: 'target_trail', slPrice: 90, targetPrice: 120, trailPoints: 5 }
  }
  expect(setStoploss(position, 'convert_to_tsl')).toBe(false)
  expect(riskRules.value.NIFTYCE.mode).toBe('target_trail')
})

it('computes short stop-loss and target on the opposite sides of the price', async () => {
  const short = { ...position, netqty: '-50' }
  flatTradePositionBook.value = [short]
  await setStoploss(short, 'static')
  await setTarget(short)
  expect(riskRules.value.NIFTYCE).toMatchObject({ side: 'short', slPrice: 110, targetPrice: 80 })
})

it('adds manual levels even when new-entry defaults are off and immediately clears a recovered mirror', async () => {
  enableStoploss.value = false
  enableTarget.value = false
  await nextTick()
  reconciliationRequired.value = { NIFTYCE: { status: 'RECONCILIATION_REQUIRED' } }
  expect(await setStoploss(position, 'static')).toBe(true)
  expect(stoplosses.value.NIFTYCE).toBe(90)
  expect(await setTarget(position)).toBe(true)
  expect(targets.value.NIFTYCE).toBe(120)
  expect(enableStoploss.value).toBe(false)
  expect(enableTarget.value).toBe(false)
})

it('allows separate symbol SL and target while lots hold independent broker stops', async () => {
  lotWiseSymbols.value.add(position.tsym)
  brokerStops.value = [{
    symbol: position.tsym, lotId: 'L1', state: 'armed', orderId: 'S1', trigger: 80, target: 140, step: 5
  }]
  expect(await setStoploss(position, 'static')).toBe(true)
  expect(await setTarget(position)).toBe(true)
  expect(stoplosses.value.NIFTYCE).toBe(90)
  expect(targets.value.NIFTYCE).toBe(120)
  expect(brokerStops.value[0].trigger).toBe(80)
})

it('explains how to use broker trailing instead of silently creating an unmonitored symbol TSL in lot-wise mode', async () => {
  lotWiseSymbols.value.add(position.tsym)
  enableTrailingStoploss.value = true
  expect(await setStoploss(position, 'static')).toBe(false)
  expect(createManualRiskRule).not.toHaveBeenCalled()
  expect(toastMessage.value).toMatch(/Turn off Trailing Stoploss.*fixed symbol SL/)
})

it('forces server monitoring while new-entry target trailing is enabled', async () => {
  useUiTriggers.value = true
  await nextTick()
  enableTargetTrail.value = true
  await nextTick()
  expect(useUiTriggers.value).toBe(false)
  useUiTriggers.value = true
  expect(currentMonitor()).toBe('server')
  await nextTick()
  expect(useUiTriggers.value).toBe(false)
  enableTargetTrail.value = false
  await nextTick()
  useUiTriggers.value = true
  await nextTick()
  expect(currentMonitor()).toBe('ui')
})

it('does not hide a saved manual level when an older rule refresh finishes after the save', async () => {
  let finishRead: (value: { rules: ReturnType<typeof armed>[]; brokerStops: []; lotWiseSymbols: [] }) => void
  vi.mocked(fetchRiskRules).mockReturnValueOnce(new Promise(resolve => { finishRead = resolve }))
  const refresh = syncRiskRules()
  await setStoploss(position, 'static')
  finishRead({ rules: [], brokerStops: [], lotWiseSymbols: [] })
  await refresh
  expect(stoplosses.value.NIFTYCE).toBe(90)
})

it('shows live WebSocket trailing progress and never rolls it back to an older API snapshot', async () => {
  riskRules.value = { NIFTYCE: armed({ mode: 'trailing_sl', rev: 7 }) }
  applyWebSocketRiskProgress([{ tsym: 'NIFTYCE', rev: 7, slPrice: 105 }])
  expect(trailingStoplosses.value.NIFTYCE).toBe(105)
  vi.mocked(fetchRiskRules).mockResolvedValueOnce({
    rules: [armed({ mode: 'trailing_sl', rev: 7 })], brokerStops: [], lotWiseSymbols: [], reconciliation: []
  })
  await syncRiskRules()
  expect(trailingStoplosses.value.NIFTYCE).toBe(105)
  applyWebSocketRiskProgress([{ tsym: 'NIFTYCE', rev: 6, slPrice: 120 }])
  expect(trailingStoplosses.value.NIFTYCE).toBe(105)
  riskRules.value = { NIFTYCE: armed({ mode: 'trailing_sl', rev: 8, side: 'short', slPrice: 110 }) }
  applyWebSocketRiskProgress([{ tsym: 'NIFTYCE', rev: 8, slPrice: 100 }])
  applyWebSocketRiskProgress([{ tsym: 'NIFTYCE', rev: 8, slPrice: 109 }])
  expect(trailingStoplosses.value.NIFTYCE).toBe(100)
})

it('rejects flat positions and invalid manual distances', () => {
  expect(setStoploss({ ...position, netqty: '0' }, 'static')).toBe(false)
  expect(setTarget({ ...position, netqty: '0' })).toBe(false)
  stoplossValue.value = 0
  targetValue.value = 0
  expect(setStoploss(position, 'static')).toBe(false)
  expect(setTarget(position)).toBe(false)
})

it('can re-add stop-loss and target after both levels were removed', async () => {
  positionLTPs.value = { NIFTYCE: 100 }
  expect(await setStoploss(position, 'static')).toBe(true)
  expect(await setTarget(position)).toBe(true)
  setStoplossPrice(position, null)
  setTargetPrice(position, null)
  expect(riskRules.value.NIFTYCE).toBeUndefined()

  expect(await setStoploss(position, 'static')).toBe(true)
  expect(await setTarget(position)).toBe(true)
  expect(riskRules.value.NIFTYCE).toMatchObject({
    slPrice: 90,
    targetPrice: 120,
  })
})

it('uses the confirmed first fill rather than LTP or average for manual protection', async () => {
  positionLTPs.value = { NIFTYCE: 200 }
  const response = armed({ entry: 150, slPrice: 140, targetPrice: null })
  vi.mocked(createManualRiskRule).mockResolvedValueOnce(response)
  expect(await setStoploss({ ...position, netavgprc: '125' }, 'static')).toBe(true)
  expect(riskRules.value.NIFTYCE).toMatchObject({ entry: 150, slPrice: 140 })
  expect(createManualRiskRule).toHaveBeenCalledWith('NIFTYCE', expect.objectContaining({ kind: 'stop', stopPoints: 10 }))
})

it('does not create manual protection when the first fill is unavailable', async () => {
  vi.mocked(createManualRiskRule).mockRejectedValueOnce({
    response: { data: { message: 'Position needs reconciliation: opening fill unavailable' } }
  })
  expect(await setStoploss(position, 'static')).toBe(false)
  expect(riskRules.value.NIFTYCE).toBeUndefined()
  expect(toastMessage.value).toBe('Position needs reconciliation: opening fill unavailable')
})

it('converts an existing stop to trailing and back without changing its level', () => {
  riskRules.value = { NIFTYCE: armed() }
  expect(setStoploss(position, 'convert_to_tsl')).toBe(true)
  expect(riskRules.value.NIFTYCE).toMatchObject({ mode: 'trailing_sl', slPrice: 90, slPoints: 10 })
  expect(setStoploss(position, 'convert_to_sl')).toBe(true)
  expect(riskRules.value.NIFTYCE).toMatchObject({ mode: 'static', slPrice: 90 })
})

it('does not convert a missing stop or create a rule without a token', () => {
  expect(setStoploss(position, 'convert_to_tsl')).toBe(false)
  expect(setStoploss(position, 'convert_to_sl')).toBe(false)
  expect(updateRule({ ...position, token: null }, { slPrice: 90 })).toBe(false)
  expect(riskRules.value).toEqual({})
})

it('adjusts and edits only existing stop and target levels', () => {
  riskRules.value = { NIFTYCE: armed() }
  increaseStoploss(position)
  decreaseTarget(position)
  expect(riskRules.value.NIFTYCE).toMatchObject({ slPrice: 91, targetPrice: 119 })
  decreaseStoploss(position)
  increaseTarget(position)
  expect(riskRules.value.NIFTYCE).toMatchObject({ slPrice: 90, targetPrice: 120 })
  setStoplossPrice(position, 95.127)
  setTargetPrice(position, 125.126)
  expect(riskRules.value.NIFTYCE).toMatchObject({ slPrice: 95.13, targetPrice: 125.13 })
})

it('removes each fixed level without losing the other, then drops the empty rule', () => {
  riskRules.value = { NIFTYCE: armed() }
  setStoplossPrice(position, null)
  expect(riskRules.value.NIFTYCE).toMatchObject({ slPrice: null, targetPrice: 120, mode: 'static' })
  setTargetPrice(position, null)
  expect(riskRules.value.NIFTYCE).toBeUndefined()
})

it('never removes broker trailing levels through the optimistic virtual-rule path', () => {
  brokerStops.value = [{
    symbol: 'NIFTYCE', lotId: null, state: 'armed', orderId: 'legacy',
    trigger: 90, target: 120, step: 5
  }]
  riskRules.value = { NIFTYCE: armed({ mode: 'target_trail', trailPoints: 5 }) }
  removeTarget(position)
  removeStoploss(position)
  expect(riskRules.value.NIFTYCE).toMatchObject({ slPrice: 90, targetPrice: 120, mode: 'target_trail', trailPoints: 5 })
  expect(patchRiskRule).not.toHaveBeenCalled()
})

it('mirrors only armed rules and clears removed rules', () => {
  riskRules.value = { NIFTYCE: armed({ mode: 'trailing_sl' }), OTHER: armed({ tsym: 'OTHER', status: 'done' }) }
  syncRiskMirrors()
  expect(trailingStoplosses.value.NIFTYCE).toBe(90)
  expect(stoplosses.value.NIFTYCE).toBeNull()
  expect(targets.value.NIFTYCE).toBe(120)
  expect(targets.value.OTHER).toBeUndefined()
  dropRule('NIFTYCE')
  expect(targets.value.NIFTYCE).toBeNull()
})

it('loads server outcomes and includes the recovery reason in the message', async () => {
  vi.mocked(fetchRiskRules).mockResolvedValue({ brokerStops: [], lotWiseSymbols: [], rules: [armed({ status: 'failed', message: 'exit failed', updatedAt: Date.now() })] })
  await vi.waitFor(async () => {
    await syncRiskRules()
    expect(riskRules.value.NIFTYCE?.status).toBe('failed')
  })

  expect(toastMessage.value).toBe('NIFTYCE: OPEN – RECOVERING: exit failed')
  expect(showToast.value).toBe(true)
})

it('retains and clears server reconciliation flags when risk rules are refreshed', async () => {
  vi.mocked(fetchRiskRules).mockResolvedValue({
    brokerStops: [], lotWiseSymbols: [],
    rules: [],
    reconciliation: [{
      tsym: 'NIFTYCE', status: 'RECONCILIATION_REQUIRED',
      recoveryStatus: 'ACTION_REQUIRED', message: 'opening fill unavailable'
    }],
    reconciliationStatus: {
      running: true, currentStatus: 'success', activePositionCount: 1,
      positions: { NIFTYCE: 'ACTION REQUIRED' }
    }
  })
  await syncRiskRules()
  expect(reconciliationRequired.value.NIFTYCE?.status).toBe('RECONCILIATION_REQUIRED')
  expect(reconciliationStatus.value.positions.NIFTYCE).toBe('ACTION REQUIRED')
  vi.mocked(fetchRiskRules).mockResolvedValue({ brokerStops: [], lotWiseSymbols: [], rules: [], reconciliation: [] })
  await syncRiskRules()
  expect(reconciliationRequired.value.NIFTYCE).toBeUndefined()
  expect(reconciliationStatus.value).toBeNull()
})
