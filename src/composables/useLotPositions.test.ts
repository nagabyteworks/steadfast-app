import { afterEach, expect, it, vi } from 'vitest'
import {
  currentTime, flatTradePositionBook, flatTradeBook, flatOrderBook, pendingManualStopGroups, manualStopOrderGroupKey,
  positionLTPs, selectedBroker, showToast, toastMessage
} from '@/stores/globalStore'
import { brokerLots, deriveLotPositions, exitableLotCount, groupedLotPositionsBySymbol, refreshVirtualLevels, saveLotProtection, saveVirtualStop, saveVirtualTarget, saveVirtualTrailing, exitSingleLot } from './useLotPositions'
import { placeOrderForPosition } from './useOrderManagement'
vi.mock('./useOrderManagement', () => ({ placeOrderForPosition: vi.fn() }))
vi.mock('./useRiskManagement', () => ({ syncRiskRules: vi.fn() }))

vi.mock('@/api/lots', () => ({
  fetchLots: vi.fn(),
  syncLots: vi.fn(),
  updateLotProtection: vi.fn(),
  updateVirtualStop: vi.fn(),
  updateVirtualTarget: vi.fn(),
  updateVirtualTrailing: vi.fn(),
  exitLots: vi.fn(),
  exitLot: vi.fn()
}))
import { fetchLots, updateLotProtection, updateVirtualStop, updateVirtualTarget, updateVirtualTrailing, exitLot } from '@/api/lots'

const position = { tsym: 'NIFTYCE', netqty: '150', exch: 'NFO', prd: 'M', lp: 105, ls: 75 }
const lot = (lotId: string, overrides = {}) => ({
  lotId, symbol: 'NIFTYCE', side: 'long', quantity: 75, remainingQuantity: 75,
  entryOrderId: 'ENTRY-1', entryAveragePrice: 100, status: 'OPEN', stopLoss: 90, target: 120,
  realizedPnl: 0, unrealizedPnl: 375, ...overrides
})

afterEach(() => {
  brokerLots.value = []
  flatTradePositionBook.value = []
  flatTradeBook.value = []
  flatOrderBook.value = []
  pendingManualStopGroups.value = {}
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
  expect(exitableLotCount(position)).toBe(2)
})

it('warns that pending broker stops need manual handling when a target is activated', async () => {
  const member = lot('L1')
  brokerLots.value = [member]
  vi.mocked(updateVirtualTarget).mockResolvedValue({ lots: [{ ...member, virtualTarget: 120 }] })
  await saveVirtualTarget(member, 120)
  expect(brokerLots.value[0].virtualTarget).toBe(120)
  expect(showToast.value).toBe(true)
  expect(toastMessage.value).toContain('pending broker stops')
})

it('saves target trailing for the group and keeps its acknowledged state', async () => {
  const member = lot('L1')
  brokerLots.value = [member]
  vi.mocked(updateVirtualTrailing).mockResolvedValue({ lots: [{ ...member, virtualTarget: 120, virtualTargetTrailStep: 10 }] })
  await saveVirtualTrailing({ ...member, groupLotIds: ['L1', 'L2'] }, 10, 120)
  expect(updateVirtualTrailing).toHaveBeenCalledWith('L1', 10, 120, undefined)
  expect(brokerLots.value[0].virtualTargetTrailStep).toBe(10)
})

it('removes the group target and trailing from the acknowledgement without changing another leg', async () => {
  const member = lot('L1', { virtualTarget: 120, virtualTargetTrailStep: 10 })
  const other = lot('L2', { entryOrderId: 'ENTRY-2', virtualTarget: 130, virtualTargetTrailStep: 5 })
  brokerLots.value = [member, other]
  vi.mocked(updateVirtualTarget).mockResolvedValue({
    lots: [{ ...member, virtualTarget: null, virtualTargetTrailStep: null }]
  })
  await saveVirtualTarget(member, null)
  expect(updateVirtualTarget).toHaveBeenCalledWith('L1', null)
  expect(brokerLots.value[0]).toMatchObject({ virtualTarget: null, virtualTargetTrailStep: null })
  expect(brokerLots.value[1]).toEqual(other)
  expect(toastMessage.value).toContain('Group target removed')
})

it('sends the explicitly associated manual order ID with a virtual SL update', async () => {
  const member = lot('L1', { groupId: 'ENTRY-1' })
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test' }
  flatOrderBook.value = [{ norenordno: 'manual', tsym: 'NIFTYCE', prctyp: 'SL-LMT', status: 'TRIGGER_PENDING' }]
  pendingManualStopGroups.value[manualStopOrderGroupKey('Flattrade', 'test', 'manual')] = 'ENTRY-1'
  brokerLots.value = [member]
  vi.mocked(updateVirtualStop).mockResolvedValue({ lots: [{ ...member, virtualStopLoss: 90, virtualTrailPendingStop: 95 }] })
  vi.mocked(fetchLots).mockResolvedValue({ lots: [{ ...member, virtualStopLoss: 90, virtualTrailPendingStop: 95 }] })
  await saveVirtualStop(member, 95)
  expect(updateVirtualStop).toHaveBeenCalledWith('L1', 95, 'manual')
  expect(brokerLots.value[0].virtualStopLoss).toBe(90)
  expect(brokerLots.value[0].virtualTrailPendingStop).toBe(95)
  expect(toastMessage.value).toContain('awaiting confirmation')
})

it('refreshes after a WebSocket notification received during a virtual-level write', async () => {
  const member = lot('L1', { virtualTarget: 100 })
  brokerLots.value = [member]
  let finish: (value: { lots: unknown[] }) => void = () => {}
  vi.mocked(updateVirtualTarget).mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  vi.mocked(fetchLots).mockResolvedValueOnce({ lots: [{ ...member, virtualTarget: 130 }] })
  const saving = saveVirtualTarget(member, 120)
  await refreshVirtualLevels()
  expect(fetchLots).not.toHaveBeenCalled()
  finish({ lots: [{ ...member, virtualTarget: 120 }] })
  await saving
  expect(fetchLots).toHaveBeenCalledOnce()
  expect(brokerLots.value[0].virtualTarget).toBe(130)
})

it('shows a closed lot for at most one minute', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ ...position, netqty: '0' }]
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

it('uses an explicit parent-price fallback instead of inventing exits for incomplete history', () => {
  const fills = [
    { tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'B', norenordno: 'ENTRY-1', flqty: '150', flprc: '100' }
  ]
  const derived = deriveLotPositions({ ...position, netqty: '75', netavgprc: '100' }, fills, 110, 75)
  expect(derived.map(item => item.remainingQuantity)).toEqual([75])
  expect(derived.map(item => item.unrealizedPnl)).toEqual([750])
  expect(derived[0].legacy).toBe(true)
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
  flatTradePositionBook.value = [{ ...position, netqty: '75', lp: null }]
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

const fill = (order: string, side: 'B' | 'S', lots: number, price: number, time: string) => ({
  tsym: position.tsym, exch: 'NFO', prd: 'M', norenordno: order, flid: order,
  trantype: side, flqty: String(lots * 75), flprc: String(price), fltm: time
})

it('closes three lots before a five-lot re-entry and reduces only the new group to two lots', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [position]
  const history = [
    fill('B1', 'B', 3, 100, '30-09-2026 09:20:00'),
    fill('S1', 'S', 3, 110, '30-09-2026 09:21:00'),
    fill('B2', 'B', 5, 120, '09:22:00 30-09-2026'),
    fill('S2', 'S', 3, 125, '09:23:00 30-09-2026')
  ]
  expect(deriveLotPositions({ ...position, netqty: '0' }, history.slice(0, 2)))
    .toHaveLength(3)
  flatTradeBook.value = [...history].reverse().concat(history[2])
  const groups = groupedLotPositionsBySymbol.value[position.tsym]
  expect(groups).toHaveLength(2)
  expect(groups[0]).toMatchObject({
    groupId: 'B1', lotCount: 3, quantity: 225, remainingQuantity: 0,
    entryAveragePrice: 100, exitAveragePrice: 110, status: 'closed', realizedPnl: 2250
  })
  expect(groups[1]).toMatchObject({
    groupId: 'B2', lotCount: 5, quantity: 375, remainingQuantity: 150,
    entryAveragePrice: 120, exitAveragePrice: 125, realizedPnl: 1125, serverOwned: false,
    groupLotIds: []
  })
})

it('allocates short covers FIFO and opens only the reversing order remainder', () => {
  const history = [
    fill('SHORT', 'S', 3, 120, '30-09-2026 09:20:00'),
    fill('COVER', 'B', 1, 110, '30-09-2026 09:21:00'),
    fill('REVERSE', 'B', 4, 100, '30-09-2026 09:22:00')
  ]
  const derived = deriveLotPositions(position, history, 110)
  expect(derived.filter(item => item.side === 'SELL').reduce((sum, item) => sum + item.realizedPnl, 0))
    .toBeCloseTo(3750)
  expect(derived.filter(item => item.side === 'BUY').map(item => item.remainingQuantity)).toEqual([75, 75])
})

it('shows carry-forward lots from the short parent price without fabricating ownership', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ ...position, netqty: '-150', totsellavgprc: '125', lp: 120 }]
  const [group] = groupedLotPositionsBySymbol.value[position.tsym]
  expect(group).toMatchObject({
    side: 'SELL', remainingQuantity: 150, lotCount: 2, entryAveragePrice: 125,
    unrealizedPnl: 750, legacy: true, serverOwned: false, groupLotIds: []
  })
})

it('attaches only compatible genuine ledger IDs to history-derived groups', () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'USER' }
  flatTradePositionBook.value = [position]
  flatTradeBook.value = [fill('ENTRY-1', 'B', 2, 100, '30-09-2026 09:20:00')]
  brokerLots.value = ['L1', 'L2'].map(id => lot(id, { account: 'OTHER', exchange: 'NFO', productType: 'M' }))
  expect(groupedLotPositionsBySymbol.value[position.tsym][0].serverOwned).toBe(false)
  brokerLots.value = brokerLots.value.map(item => ({ ...item, account: 'USER' }))
  expect(groupedLotPositionsBySymbol.value[position.tsym][0]).toMatchObject({
    serverOwned: true, lotId: 'L1', groupLotIds: ['L1', 'L2']
  })
})

it('shows persisted low-premium virtual defaults on a history-derived entry group', () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'USER' }
  flatTradePositionBook.value = [{ ...position, lp: 2.10 }]
  flatTradeBook.value = [fill('ENTRY-1', 'B', 2, 2.15, '30-09-2026 09:20:00')]
  brokerLots.value = ['L1', 'L2'].map(id => lot(id, {
    account: 'USER', exchange: 'NFO', productType: 'M', entryAveragePrice: 2.15,
    virtualStopLoss: 0.05, virtualTarget: 12.15, virtualTargetTrailStep: 10
  }))
  expect(groupedLotPositionsBySymbol.value[position.tsym][0]).toMatchObject({
    serverOwned: true, virtualStopLoss: 0.05, virtualTarget: 12.15, virtualTargetTrailStep: 10
  })
})

it('keeps same-symbol product allocations separate without overwriting a parent group', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  const short = { ...position, prd: 'I', netqty: '-75' }
  flatTradePositionBook.value = [position, short]
  flatTradeBook.value = [
    fill('MARGIN', 'B', 2, 100, '02-12-2026 09:20:00'),
    { ...fill('INTRADAY', 'S', 1, 110, '02-12-2026 09:21:00'), prd: 'I' }
  ]
  expect(groupedLotPositionsBySymbol.value[position.tsym].map(group =>
    [group.productType, group.side, group.remainingQuantity])).toEqual([['M', 'BUY', 150], ['I', 'SELL', 75]])
  expect(exitableLotCount(position)).toBe(2)
  expect(exitableLotCount(short)).toBe(1)
})

it('exits an unowned display group with its actual remaining quantity, not a synthetic lot ID', async () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ ...position, netqty: '225' }]
  await exitSingleLot({
    lotId: 'synthetic', symbol: position.tsym, exchange: 'NFO', productType: 'M',
    side: 'BUY', remainingQuantity: 150, serverOwned: false
  })

  expect(placeOrderForPosition).toHaveBeenCalledWith('S', null,
    expect.objectContaining({ netqty: 150, netQty: 150, tsym: position.tsym }))
  expect(exitLot).not.toHaveBeenCalled()
})

it('exits only the selected quantity of an unowned group', async () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ ...position, netqty: '225' }]
  await exitSingleLot({
    lotId: 'synthetic', symbol: position.tsym, exchange: 'NFO', productType: 'M',
    side: 'BUY', remainingQuantity: 150, serverOwned: false
  }, 1, 75)
  expect(placeOrderForPosition).toHaveBeenCalledWith('S', null,
    expect.objectContaining({ netqty: 75, netQty: 75 }))
})
