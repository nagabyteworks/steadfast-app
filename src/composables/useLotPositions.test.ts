import { nextTick } from 'vue'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  positionLTPs, showToast, stoplosses, targets, toastMessage, trailingStoplosses, useUiTriggers
} from '@/stores/globalStore'

vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))
vi.mock('@/api/lots', () => ({
  fetchLots: vi.fn(),
  syncLots: vi.fn(async () => ({ lots: [] })),
  triggerLot: vi.fn(async () => ({})),
  updateLotProtection: vi.fn(),
  exitLots: vi.fn()
}))
import { triggerLot, updateLotProtection } from '@/api/lots'
import { brokerLots, checkLotProtectionTriggers, saveLotProtection } from './useLotPositions'

const lot = (lotId, overrides = {}) => ({
  lotId, symbol: 'NIFTYCE', side: 'long', remainingQuantity: 75, status: 'OPEN',
  protectionEnabled: true, stopLoss: 90, target: null, monitor: 'server', ...overrides
})

beforeEach(() => {
  vi.clearAllMocks()
  useUiTriggers.value = false
  showToast.value = false
  positionLTPs.value = { NIFTYCE: 85 }
  brokerLots.value = []
  stoplosses.value = {}
  trailingStoplosses.value = {}
  targets.value = {}
})

it('only triggers lots the browser monitors, and only while the UI monitor is selected', async () => {
  brokerLots.value = [lot('server-lot'), lot('ui-lot', { monitor: 'ui' })]

  await checkLotProtectionTriggers()
  expect(triggerLot).not.toHaveBeenCalled()

  useUiTriggers.value = true
  await checkLotProtectionTriggers()
  expect(triggerLot).toHaveBeenCalledTimes(1)
  expect(triggerLot).toHaveBeenCalledWith('ui-lot', { reason: 'Stop-loss', ltp: 85 })
})

it('moves protected lots to the selected monitor when the switch changes', async () => {
  brokerLots.value = [lot('protected'), lot('unprotected', { stopLoss: null })]
  vi.mocked(updateLotProtection).mockResolvedValue({ lot: lot('protected', { monitor: 'ui' }) })

  useUiTriggers.value = true
  await nextTick()

  expect(updateLotProtection).toHaveBeenCalledTimes(1)
  expect(updateLotProtection).toHaveBeenCalledWith('protected', { monitor: 'ui' })
})

it('shows a lot change at once and restores it when the server rejects it', async () => {
  brokerLots.value = [lot('L1')]
  vi.mocked(updateLotProtection).mockRejectedValue({ response: { data: { message: 'Active lot not found' } } })

  const saving = saveLotProtection('L1', { stopLoss: 80 })
  expect(brokerLots.value[0].stopLoss).toBe(80)
  await saving

  expect(brokerLots.value[0].stopLoss).toBe(90)
  expect(toastMessage.value).toBe('Active lot not found')
})

it('lets the position-level stop-loss or target override the lots\' own, one kind at a time', async () => {
  useUiTriggers.value = true
  brokerLots.value = [lot('ui-lot', { monitor: 'ui', stopLoss: 90, target: 120 })]
  positionLTPs.value = { NIFTYCE: 85 }

  stoplosses.value = { NIFTYCE: 95 }
  await checkLotProtectionTriggers()
  expect(triggerLot).not.toHaveBeenCalled()

  // A trailing stop-loss at the position level overrides the lot stop-loss the same way.
  stoplosses.value = { NIFTYCE: null }
  trailingStoplosses.value = { NIFTYCE: 95 }
  await checkLotProtectionTriggers()
  expect(triggerLot).not.toHaveBeenCalled()

  trailingStoplosses.value = { NIFTYCE: null }
  targets.value = { NIFTYCE: 130 }
  await checkLotProtectionTriggers()
  expect(triggerLot).toHaveBeenCalledWith('ui-lot', { reason: 'Stop-loss', ltp: 85 })
})
