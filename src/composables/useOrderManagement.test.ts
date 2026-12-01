import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import axios from 'axios'
import { cancelOrder, closeAllPositions, closePositionLots, closeSelectedPositions, placeOrder, placeOrderForPosition, prepareOrderPayload } from './useOrderManagement'
import {
  selectedBroker, selectedMasterSymbol, selectedExchange, flatTradePositionBook, toastMessage,
  selectedProductType, selectedOrderType, selectedQuantity, selectedCallStrike, lotsPerSymbol,
  latestCallLTP, latestPutLTP, positionLTPs, riskSyncAvailable, selectedFlattradePositionsSet
} from '@/stores/globalStore'
import { lotWiseSymbols, brokerStops } from '@/stores/brokerProtection'
import { brokerLots } from './useLotPositions'

beforeEach(() => {
  vi.spyOn(axios, 'get').mockResolvedValue({ data: { orderBook: [], tradeBook: [] } })
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  selectedMasterSymbol.value = 'NIFTY'
  selectedExchange.value = 'NFO'
  selectedCallStrike.value = { tradingSymbol: 'NIFTYCE', securityId: '123', lotSize: 75 }
  selectedOrderType.value = 'MKT'
  selectedProductType.value = 'M'
  lotsPerSymbol.value = { NIFTY: 1 }
  latestCallLTP.value = '100'
  brokerStops.value = []
  brokerLots.value = []
  lotWiseSymbols.value.clear()
  riskSyncAvailable.value = true
})
afterEach(() => vi.restoreAllMocks())

it('preserves buy/sell and intraday/margin when using encoded modal values', () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  selectedOrderType.value = 'MKT'
  selectedQuantity.value = 50
  latestCallLTP.value = '100'
  const strike = { tradingSymbol: 'NIFTYCE' }

  selectedProductType.value = 'I'
  expect(prepareOrderPayload('B', 'CALL', strike, 'NFO')).toMatchObject({
    trantype: 'B', prd: 'I'
  })

  selectedProductType.value = 'M'
  expect(prepareOrderPayload('S', 'CALL', strike, 'NFO')).toMatchObject({
    trantype: 'S', prd: 'M'
  })
})

it('sends Flattrade market orders as marketable limit orders because the API rejects MKT', () => {
  selectedOrderType.value = 'MKT'
  latestCallLTP.value = '100'
  const strike = { tradingSymbol: 'NIFTYCE' }
  expect(prepareOrderPayload('B', 'CALL', strike, 'NFO')).toMatchObject({ prctyp: 'LMT', prc: '102.00' })
  expect(prepareOrderPayload('S', 'CALL', strike, 'NFO')).toMatchObject({ prctyp: 'LMT', prc: '98.00' })
  latestCallLTP.value = 'N/A'
  expect(() => prepareOrderPayload('B', 'CALL', strike, 'NFO')).toThrow('price is unavailable')
})

it('uses the selected option price for limit-at-LTP and rejects unavailable prices', () => {
  selectedOrderType.value = 'LMT_LTP'
  latestCallLTP.value = '123.45'
  latestPutLTP.value = '87.65'
  const strike = { tradingSymbol: 'NIFTYCE' }
  expect(prepareOrderPayload('BUY', 'CALL', strike, 'NFO').prc).toBe('123.45')
  expect(prepareOrderPayload('BUY', 'PUT', strike, 'NFO').prc).toBe('87.65')
  latestCallLTP.value = 'N/A'
  expect(() => prepareOrderPayload('BUY', 'CALL', strike, 'NFO')).toThrow('Current option price is unavailable')
})

it('does not report positions closed when the managed exit gate rejects the request', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  selectedMasterSymbol.value = 'NIFTY'
  selectedExchange.value = 'NFO'
  flatTradePositionBook.value = [{ tsym: 'NIFTYCE', netqty: '75', prd: 'M' }]
  flatTradePositionBook.value[0].ls = 75
  positionLTPs.value = { NIFTYCE: '50' }
  vi.spyOn(axios, 'post').mockRejectedValue({ response: { data: { message: 'Trading is disabled' } } })
  vi.spyOn(console, 'error').mockImplementation(() => {})

  await closeAllPositions()

  expect(toastMessage.value).toBe('Trading is disabled')
})

it('closes Flattrade positions with a marketable limit order', async () => {
  flatTradePositionBook.value = [{ tsym: 'NIFTYCE', netqty: '75', prd: 'M', ls: '75' }]
  positionLTPs.value = { NIFTYCE: '50' }
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Ok', norenordno: '1' } })

  await placeOrderForPosition('S', 'CALL', flatTradePositionBook.value[0])

  expect(post.mock.calls[0][1]).toContain('prctyp=LMT')
  expect(post.mock.calls[0][1]).toContain('prc=49.00')
  expect(post.mock.calls[0][2]?.headers).not.toHaveProperty('X-Steadfast-Target-Trail')
})

it.each(['selected', 'close-all', 'count', 'unprotected'])('routes %s through managed exit even without a loaded lot ledger', async action => {
  const position = { tsym: 'NIFTYCE', netqty: '150', prd: 'M', exch: 'NFO', ls: '75' }
  flatTradePositionBook.value = [position]
  positionLTPs.value = { NIFTYCE: 110 }
  selectedFlattradePositionsSet.value = new Set([position.tsym])
  if (action === 'selected') lotWiseSymbols.value.add(position.tsym)
  else if (action !== 'unprotected') {
    brokerStops.value = [{ symbol: position.tsym, lotId: null, orderId: '23', state: 'armed', trigger: 90, target: 120, step: 5 }]
  }
  const post = vi.spyOn(axios, 'post').mockImplementation(async url => {
    if (url.endsWith('/lots/exit')) return { data: { requested: 2, submitted: 1 } }
    if (url.endsWith('/lots/sync')) return { data: { lots: [] } }
    throw new Error(`Unexpected POST ${url}`)
  })
  if (action === 'selected') await closeSelectedPositions()
  else if (action === 'close-all') await closeAllPositions()
  else if (action === 'count') await closePositionLots(position, 2)
  else await closePositionLots(position)
  expect(post.mock.calls.filter(([url]) => url.endsWith('/lots/exit'))).toEqual([[expect.stringMatching(/\/lots\/exit$/),
    { symbol: position.tsym, exchange: 'NFO', productType: 'M', ltp: 110, ...(action === 'count' ? { lots: 2 } : { all: true }) }]])
  expect(post.mock.calls.some(([url]) => url.endsWith('/placeOrder'))).toBe(false)
  expect(toastMessage.value).toMatch(/1 of 2.*before retrying/)
  expect(selectedFlattradePositionsSet.value.has(position.tsym)).toBe(true)
})

it('treats a broker cancellation rejection as a failure even with HTTP 200', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Not_Ok' } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})

  await expect(cancelOrder({ norenordno: 'test-order', status: 'OPEN' })).rejects.toThrow(
    'Broker did not acknowledge the cancellation'
  )
  expect(toastMessage.value).toBe('Failed to cancel order')
})

it('shows the full rejection from the API and does not retry', async () => {
  const post = vi.spyOn(axios, 'post').mockRejectedValue({
    response: { data: { message: 'Flattrade rejected the order: insufficient funds' } }
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})

  await placeOrder('BUY', 'CALL')

  expect(post).toHaveBeenCalledTimes(1)
  expect(toastMessage.value).toBe('Flattrade rejected the order: insufficient funds')
})

it('reports broker rejections returned with HTTP 200', async () => {
  vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Not_Ok', emsg: 'Market is closed' } })
  vi.spyOn(console, 'error').mockImplementation(() => {})

  await placeOrder('BUY', 'CALL')

  expect(toastMessage.value).toBe('Broker rejected the order: Market is closed')
})

it('warns that a network failure leaves the order status uncertain', async () => {
  const post = vi.spyOn(axios, 'post').mockRejectedValue(new Error('Network Error'))
  vi.spyOn(console, 'error').mockImplementation(() => {})

  await placeOrder('BUY', 'CALL')

  expect(post).toHaveBeenCalledTimes(1)
  expect(toastMessage.value).toMatch(/uncertain.*do not retry yet/i)
})
