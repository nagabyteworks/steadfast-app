import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import axios from 'axios'
import { cancelOrder, closeAllPositions, closePositionLots, closeSelectedPositions, placeOrder, placeOrderForPosition, prepareOrderPayload, submitStopLossOrder } from './useOrderManagement'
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

it.each(['Flattrade', 'Shoonya'])('encodes editable SL-LMT prices for %s without applying LTP repricing', brokerName => {
  selectedBroker.value = { brokerName, clientId: 'test-user' }
  selectedOrderType.value = 'LMT_LTP'
  const strike = { tradingSymbol: 'NIFTYCE' }
  expect(prepareOrderPayload('SELL', 'CALL', strike, 'NFO', { triggerPrice: 90, limitPrice: 89 }))
    .toMatchObject({ trantype: 'S', prctyp: 'SL-LMT', prc: '89.00', trgprc: '90.00' })
  expect(prepareOrderPayload('BUY', 'PUT', strike, 'NFO', { triggerPrice: 110, limitPrice: 111 }))
    .toMatchObject({ trantype: 'B', prctyp: 'SL-LMT', prc: '111.00', trgprc: '110.00' })
  expect(prepareOrderPayload('BUY', 'PUT', strike, 'NFO', { triggerPrice: 110, limitPrice: 109 }))
    .toMatchObject({ trantype: 'B', prctyp: 'SL-LMT', prc: '109.00', trgprc: '110.00' })
  expect(() => prepareOrderPayload('BUY', 'PUT', strike, 'NFO', { triggerPrice: 110, limitPrice: 108 }))
    .toThrow('Invalid stop-loss')
  expect(() => prepareOrderPayload('SELL', 'CALL', strike, 'NFO', { triggerPrice: 90, limitPrice: 91 }))
    .toThrow('Invalid stop-loss')
})

it('submits a snapshot stop for the position product and editable lots, independent of the main selection', async () => {
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Ok', norenordno: 'stop-1' } })
  const accepted = await submitStopLossOrder({
    strike: { tradingSymbol: 'SENSEXCE' }, optionType: 'CALL', transactionType: 'SELL',
    exchange: 'BFO', product: 'I', quantity: 60, lotSize: 20, triggerPrice: 333.5, limitPrice: 332.5
  })
  expect(accepted).toBe(true)
  const [url, body, config] = post.mock.calls[0]
  expect(url).toMatch(/\/placeOrder$/)
  if (typeof body !== 'string') throw new Error('Expected a form-encoded stop order')
  const payload = new URLSearchParams(body)
  expect(Object.fromEntries(payload)).toMatchObject({
    tsym: 'SENSEXCE', qty: '60', exch: 'BFO', prd: 'I', trantype: 'S',
    prctyp: 'SL-LMT', prc: '332.50', trgprc: '333.50', lotSize: '20'
  })
  expect(config?.headers).not.toHaveProperty('X-Steadfast-Target-Trail')
})

it('does not retry a stop with a missing acknowledgement and surfaces broker rejections', async () => {
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Ok' } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const details = { strike: { tradingSymbol: 'NIFTYCE' }, optionType: 'CALL', transactionType: 'SELL',
    exchange: 'NFO', product: 'M', quantity: 75, triggerPrice: 90, limitPrice: 89 }
  expect(await submitStopLossOrder(details)).toBe(false)
  expect(toastMessage.value).toContain('uncertain')
  expect(post).toHaveBeenCalledTimes(1)
  post.mockResolvedValue({ data: { stat: 'Ok', norenordno: {} } })
  expect(await submitStopLossOrder(details)).toBe(false)
  expect(toastMessage.value).toContain('uncertain')
  post.mockResolvedValue({ data: { stat: 'Not_Ok', emsg: 'Order rejected' } })
  expect(await submitStopLossOrder(details)).toBe(false)
  expect(toastMessage.value).toBe('Broker rejected the stop order: Order rejected')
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

it('closes Flattrade positions with a fresh marketable limit order', async () => {
  flatTradePositionBook.value = [{ tsym: 'NIFTYCE', netqty: '75', prd: 'M', ls: '75' }]
  positionLTPs.value = { NIFTYCE: '50' }
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Ok', norenordno: '1' } })

  await placeOrderForPosition('S', 'CALL', flatTradePositionBook.value[0])

  expect(post.mock.calls[0][1]).toContain('prctyp=LMT')
  expect(post.mock.calls[0][1]).toContain('prc=49.00')
  expect(post.mock.calls[0][0]).toMatch(/\/exitOrder$/)
  expect(post.mock.calls[0][2]?.headers).not.toHaveProperty('X-Steadfast-Target-Trail')
})

it.each(['selected', 'close-all', 'count', 'unprotected'])('submits a fresh %s exit without cancelling or modifying pending stops', async action => {
  const position = { tsym: 'NIFTYCE', netqty: '150', prd: 'M', exch: 'NFO', ls: '75' }
  flatTradePositionBook.value = [position]
  positionLTPs.value = { NIFTYCE: 110 }
  selectedFlattradePositionsSet.value = new Set([position.tsym])
  if (action === 'selected') lotWiseSymbols.value.add(position.tsym)
  else if (action !== 'unprotected') {
    brokerStops.value = [{ symbol: position.tsym, lotId: null, orderId: '23', state: 'armed', trigger: 90, target: 120, step: 5 }]
  }
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Ok', norenordno: 'exit-1' } })
  if (action === 'selected') await closeSelectedPositions()
  else if (action === 'close-all') await closeAllPositions()
  else if (action === 'count') await closePositionLots(position, 2)
  else await closePositionLots(position)
  const exits = post.mock.calls.filter(([url]) => url.endsWith('/exitOrder'))
  expect(exits).toHaveLength(1)
  const payload = exits[0][1]
  if (typeof payload !== 'string') throw new Error('Expected a form-encoded exit order')
  expect(new URLSearchParams(payload).get('qty')).toBe('150')
  expect(new URLSearchParams(payload).get('prctyp')).toBe('LMT')
  expect(new URLSearchParams(payload).get('trantype')).toBe('S')
  expect(post.mock.calls.some(([url]) => /\/(lots\/exit|cancelOrder)$/.test(url))).toBe(false)
  expect(post.mock.calls.some(([url]) => url.endsWith('/placeOrder'))).toBe(false)
})

it('blocks duplicate position-exit clicks while a submission is in flight and surfaces uncertainty', async () => {
  const position = { tsym: 'NIFTYCE', netqty: '75', prd: 'M', exch: 'NFO', ls: '75' }
  positionLTPs.value = { NIFTYCE: 100 }
  let reject = (cause: Error): void => { throw cause }
  const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise((_, fail) => { reject = fail }))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  const first = closePositionLots(position)
  expect(await closePositionLots(position)).toBe(false)
  reject(new Error('Network Error'))
  expect(await first).toBe(false)
  expect(post).toHaveBeenCalledTimes(1)
  expect(toastMessage.value).toMatch(/uncertain.*before retrying/)
})

it('exits one contract lot rather than an entire multi-lot group', async () => {
  const position = { tsym: 'NIFTYCE', netqty: '225', prd: 'M', exch: 'NFO', ls: '75' }
  flatTradePositionBook.value = [position]
  positionLTPs.value = { NIFTYCE: 100 }
  brokerLots.value = [
    { lotId: 'L1', entryOrderId: 'E1', symbol: 'NIFTYCE', side: 'long', quantity: 75, remainingQuantity: 75 },
    { lotId: 'L2', entryOrderId: 'E1', symbol: 'NIFTYCE', side: 'long', quantity: 75, remainingQuantity: 75 },
    { lotId: 'L3', entryOrderId: 'E2', symbol: 'NIFTYCE', side: 'long', quantity: 75, remainingQuantity: 75 }
  ]
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Ok', norenordno: 'exit-1' } })
  expect(await closePositionLots(position, 1)).toBe(true)
  expect(post.mock.calls[0][1]).toContain('qty=75')
})

it('treats a trigger-pending stop cancellation rejection as a failure even with HTTP 200', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Not_Ok' } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'log').mockImplementation(() => {})

  await expect(cancelOrder({ norenordno: 'test-order', status: 'TRIGGER_PENDING' })).rejects.toThrow(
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
