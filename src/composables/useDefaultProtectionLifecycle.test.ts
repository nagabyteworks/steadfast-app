import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import axios from 'axios'

vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))
vi.mock('@/composables/usePositionManagement', () => ({
  updateOrdersAndPositions: vi.fn(async () => {}),
  updateFundLimits: vi.fn(async () => {}),
  findNewPosition: vi.fn(() => undefined),
  getSymbol: vi.fn((position) => position.tsym),
  fetchFlattradeOrdersTradesBook: vi.fn(),
  fetchShoonyaOrdersTradesBook: vi.fn()
}))

import { placeOrder } from './useOrderManagement'
import { flatTradePositionBook, latestCallLTP, latestPutLTP, lotsPerSymbol, positionLTPs, selectedBroker,
  selectedCallStrike, selectedPutStrike, selectedExchange, selectedMasterSymbol, selectedOrderType,
  selectedProductType, selectedQuantity, showToast, stoplossValue, targetTrailValue,
  targetValue, toastMessage } from '@/stores/globalStore'
import { updateOrdersAndPositions } from '@/composables/usePositionManagement'

const symbol = 'NIFTYCE'

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Ok', norenordno: 'entry-1' } })
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  selectedMasterSymbol.value = 'NIFTY'
  selectedExchange.value = 'NFO'
  selectedCallStrike.value = { tradingSymbol: symbol, securityId: '123', lotSize: 75 }
  selectedPutStrike.value = { tradingSymbol: 'NIFTYPE', securityId: '124', lotSize: 75 }
  selectedOrderType.value = 'MKT'
  selectedProductType.value = 'M'
  selectedQuantity.value = 75
  lotsPerSymbol.value = { NIFTY: 1 }
  stoplossValue.value = 10
  targetValue.value = 20
  targetTrailValue.value = 5
  latestCallLTP.value = '120'
  latestPutLTP.value = '120'
  flatTradePositionBook.value = []
  positionLTPs.value = {}
  showToast.value = false
  toastMessage.value = ''
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const submit = async (side = 'BUY', option = 'CALL') => {
  const pending = placeOrder(side, option)
  await vi.advanceTimersByTimeAsync(1000)
  await pending
}

it('always submits server-side SL-LMT and target trailing protection with editable point values', async () => {
  stoplossValue.value = 12
  targetValue.value = 24
  targetTrailValue.value = 6

  await submit()

  const header = vi.mocked(axios.post).mock.calls[0][2]?.headers?.['X-Steadfast-Target-Trail']
  expect(JSON.parse(header)).toEqual({
    stopPoints: 12,
    targetPoints: 24,
    targetTrailing: true,
    trailPoints: 6,
    monitor: 'server'
  })
  expect(updateOrdersAndPositions).toHaveBeenCalledOnce()
})

it.each([
  ['BUY', 'CALL'], ['SELL', 'CALL'], ['BUY', 'PUT'], ['SELL', 'PUT']
])('attaches default virtual protection to a new %s %s entry', async (side, option) => {
  await submit(side, option)
  const header = vi.mocked(axios.post).mock.calls[0][2]?.headers?.['X-Steadfast-Target-Trail']
  expect(JSON.parse(header)).toMatchObject({
    stopPoints: 10, targetPoints: 20, targetTrailing: true, trailPoints: 5
  })
})

it('does not attach entry protection to a reducing ticket', async () => {
  flatTradePositionBook.value = [{
    tsym: symbol, exch: 'NFO', prd: 'M', netqty: '-75', netavgprc: '120'
  }]

  await submit()

  expect(vi.mocked(axios.post).mock.calls[0][2]?.headers)
    .not.toHaveProperty('X-Steadfast-Target-Trail')
})

it('rejects invalid mandatory protection distances before sending an order', async () => {
  targetTrailValue.value = 0

  await submit()

  expect(axios.post).not.toHaveBeenCalled()
  expect(showToast.value).toBe(true)
  expect(toastMessage.value).toMatch(/target trailing step must be greater than zero/i)
})

it('rejects a target-trailing step smaller than one paise before submitting', async () => {
  targetTrailValue.value = 0.001
  await submit()
  expect(axios.post).not.toHaveBeenCalled()
  expect(toastMessage.value).toMatch(/specified in paise/i)
})
