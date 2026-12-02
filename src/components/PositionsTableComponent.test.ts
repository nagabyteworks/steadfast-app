import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import PositionsTableComponent from './PositionsTableComponent.vue'
import { brokerLots } from '@/composables/useLotPositions'
import {
  flatTradePositionBook, riskSyncAvailable, selectedBroker
} from '@/stores/globalStore'
import { brokerStops, protectionBusy } from '@/stores/brokerProtection'

const protectionMocks = vi.hoisted(() => ({
  changeBrokerLevel: vi.fn(),
  openBrokerLots: vi.fn(() => [])
}))

vi.mock('@/composables/useBrokerProtection', () => protectionMocks)
vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))

const position = {
  tsym: 'NIFTYCE', netqty: '150', exch: 'NFO', prd: 'M', lp: 105,
  totbuyavgprc: '100', totsellavgprc: '0', rpnl: 0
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
  selectedBroker.value = null
  riskSyncAvailable.value = false
  protectionBusy.value = new Set()
  protectionMocks.changeBrokerLevel.mockClear()
  protectionMocks.openBrokerLots.mockClear()
})

const setupGroupedPosition = () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [position]
  brokerLots.value = lots.map(lot => ({ ...lot }))
  brokerStops.value = [{ ...stop }]
  riskSyncAvailable.value = true
}

it('shows entry-order groups without an SL-LMT column or client trailing controls', () => {
  setupGroupedPosition()
  const wrapper = mountTable()

  const headers = wrapper.findAll('thead th').map(header => header.text())
  expect(headers).not.toContain('SL-LMT')
  expect(headers).toContain('Target')
  expect(headers).not.toContain('TSL')
  expect(headers).not.toContain('Target Trailing')
  expect(wrapper.text()).toContain('Group 1 · 2 lot(s)')
  expect(wrapper.text()).toContain('90')
  expect(wrapper.text()).toContain('120')
  expect(wrapper.text()).not.toContain('SL-LMT:')
})

it('shows saved SL and target levels read-only while broker confirmation is unresolved', () => {
  setupGroupedPosition()
  brokerStops.value = [{ ...stop, state: 'uncertain', message: 'Broker order missing or ambiguous' }]
  const wrapper = mountTable()
  const groupRow = wrapper.find('.lot-position-row')

  expect(groupRow.text()).toContain('90')
  expect(groupRow.text()).toContain('120')
  expect(groupRow.text()).not.toContain('Check broker')
  expect(groupRow.find('[aria-label="Increase trigger by Rs 1"]').exists()).toBe(false)
  expect(groupRow.find('[aria-label="Increase target by Rs 1"]').exists()).toBe(false)
  expect(groupRow.find('[title="Broker order missing or ambiguous"]').exists()).toBe(true)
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

it('changes the grouped broker trigger in one-rupee increments', async () => {
  setupGroupedPosition()
  const wrapper = mountTable()

  await wrapper.find('button[aria-label="Increase trigger by Rs 1"]').trigger('click')

  expect(protectionMocks.changeBrokerLevel).toHaveBeenCalledWith(
    'NIFTYCE', 'L1', 'trigger', 91, 'ENTRY-1'
  )
})

it('counts and exits entry-order groups rather than contract lots', async () => {
  setupGroupedPosition()
  const wrapper = mountTable()

  expect(wrapper.findAll('.exit-lots-input')).toHaveLength(0)
  await wrapper.find('tbody button[title="Exit 1 lot group(s)"]').trigger('click')
  const [emittedPosition, requestedGroups] = wrapper.emitted('exit-position')?.[0] ?? []
  expect(emittedPosition).toMatchObject({ tsym: position.tsym })
  expect(requestedGroups).toBeUndefined()
})
