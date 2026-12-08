import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PositionsTableComponent from './PositionsTableComponent.vue'
import { brokerLots } from '@/composables/useLotPositions'
import {
  currentTime, flatTradePositionBook, flatTradeBook, positionLTPs, riskSyncAvailable, selectedBroker
} from '@/stores/globalStore'
import { brokerStops, protectionBusy } from '@/stores/brokerProtection'

const protectionMocks = vi.hoisted(() => ({
  changeBrokerLevel: vi.fn(),
  placeGroupBrokerStop: vi.fn(),
  cancelGroupBrokerStop: vi.fn(),
  openBrokerLots: vi.fn(() => [])
}))

vi.mock('@/composables/useBrokerProtection', () => protectionMocks)
vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))

const position = {
  tsym: 'NIFTYCE', netqty: '150', exch: 'NFO', prd: 'M', lp: 105,
  totbuyavgprc: '100', totsellavgprc: '0', rpnl: 0, ls: 75
}
const lots = [
  { lotId: 'L1', symbol: 'NIFTYCE', side: 'long', quantity: 75, remainingQuantity: 75,
    entryOrderId: 'ENTRY-1', entryAveragePrice: 100, stopLoss: 90, target: 120, realizedPnl: 0 },
  { lotId: 'L2', symbol: 'NIFTYCE', side: 'long', quantity: 75, remainingQuantity: 75,
    entryOrderId: 'ENTRY-1', entryAveragePrice: 100, stopLoss: 90, target: 120, realizedPnl: 0 }
]
const stop = {
  symbol: 'NIFTYCE', lotId: 'L1', groupId: 'ENTRY-1', trigger: 90, target: 120,
  step: 10, state: 'armed', orderId: 'STOP-1'
}

const mountTable = () => mount(PositionsTableComponent, {
  props: { selectedBroker: { brokerName: 'Flattrade' }, positions: [position] }
})

afterEach(() => {
  brokerLots.value = []
  brokerStops.value = []
  flatTradePositionBook.value = []
  flatTradeBook.value = []
  positionLTPs.value = {}
  selectedBroker.value = null
  riskSyncAvailable.value = false
  protectionBusy.value = new Set()
  protectionMocks.changeBrokerLevel.mockClear()
  protectionMocks.openBrokerLots.mockClear()
  protectionMocks.placeGroupBrokerStop.mockClear()
  protectionMocks.cancelGroupBrokerStop.mockClear()
})

const setupGroupedPosition = () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [position]
  brokerLots.value = lots.map(lot => ({ ...lot }))
  brokerStops.value = [{ ...stop }]
  riskSyncAvailable.value = true
}

it('shows the SL-LMT action between Side and SL without client trailing controls', () => {
  setupGroupedPosition()
  const wrapper = mountTable()

  const headers = wrapper.findAll('thead th').map(header => header.text())
  expect(headers.slice(4, 7)).toEqual(['Side', 'SL-LMT', 'SL'])
  expect(headers).toContain('Target')
  expect(headers).not.toContain('TSL')
  expect(headers).not.toContain('Target Trailing')
  expect(wrapper.text()).toContain('Group 1 · 2 lot(s)')
  expect(wrapper.find('[aria-label="Edit virtual SL"]').attributes('value')).toBe('85.00')
  expect(wrapper.find('[aria-label="Edit virtual target"]').attributes('value')).toBe('125.00')
  expect(wrapper.text()).not.toContain('SL-LMT:')
  const cells = wrapper.find('.lot-position-row').findAll('td')
  expect(cells[6].get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('85.00')
  expect(cells[8].get('[aria-label="Edit virtual target"]').attributes('value')).toBe('125.00')
  expect(cells[6].text()).not.toContain('Not active')
  expect(cells[6].find('input').exists()).toBe(true)
  expect(cells[8].find('input').exists()).toBe(true)
  expect(cells[6].find('[aria-label*="Delete"]').exists()).toBe(false)
  expect(cells[2].text()).not.toContain('ENTRY-1')
})

it('keeps virtual levels independent when broker confirmation is unresolved', () => {
  setupGroupedPosition()
  brokerStops.value = [{ ...stop, state: 'uncertain', message: 'Broker order missing or ambiguous' }]
  brokerLots.value = brokerLots.value.map(lot => ({ ...lot, virtualStopLoss: 90, virtualTarget: 120 }))
  const wrapper = mountTable()
  const groupRow = wrapper.find('.lot-position-row')

  expect(groupRow.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('90.00')
  expect(groupRow.get('[aria-label="Edit virtual target"]').attributes('value')).toBe('120.00')
  expect(groupRow.text()).toContain('Check broker')
  expect(groupRow.get('[aria-label="Update SL-LMT from SL"]').attributes('disabled')).toBeDefined()
  expect(groupRow.get('[aria-label="Cancel SL-LMT"]').attributes('disabled')).toBeDefined()
  expect(groupRow.find('button[aria-label="Place SL-LMT for group ENTRY-1"]').exists()).toBe(false)
  expect(groupRow.find('[aria-label="Increase virtual SL by Rs 1"]').exists()).toBe(true)
  expect(groupRow.find('[aria-label="Increase virtual target by Rs 1"]').exists()).toBe(true)
})

it('shows virtual SL and target without broker status or fallback text', () => {
  setupGroupedPosition()
  brokerStops.value = []
  brokerLots.value = brokerLots.value.map(lot => ({ ...lot, virtualStopLoss: 90, virtualTarget: 120 }))
  const wrapper = mountTable()
  const groupRow = wrapper.find('.lot-position-row')

  expect(groupRow.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('90.00')
  expect(groupRow.get('[aria-label="Edit virtual target"]').attributes('value')).toBe('120.00')
  expect(groupRow.text()).not.toContain('Check broker')
})

it('shows an emergency exit as pending rather than protected and prevents another exit', () => {
  setupGroupedPosition()
  brokerStops.value = [{ ...stop, kind: 'emergency_exit', state: 'exiting', message: 'Emergency limit exit awaiting broker confirmation' }]
  const wrapper = mountTable()
  const groupRow = wrapper.find('.lot-position-row')

  expect(groupRow.text()).toContain('Exit pending')
  expect(groupRow.text()).toContain('Exiting')
  expect(groupRow.text()).not.toContain('Exit Lot')
  expect(groupRow.find('[aria-label="Increase trigger by Rs 1"]').exists()).toBe(false)
})

it('shows LTP-based inactive controls without creating broker protection', async () => {
  setupGroupedPosition()
  const wrapper = mountTable()
  const cells = wrapper.find('.lot-position-row').findAll('td')
  expect(cells[6].get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('85.00')
  expect(cells[8].get('[aria-label="Edit virtual target"]').attributes('value')).toBe('125.00')
  expect(cells[6].text()).not.toContain('Not active')
  expect(protectionMocks.changeBrokerLevel).not.toHaveBeenCalled()
})

it('keeps an active virtual target fixed when LTP changes', async () => {
  setupGroupedPosition()
  brokerLots.value = brokerLots.value.map(lot => ({ ...lot, virtualTarget: 120 }))
  const wrapper = mountTable()
  const groupRow = wrapper.find('.lot-position-row')
  positionLTPs.value = { NIFTYCE: 110 }
  await wrapper.vm.$nextTick()
  expect(groupRow.findAll('td')[8].get('[aria-label="Edit virtual target"]').attributes('value')).toBe('120.00')
  wrapper.unmount()
})

it('counts and exits contract lots even when they belong to one group', async () => {
  setupGroupedPosition()
  const wrapper = mountTable()

  expect((wrapper.find('tbody .exit-lots-input').element as HTMLInputElement).value).toBe('2')
  await wrapper.find('tbody .exit-lots-input').setValue('1')
  await wrapper.find('tbody button[title="Exit 1 lot(s)"]').trigger('click')
  const [emittedPosition, requestedLots] = wrapper.emitted('exit-position')?.[0] ?? []
  expect(emittedPosition).toMatchObject({ tsym: position.tsym })
  expect(requestedLots).toBe(1)
})

it('allows selecting a contract-lot quantity within a group', async () => {
  setupGroupedPosition()
  const wrapper = mountTable()
  const row = wrapper.find('.lot-position-row')
  const input = row.find('.exit-lots-input')
  expect((input.element as HTMLInputElement).value).toBe('2')
  await input.setValue('1')
  await row.find('button.btn-outline-danger').trigger('click')
  expect(wrapper.emitted('exit-lot')?.[0]).toEqual([expect.objectContaining({ groupId: 'ENTRY-1' }), 1, 75])
})

it('keeps mobile group stop and selected-lot exit actions separate', async () => {
  setupGroupedPosition()
  brokerStops.value = []
  const wrapper = mountTable()
  const row = wrapper.get('.lot-mobile-row')
  await row.get('[aria-label="Place SL-LMT for group ENTRY-1"]').trigger('click')
  expect(protectionMocks.placeGroupBrokerStop).toHaveBeenLastCalledWith('NIFTYCE', 'L1', 85)
  await row.get('.exit-lots-input').setValue('1')
  await row.get('button.btn-outline-danger').trigger('click')
  expect(wrapper.emitted('exit-lot')?.[0]).toEqual([expect.objectContaining({ groupId: 'ENTRY-1' }), 1, 75])
})

it('keeps broker position P&L independent of expired or incomplete lot groups', () => {
  setupGroupedPosition()
  const brokerPosition = { ...position, netqty: '75', netavgprc: '100', rpnl: '600' }
  flatTradePositionBook.value = [brokerPosition]
  positionLTPs.value = { NIFTYCE: 110 }
  currentTime.value = Date.now()
  brokerLots.value = [
    { ...lots[0], remainingQuantity: 0, realizedPnl: 300, exitTimestamp: currentTime.value - 61_000 },
    { ...lots[1], realizedPnl: 0, entryAveragePrice: 90 }
  ]
  const wrapper = mount(PositionsTableComponent, {
    props: { selectedBroker: { brokerName: 'Flattrade' }, positions: [brokerPosition] }
  })

  const cells = wrapper.find('tbody tr').findAll('td')
  expect(cells[11].text()).toBe('600.00')
  expect(cells[12].text()).toBe('750.00')
  expect(wrapper.text()).toContain('Realized: 600.00')
})

it('marks lot realized P&L unavailable when an exit price is missing', () => {
  setupGroupedPosition()
  brokerLots.value = [{ ...lots[0], remainingQuantity: 50, exitAveragePrice: null }]
  flatTradePositionBook.value = [{ ...position, netqty: '50' }]
  const wrapper = mountTable()

  const realized = wrapper.find('.lot-position-row').findAll('td')[11]
  expect(realized.text()).toBe('-')
  expect(realized.attributes('title')).toBe('Lot realized P&L is unavailable')
  expect(wrapper.text()).toContain('R.P&L: -')
})

it('uses parent fallback for stale ledger quantities and then shows reconciled entry groups', async () => {
  setupGroupedPosition()
  const brokerPosition = { ...position, netqty: '60', ls: '20' }
  flatTradePositionBook.value = [brokerPosition]
  brokerLots.value = [{
    ...lots[0], quantity: 20, remainingQuantity: 20, entryOrderId: 'ENTRY-1'
  }]
  const wrapper = mount(PositionsTableComponent, {
    props: { selectedBroker: { brokerName: 'Flattrade' }, positions: [brokerPosition] }
  })
  expect(wrapper.findAll('.lot-position-row')).toHaveLength(1)
  expect(wrapper.text()).toContain('Parent / carry-forward · 3 lot(s)')

  brokerLots.value = ['ENTRY-1', 'ENTRY-2', 'ENTRY-3'].map((entryOrderId, index) => ({
    ...lots[0], lotId: `L${index + 1}`, quantity: 20, remainingQuantity: 20, entryOrderId,
    ...(index > 0 ? { stopLoss: null, target: null, protectionEnabled: false } : {})
  }))
  await wrapper.vm.$nextTick()
  expect(wrapper.findAll('.lot-position-row')).toHaveLength(3)
  expect(wrapper.text()).toContain('Group 3 · 1 lot(s)')
  expect(wrapper.text()).not.toContain('Lot groups need reconciliation; check broker')
  expect(wrapper.text()).not.toContain('Check broker')
})

it('shows a carry-forward group without claiming managed ownership when the server ledger is empty', () => {
  setupGroupedPosition()
  brokerLots.value = []
  const wrapper = mountTable()

  expect(wrapper.findAll('.lot-position-row')).toHaveLength(1)
  expect(wrapper.text()).toContain('Parent / carry-forward · 2 lot(s)')
  expect(wrapper.find('.lot-position-row').find('[aria-label="Increase trigger by Rs 1"]').exists()).toBe(false)
})

it('shows the remaining two of five lots after a chronological partial close', () => {
  setupGroupedPosition()
  const trade = (id: string, side: 'B' | 'S', quantity: number, time: string) => ({
    tsym: position.tsym, exch: 'NFO', prd: 'M', norenordno: id, flid: id,
    trantype: side, flqty: String(quantity), flprc: '100', fltm: `02-12-2026 ${time}`
  })
  flatTradeBook.value = [
    trade('B1', 'B', 225, '09:20:00'), trade('S1', 'S', 225, '09:21:00'),
    trade('B2', 'B', 375, '09:22:00'), trade('S2', 'S', 225, '09:23:00')
  ]
  const wrapper = mountTable()
  expect(wrapper.text()).toContain('Group 1 · 0 / 3 lot(s)')
  expect(wrapper.text()).toContain('Group 2 · 2 / 5 lot(s)')
  expect(wrapper.find('.lot-position-row').classes()).toContain('closed-position')
})

it('offers only group SL-LMT placement using the displayed SL without a dialog', async () => {
  setupGroupedPosition()
  brokerStops.value = []
  const wrapper = mountTable()
  expect(wrapper.find('[aria-label="Place parent SL-LMT for NIFTYCE"]').exists()).toBe(false)
  await wrapper.find('tbody button[aria-label="Place SL-LMT for group ENTRY-1"]').trigger('click')
  expect(protectionMocks.placeGroupBrokerStop).toHaveBeenLastCalledWith('NIFTYCE', 'L1', 85)
  expect(wrapper.emitted('place-stop-order')).toBeUndefined()
  brokerLots.value = brokerLots.value.map(lot => ({ ...lot, virtualStopLoss: 94 }))
  await wrapper.vm.$nextTick()
  await wrapper.get('.lot-mobile-row button[aria-label="Place SL-LMT for group ENTRY-1"]').trigger('click')
  expect(protectionMocks.placeGroupBrokerStop).toHaveBeenLastCalledWith('NIFTYCE', 'L1', 94)
  flatTradePositionBook.value = [{ ...position, netqty: '0' }]
  const closed = mount(PositionsTableComponent, {
    props: { selectedBroker: { brokerName: 'Flattrade' }, positions: [{ ...position, netqty: '0' }] }
  })
  expect(closed.find('tbody button[aria-label="Place parent SL-LMT for NIFTYCE"]').exists()).toBe(false)
  expect(closed.find('tbody tr').classes()).toContain('closed-position')
  expect(closed.find('.list-group-item').classes()).toContain('closed-position')
})

it('blocks broker actions while the displayed SL still has an unsaved draft', async () => {
  setupGroupedPosition()
  const protectedTable = mountTable()
  await protectedTable.get('.lot-position-row [aria-label="Edit virtual SL"]').setValue(97)
  expect(protectedTable.get('.lot-position-row [aria-label="Update SL-LMT from SL"]').attributes('disabled')).toBeDefined()
  protectedTable.unmount()

  brokerStops.value = []
  const unprotectedTable = mountTable()
  await unprotectedTable.get('.lot-position-row [aria-label="Edit virtual SL"]').setValue(98)
  expect(unprotectedTable.get('.lot-position-row [aria-label="Place SL-LMT for group ENTRY-1"]').attributes('disabled')).toBeDefined()
  expect(protectionMocks.placeGroupBrokerStop).not.toHaveBeenCalled()
  unprotectedTable.unmount()
})

it('copies SL to the confirmed broker stop and cancels it on desktop and mobile', async () => {
  setupGroupedPosition()
  brokerLots.value = brokerLots.value.map(lot => ({ ...lot, virtualStopLoss: 95 }))
  const wrapper = mountTable()
  const groupRow = wrapper.find('.lot-position-row')

  expect(groupRow.find('[aria-label="Decrease virtual SL by Rs 1"]').exists()).toBe(true)
  expect(groupRow.find('[aria-label="Increase virtual SL by Rs 1"]').exists()).toBe(true)
  expect(groupRow.find('button[aria-label="Place SL-LMT for group ENTRY-1"]').exists()).toBe(false)
  expect(groupRow.findAll('td')[5].text()).toContain('90.00')
  expect(groupRow.find('[aria-label="Edit trigger"]').exists()).toBe(false)
  await groupRow.get('[aria-label="Update SL-LMT from SL"]').trigger('click')
  expect(protectionMocks.changeBrokerLevel).toHaveBeenLastCalledWith('NIFTYCE', 'L1', 'trigger', 95, 'ENTRY-1')
  await groupRow.get('[aria-label="Cancel SL-LMT"]').trigger('click')
  expect(protectionMocks.cancelGroupBrokerStop).toHaveBeenLastCalledWith('NIFTYCE', 'L1')
  const mobileGroup = wrapper.get('.lot-mobile-row')
  await mobileGroup.get('[aria-label="Update SL-LMT from SL"]').trigger('click')
  expect(protectionMocks.changeBrokerLevel).toHaveBeenLastCalledWith('NIFTYCE', 'L1', 'trigger', 95, 'ENTRY-1')
  await mobileGroup.get('[aria-label="Cancel SL-LMT"]').trigger('click')
  expect(protectionMocks.cancelGroupBrokerStop).toHaveBeenLastCalledWith('NIFTYCE', 'L1')
  wrapper.unmount()
})
