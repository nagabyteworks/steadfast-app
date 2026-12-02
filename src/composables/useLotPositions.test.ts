import { afterEach, expect, it, vi } from 'vitest'
import {
  currentTime, flatTradePositionBook, positionLTPs, selectedBroker, showToast, toastMessage
} from '@/stores/globalStore'
import { brokerLots, deriveLotPositions, exitableLotCount, groupedLotPositionsBySymbol, saveLotProtection } from './useLotPositions'

vi.mock('@/api/lots', () => ({
  fetchLots: vi.fn(),
  syncLots: vi.fn(),
  updateLotProtection: vi.fn(),
  exitLots: vi.fn(),
  exitLot: vi.fn()
}))
import { updateLotProtection } from '@/api/lots'

const position = { tsym: 'NIFTYCE', netqty: '150', exch: 'NFO', prd: 'M', lp: 105, ls: 75 }
const lot = (lotId: string, overrides = {}) => ({
  lotId, symbol: 'NIFTYCE', side: 'long', quantity: 75, remainingQuantity: 75,
  entryOrderId: 'ENTRY-1', entryAveragePrice: 100, status: 'OPEN', stopLoss: 90, target: 120,
  realizedPnl: 0, unrealizedPnl: 375, ...overrides
})

afterEach(() => {
  brokerLots.value = []
  flatTradePositionBook.value = []
  positionLTPs.value = {}
  selectedBroker.value = null
  showToast.value = false
  toastMessage.value = ''
  vi.clearAllMocks()
})

it('groups contract lots by entry order and exits at group granularity', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [position]
  brokerLots.value = [lot('L1'), lot('L2')]

  const [group] = groupedLotPositionsBySymbol.value['NIFTYCE']
  expect(group.groupId).toBe('ENTRY-1')
  expect(group.groupLotIds).toEqual(['L1', 'L2'])
  expect(group.lotCount).toBe(2)
  expect(group.quantity).toBe(150)
  expect(group.remainingQuantity).toBe(150)
  expect(exitableLotCount(position)).toBe(1)
})

it('shows a closed lot for at most one minute', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [position]
  const now = Date.now()
  currentTime.value = now
  brokerLots.value = [lot('L1', { remainingQuantity: 0, status: 'CLOSED', exitTimestamp: now - 59_000 })]
  expect(groupedLotPositionsBySymbol.value['NIFTYCE']).toHaveLength(1)

  currentTime.value = now + 2_000
  expect(groupedLotPositionsBySymbol.value['NIFTYCE']).toHaveLength(0)
})

it('does not show an unconfirmed lot-level edit when the server rejects it', async () => {
  brokerLots.value = [lot('L1')]
  vi.mocked(updateLotProtection).mockRejectedValueOnce({
    response: { data: { message: 'A confirmed SL-LMT is required' } }
  })

  const saving = saveLotProtection('L1', { stopLoss: 80 })
  expect(brokerLots.value[0].stopLoss).toBe(90)
  await saving
  expect(brokerLots.value[0].stopLoss).toBe(90)
  expect(toastMessage.value).toBe('A confirmed SL-LMT is required')
})

it('calculates unrealized lot P&L after reconciling excess entry quantity', () => {
  const fills = [
    { tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'B', norenordno: 'ENTRY-1', flqty: '150', flprc: '100' }
  ]
  const derived = deriveLotPositions({ ...position, netqty: '75' }, fills, 110, 75)
  expect(derived.map(item => item.remainingQuantity)).toEqual([75, 0])
  expect(derived.map(item => item.unrealizedPnl)).toEqual([750, 0])
})

it('applies the broker price factor and does not invent missing lot exit prices', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ ...position, netqty: '50', prcftr: '2' }]
  positionLTPs.value = { NIFTYCE: 110 }
  brokerLots.value = [lot('L1', { remainingQuantity: 50, exitAveragePrice: null, realizedPnl: 0 })]

  const [group] = groupedLotPositionsBySymbol.value['NIFTYCE']
  expect(group.realizedPnl).toBeNull()
  expect(group.unrealizedPnl).toBe(1000)
})

it('does not show an unrealized amount when the lot has no usable price', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ ...position, lp: null }]
  brokerLots.value = [lot('L1')]

  expect(groupedLotPositionsBySymbol.value['NIFTYCE'][0].unrealizedPnl).toBeNull()
})

it('calculates short lot gains and confirmed realized P&L with the price factor', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ ...position, netqty: '-50', prcftr: '2', lp: 90 }]
  brokerLots.value = [lot('L1', {
    side: 'short', remainingQuantity: 50, exitAveragePrice: 95, realizedPnl: 125
  })]

  const [group] = groupedLotPositionsBySymbol.value['NIFTYCE']
  expect(group.realizedPnl).toBe(250)
  expect(group.unrealizedPnl).toBe(1000)
})
