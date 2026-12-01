import { nextTick } from 'vue'
import { beforeEach, expect, it, vi } from 'vitest'
import {
  enableTargetTrail, positionLTPs, showToast, stoplosses, targets, toastMessage, trailingStoplosses, useUiTriggers, riskSyncAvailable, riskRules
} from '@/stores/globalStore'
import { brokerStops, lotWiseSymbols } from '@/stores/brokerProtection'

vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))
vi.mock('@/api/lots', () => ({
  fetchLots: vi.fn(),
  syncLots: vi.fn(async () => ({ lots: [] })),
  triggerLot: vi.fn(async () => ({})),
  updateLotProtection: vi.fn(),
  exitLots: vi.fn()
}))
import { fetchLots, syncLots, triggerLot, updateLotProtection } from '@/api/lots'
import { brokerLots, checkLotProtectionTriggers, deriveLotPositions, refreshBrokerLots, saveLotProtection } from './useLotPositions'

const lot = (lotId, overrides = {}) => ({
  lotId, symbol: 'NIFTYCE', side: 'long', remainingQuantity: 75, status: 'OPEN',
  protectionEnabled: true, stopLoss: 90, target: null, monitor: 'server', ...overrides
})

beforeEach(() => {
  vi.clearAllMocks()
  enableTargetTrail.value = false
  useUiTriggers.value = false
  showToast.value = false
  positionLTPs.value = { NIFTYCE: 85 }
  brokerLots.value = []
  riskSyncAvailable.value = true
  brokerStops.value = []
  riskRules.value = {}
  lotWiseSymbols.value.clear()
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

it('moves newly loaded browser-monitored lots to Server when entry trailing has locked the switch', async () => {
  enableTargetTrail.value = true
  useUiTriggers.value = true
  vi.mocked(updateLotProtection).mockResolvedValueOnce({ lot: lot('restored') })
  brokerLots.value = [lot('restored', { monitor: 'ui' })]
  await nextTick()
  expect(useUiTriggers.value).toBe(false)
  expect(updateLotProtection).toHaveBeenCalledWith('restored', { monitor: 'server' })
})

it('does not display an unconfirmed lot change when the server rejects it', async () => {
  brokerLots.value = [lot('L1')]
  vi.mocked(updateLotProtection).mockRejectedValue({ response: { data: { message: 'Active lot not found' } } })

  const saving = saveLotProtection('L1', { stopLoss: 80 })
  expect(brokerLots.value[0].stopLoss).toBe(90)
  await saving

  expect(brokerLots.value[0].stopLoss).toBe(90)
  expect(toastMessage.value).toBe('Active lot not found')
})

it('keeps a saved lot level visible when an older refresh completes after the edit', async () => {
  brokerLots.value = [lot('L1', { stopLoss: null })]
  let finishRead: (value: { lots: ReturnType<typeof lot>[] }) => void
  vi.mocked(fetchLots).mockReturnValueOnce(new Promise(resolve => { finishRead = resolve }))
  const refresh = refreshBrokerLots()
  vi.mocked(updateLotProtection).mockResolvedValueOnce({ lot: lot('L1', { stopLoss: 95 }) })
  await saveLotProtection('L1', { stopLoss: 95, protectionEnabled: true, monitor: 'server' })
  finishRead({ lots: [lot('L1', { stopLoss: null })] })
  await refresh
  expect(brokerLots.value[0].stopLoss).toBe(95)
})

it('syncs a displayed fill lot before saving its own protection and leaves siblings unchanged', async () => {
  const [displayed] = deriveLotPositions(
    { tsym: 'NIFTYCE', netqty: '150', exch: 'NFO', prd: 'M', ls: '75' },
    [{ tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'B', norenordno: 'A1', flqty: '150', flprc: '100' }],
    105, 75
  )
  vi.mocked(syncLots).mockResolvedValueOnce({
    lots: [lot('NIFTYCE:A1:L1', { stopLoss: null }), lot('NIFTYCE:A1:L2', { stopLoss: null })]
  })
  vi.mocked(updateLotProtection).mockResolvedValueOnce({ lot: lot('NIFTYCE:A1:L1', { stopLoss: 95 }) })
  await saveLotProtection(displayed.lotId, { stopLoss: 95, protectionEnabled: true, monitor: 'server' })
  expect(updateLotProtection).toHaveBeenCalledWith('NIFTYCE:A1:L1', {
    stopLoss: 95, protectionEnabled: true, monitor: 'server'
  })
  expect(brokerLots.value.map(item => item.stopLoss)).toEqual([95, null])
})

it('suppresses broker-owned lots, including all lots covered by a position stop', async () => {
  useUiTriggers.value = true
  brokerLots.value = [lot('L1', { monitor: 'ui' }), lot('L2', { monitor: 'ui' })]
  const row = { symbol: 'NIFTYCE', lotId: null, state: 'modifying', trigger: 90, target: 120, step: 5, orderId: '23' }
  brokerStops.value = [row]
  await checkLotProtectionTriggers()
  expect(triggerLot).not.toHaveBeenCalled()

  lotWiseSymbols.value.add('NIFTYCE')
  stoplosses.value = { NIFTYCE: 98 }
  brokerStops.value = [{ ...row, lotId: 'L1' }]
  await checkLotProtectionTriggers()
  expect(triggerLot).toHaveBeenCalledTimes(1)
  expect(triggerLot).toHaveBeenCalledWith('L2', { reason: 'Stop-loss', ltp: 85 })
})

it('uses the first crossing of separate symbol and lot levels in lot-wise mode', async () => {
  useUiTriggers.value = true
  lotWiseSymbols.value.add('NIFTYCE')
  brokerLots.value = [lot('L1', { monitor: 'ui', target: 110 })]
  riskRules.value = { NIFTYCE: {
    tsym: 'NIFTYCE', status: 'armed', mode: 'static', side: 'long', monitor: 'ui', slPrice: 95, targetPrice: 120
  } }
  positionLTPs.value = { NIFTYCE: 110 }
  await checkLotProtectionTriggers()
  expect(triggerLot).toHaveBeenCalledWith('L1', { reason: 'Target', ltp: 110 })

  brokerLots.value = [lot('L1', { monitor: 'ui', target: 110 })]
  positionLTPs.value = { NIFTYCE: 94 }
  await checkLotProtectionTriggers()
  expect(triggerLot).toHaveBeenCalledWith('L1', { reason: 'Stop-loss', ltp: 94 })
})

it('monitors a fixed target through the lot exit path with broker SL-LMT On and Lot-wise Off', async () => {
  useUiTriggers.value = true
  brokerLots.value = [lot('L1', { monitor: 'ui', target: 120 })]
  brokerStops.value = [{
    symbol: 'NIFTYCE', lotId: 'L1', state: 'armed', trigger: 90, target: 120, step: null, orderId: 'S1'
  }]
  positionLTPs.value = { NIFTYCE: 89 }
  await checkLotProtectionTriggers()
  expect(triggerLot).not.toHaveBeenCalled()
  positionLTPs.value = { NIFTYCE: 120 }
  await checkLotProtectionTriggers()
  expect(triggerLot).toHaveBeenCalledWith('L1', { reason: 'Target', ltp: 120 })
})

it('uses the symbol monitor without re-enabling a disabled lot’s own levels', async () => {
  useUiTriggers.value = true
  lotWiseSymbols.value.add('NIFTYCE')
  brokerLots.value = [lot('L1', { monitor: 'server', target: 110, protectionEnabled: false })]
  riskRules.value = { NIFTYCE: {
    tsym: 'NIFTYCE', status: 'armed', mode: 'static', side: 'long', monitor: 'ui', slPrice: null, targetPrice: 120
  } }
  positionLTPs.value = { NIFTYCE: 110 }
  await checkLotProtectionTriggers()
  expect(triggerLot).not.toHaveBeenCalled()
  brokerLots.value = [lot('L1', { monitor: 'server', target: 110, protectionEnabled: false })]
  positionLTPs.value = { NIFTYCE: 120 }
  await checkLotProtectionTriggers()
  expect(triggerLot).toHaveBeenCalledWith('L1', { reason: 'Target', ltp: 120 })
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
