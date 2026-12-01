// @vitest-environment jsdom
/* global jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import PositionsTableComponent from './PositionsTableComponent.vue'


import {
  flatTradePositionBook,
  flatTradeBook,
  positionLTPs,
  reconciliationRequired,
  riskRules, riskSyncAvailable,
  selectedBroker,
  stoplosses
} from '@/stores/globalStore'
import { brokerLots } from '@/composables/useLotPositions'
import { brokerStops, lotWiseSymbols } from '@/stores/brokerProtection'

vi.mock('@/api/lots', () => ({
  updateLotProtection: vi.fn(async (lotId, patch) => ({
    lot: { ...brokerLots.value.find(lot => lot.lotId === lotId), ...patch }
  }))
}))

const originalState = {
  positions: flatTradePositionBook.value,
  trades: flatTradeBook.value,
  prices: positionLTPs.value,
  reconciliation: reconciliationRequired.value,
  rules: riskRules.value,
  broker: selectedBroker.value
}

afterEach(() => {
  flatTradePositionBook.value = originalState.positions
  flatTradeBook.value = originalState.trades
  positionLTPs.value = originalState.prices
  reconciliationRequired.value = originalState.reconciliation
  riskRules.value = originalState.rules
  selectedBroker.value = originalState.broker
  lotWiseSymbols.value.clear()
  brokerStops.value = []
  brokerLots.value = []
})

it('keeps table cells compact and exposes broker status in the trailing control tooltip', async () => {
  const symbol = 'NIFTYCE'
  selectedBroker.value = { brokerName: 'Flattrade' }
  riskSyncAvailable.value = true
  flatTradePositionBook.value = [{ tsym: symbol, netqty: '50', exch: 'NFO', prd: 'M', lp: 105, ls: 50 }]
  brokerLots.value = [{ lotId: 'L1', symbol, side: 'long', quantity: 50, remainingQuantity: 50, entryAveragePrice: 100 }]
  lotWiseSymbols.value.add(symbol)
  brokerStops.value = [{ symbol, lotId: 'L1', state: 'uncertain', trigger: 90, target: 110, step: 3, orderId: 'A101' }]
  const wrapper = mount(PositionsTableComponent, { props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value } })
  const headers = wrapper.findAll('th').map(cell => cell.text())
  expect(headers[1]).toBe('Lot-wise')
  expect(headers).not.toContain('Type')
  expect(headers[headers.indexOf('Target') + 1]).toBe('Target trailing')
  expect(wrapper.find('[aria-label="Lot-wise"]').attributes('disabled')).toBeDefined()
  expect(wrapper.find('[aria-label="Expand lots"]').exists()).toBe(false)
  expect(wrapper.findAll('.lot-position-row')).toHaveLength(1)
  for (const selector of ['.lot-position-row', '.lot-mobile-row']) {
    const row = wrapper.get(selector)
    expect(row.text()).toContain('Check status')
    expect(row.text()).not.toContain('Recorded:')
    expect(row.text()).not.toContain('Per lot')
    expect(row.text()).not.toContain('Target trailing:')
    expect(row.text()).toContain('Check broker')
    expect(row.text()).not.toContain('90')
    expect(row.get('[aria-label="Target trailing"]').attributes('title'))
      .toMatch(/uncertain · #A101.*Trigger 90.*Target 110.*Step 3/)
  }
})

it('never shows historical protection levels or broker controls on a flat position', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{
    tsym: 'NIFTYCLOSED', netqty: '0', exch: 'NFO', prd: 'M', lp: 100
  }]
  brokerStops.value = [{
    symbol: 'NIFTYCLOSED', lotId: null, state: 'uncertain', trigger: 90, target: 120, step: 5, orderId: 'old'
  }]
  const wrapper = mount(PositionsTableComponent, {
    props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value }
  })
  expect(wrapper.find('tbody tr').findAll('td')[5].text()).toBe('-')
  expect(wrapper.find('tbody tr').findAll('td')[7].text()).toBe('-')
  expect(wrapper.find('[aria-label="Target trailing"]').exists()).toBe(false)
})

it('keeps reconciliation details out of the positions table', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{
    tsym: 'NIFTYCE', netqty: '75', netavgprc: '100', lp: '105',
    exch: 'NFO', prd: 'M', rpnl: '0'
  }]
  reconciliationRequired.value = {
    NIFTYCE: { status: 'RECONCILIATION_REQUIRED', message: 'opening fill unavailable' }
  }
  riskRules.value = {}

  const wrapper = mount(PositionsTableComponent, {
    props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value }
  })

  expect(wrapper.text()).not.toContain('RECONCILIATION_REQUIRED')
  expect(wrapper.text()).not.toContain('opening fill unavailable')
})

it('automatically expands confirmed lot-wise symbols and collapses them when lot-wise is off', async () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{
    tsym: 'NIFTYCE', netqty: '225', netavgprc: '100', lp: '105',
    exch: 'NFO', prd: 'M', rpnl: '0', ls: '75'
  }]
  flatTradeBook.value = [
    { tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'B', norenordno: '1', flid: '1', flqty: '75', flprc: '100', fltm: '2026-01-01 09:15:00' },
    { tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'B', norenordno: '2', flid: '2', flqty: '75', flprc: '102', fltm: '2026-01-01 09:16:00' },
    { tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'B', norenordno: '3', flid: '3', flqty: '75', flprc: '104', fltm: '2026-01-01 09:17:00' }
  ]
  riskRules.value = {}

  const wrapper = mount(PositionsTableComponent, {
    props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value }
  })
  expect(wrapper.text()).not.toContain('Lot 1')

  lotWiseSymbols.value.add('NIFTYCE')
  await nextTick()

  expect(wrapper.text()).toContain('Lot 1')
  expect(wrapper.text()).toContain('Lot 2')
  expect(wrapper.text()).toContain('Lot 3')
  expect(wrapper.findAll('.lot-position-row')).toHaveLength(3)

  lotWiseSymbols.value.delete('NIFTYCE')
  await nextTick()

  expect(wrapper.text()).not.toContain('Lot 1')
  expect(wrapper.findAll('.lot-position-row')).toHaveLength(0)
})

it('offers the stop-loss and target add buttons for a position without a synced mirror entry', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{
    tsym: 'NIFTYNEWCE', netqty: '75', netavgprc: '100', lp: '105',
    exch: 'NFO', prd: 'M', rpnl: '0'
  }]
  riskRules.value = {}

  const wrapper = mount(PositionsTableComponent, {
    props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value }
  })
  const addButtons = wrapper.findAll('tbody tr:first-child button').filter((button) => button.text() === '➕')

  expect(addButtons).toHaveLength(2)
  const cells = wrapper.get('tbody tr').findAll('td')
  expect(cells[5].text()).toBe('➕')
  expect(cells[7].text()).toBe('➕')
  expect(cells[0].findAll('button')).toHaveLength(0)
})

it('exits a chosen number of lots and keeps each lot\'s own stop-loss and target', async () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{
    tsym: 'NIFTYCE', netqty: '150', netavgprc: '100', lp: '105',
    exch: 'NFO', prd: 'M', rpnl: '0', ls: '75'
  }]
  riskRules.value = {}
  const lot = (suffix, overrides = {}) => ({
    lotId: `NIFTYCE:A1:${suffix}`, symbol: 'NIFTYCE', exchange: 'NFO', productType: 'M', side: 'long',
    quantity: 75, remainingQuantity: 75, entryAveragePrice: 100, status: 'OPEN',
    stopLoss: null, target: null, legacy: false, ...overrides
  })
  brokerLots.value = [lot('L1', { stopLoss: 90 }), lot('L2', { status: 'EXIT_PENDING' }), lot('L3', { target: 120 })]
  lotWiseSymbols.value.add('NIFTYCE')

  const wrapper = mount(PositionsTableComponent, {
    props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value }
  })
  const input = wrapper.find('input[title="Lots to exit"]')
  expect(input.attributes('max')).toBe('2')

  await input.setValue('1')
  await wrapper.find('button[title="Exit 1 lot(s)"]').trigger('click')
  expect(wrapper.emitted('exit-position')[0][1]).toBe(1)

  const lotRows = wrapper.findAll('.lot-position-row')
  expect(lotRows).toHaveLength(3)
  expect(lotRows[0].text()).toContain('90')
  expect(lotRows[0].text()).toContain('Set Target')
  expect(lotRows[1].text()).toContain('Exiting')
  expect(lotRows[2].text()).toContain('Set SL')
  brokerLots.value = []
})

it('keeps lot levels visible and independent from the symbol levels in lot-wise mode', async () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{
    tsym: 'NIFTYCE', netqty: '75', netavgprc: '100', lp: '105', exch: 'NFO', prd: 'M', rpnl: '0', ls: '75'
  }]
  riskRules.value = {}
  brokerLots.value = [{
    lotId: 'NIFTYCE:A1:L1', symbol: 'NIFTYCE', exchange: 'NFO', productType: 'M', side: 'long', quantity: 75,
    remainingQuantity: 75, entryAveragePrice: 100, status: 'OPEN', stopLoss: 90, target: 120, legacy: false
  }]
  lotWiseSymbols.value.add('NIFTYCE')
  const lotLevels = () => {
    const wrapper = mount(PositionsTableComponent, {
      props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value }
    })
    return wrapper.find('.lot-position-row').findAll('.overridden-level').map((node) => node.text())
  }

  stoplosses.value = {}
  expect(lotLevels()).toEqual([])
  stoplosses.value = { NIFTYCE: 95 }
  expect(lotLevels()).toEqual([])

  stoplosses.value = {}
  brokerLots.value = []
})

it('keeps symbol add controls available beside independently protected lots', async () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  flatTradePositionBook.value = [{ tsym: 'NIFTYCE', netqty: '75', lp: 100, exch: 'NFO', prd: 'M' }]
  stoplosses.value = {}
  lotWiseSymbols.value.add('NIFTYCE')
  brokerStops.value = [{
    symbol: 'NIFTYCE', lotId: 'L1', state: 'armed', trigger: 90, target: 120, step: 5, orderId: 'S1'
  }]
  const wrapper = mount(PositionsTableComponent, {
    props: { positions: flatTradePositionBook.value, selectedBroker: selectedBroker.value }
  })
  await wrapper.get('[aria-label="Set symbol stop-loss"]').trigger('click')
  await wrapper.get('[aria-label="Set symbol target"]').trigger('click')
  expect(wrapper.emitted('set-stoploss')[0]).toEqual([expect.objectContaining({ tsym: 'NIFTYCE' }), 'static'])
  expect(wrapper.emitted('set-target')[0]).toEqual([expect.objectContaining({ tsym: 'NIFTYCE' })])
})
