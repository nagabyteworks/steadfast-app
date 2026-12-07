import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { stopLossPrices, useStopLossOrder } from './useStopLossOrder'
import { submitStopLossOrder } from './useOrderManagement'
import {
  selectedBroker, selectedCallStrike, selectedPutStrike, latestCallLTP, latestPutLTP,
  selectedExchange, selectedMasterSymbol, selectedProductType, stoplossValue,
  selectedOrderType, lotsPerSymbol, positionLTPs, positionLTPQuotes, defaultCallSecurityId, defaultPutSecurityId,
  optionLTPQuotes, wsConnectionState
} from '@/stores/globalStore'

vi.mock('./useOrderManagement', () => ({ submitStopLossOrder: vi.fn() }))
beforeEach(() => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test' }
  selectedCallStrike.value = { tradingSymbol: 'NIFTYCE', securityId: '1', lotSize: 75 }
  selectedPutStrike.value = { tradingSymbol: 'NIFTYPE', securityId: '2', lotSize: 75 }
  latestCallLTP.value = 100
  latestPutLTP.value = 200
  defaultCallSecurityId.value = '1'
  defaultPutSecurityId.value = '2'
  optionLTPQuotes.value = {
    CALL: { symbol: 'NIFTYCE', securityId: '1', exchange: 'NFO', price: 100, broker: 'Flattrade', account: 'test' },
    PUT: { symbol: 'NIFTYPE', securityId: '2', exchange: 'NFO', price: 200, broker: 'Flattrade', account: 'test' }
  }
  wsConnectionState.value = 'connected'
  positionLTPs.value = {}
  positionLTPQuotes.value = {}
  selectedExchange.value = 'NFO'
  selectedMasterSymbol.value = 'NIFTY'
  selectedProductType.value = 'M'
  stoplossValue.value = 10
  selectedOrderType.value = 'LMT_LTP'
  lotsPerSymbol.value = { NIFTY: 2 }
  vi.mocked(submitStopLossOrder).mockResolvedValue(true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks() })

it('calculates opposite-side protection for long and short positions and rejects invalid inputs', () => {
  expect(stopLossPrices(301.10, 10, 'BUY')).toEqual({ triggerPrice: 291.10, limitPrice: 290.10 })
  expect(stopLossPrices(10, 10, 'BUY')).toEqual({ triggerPrice: 1, limitPrice: 0.05 })
  expect(stopLossPrices(5, 10, 'BUY')).toEqual({ triggerPrice: 1, limitPrice: 0.05 })
  expect(stopLossPrices(364.05, 10, 'SELL')).toEqual({ triggerPrice: 374.05, limitPrice: 373.05 })
  expect(() => stopLossPrices(NaN, 10, 'BUY')).toThrow('current option LTP')
})

it.each(['BUY', 'SELL'])('fills PUT prices and main lots for %s without requiring a ledger group', async side => {
  const dialog = useStopLossOrder()
  dialog.open(side, 'PUT')
  expect(dialog.triggerPrice.value).toBe(side === 'BUY' ? 190 : 210)
  expect(dialog.limitPrice.value).toBe(side === 'BUY' ? 189 : 209)
  expect(dialog.lots.value).toBe(2)
  dialog.lots.value = 3
  dialog.triggerPrice.value = side === 'BUY' ? 185 : 215
  dialog.limitPrice.value = side === 'BUY' ? 184 : 214
  latestPutLTP.value = 250
  expect(dialog.triggerPrice.value).toBe(side === 'BUY' ? 185 : 215)
  expect(selectedOrderType.value).toBe('LMT_LTP')
  expect(await dialog.submit()).toBe(true)
  expect(submitStopLossOrder).toHaveBeenCalledWith(expect.objectContaining({
    quantity: 225, lotSize: 75, triggerPrice: side === 'BUY' ? 185 : 215,
    transactionType: side === 'BUY' ? 'SELL' : 'BUY', exchange: 'NFO', product: 'M'
  }))
})

it('opens a position stop for its actual symbol, product, lot size and remaining quantity', async () => {
  const dialog = useStopLossOrder()
  positionLTPs.value = { SENSEX26D0383500CE: 343.5 }
  positionLTPQuotes.value = { SENSEX26D0383500CE: { exchange: 'BFO', price: 343.5, broker: 'Flattrade', account: 'test' } }
  dialog.openPosition({ tsym: 'SENSEX26D0383500CE', exch: 'BFO', prd: 'I', netqty: '60', ls: '20' })
  expect(dialog.lots.value).toBe(3)
  expect(dialog.quantity.value).toBe(60)
  expect(dialog.triggerPrice.value).toBe(333.5)
  expect(await dialog.submit()).toBe(true)
  expect(submitStopLossOrder).toHaveBeenCalledWith(expect.objectContaining({
    exchange: 'BFO', product: 'I', quantity: 60, lotSize: 20, transactionType: 'SELL',
    strike: expect.objectContaining({ tradingSymbol: 'SENSEX26D0383500CE' })
  }))
})

it('prefills a sell stop when LTP is below the configured SL points', () => {
  const dialog = useStopLossOrder()
  positionLTPs.value = { NIFTYCE: 5 }
  positionLTPQuotes.value = { NIFTYCE: { exchange: 'NFO', price: 5, broker: 'Flattrade', account: 'test' } }
  dialog.openPosition({ tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', netqty: '75', ls: '75' })
  expect(dialog.triggerPrice.value).toBe(1)
  expect(dialog.limitPrice.value).toBe(0.05)
  expect(dialog.valid.value).toBe(true)
})

it('allows manual prices without LTP, rejects invalid lots/prices and changed contract context', async () => {
  const dialog = useStopLossOrder()
  latestCallLTP.value = 'N/A'
  optionLTPQuotes.value = {}
  dialog.open('BUY', 'CALL')
  dialog.triggerPrice.value = 90
  dialog.limitPrice.value = 89
  expect(dialog.valid.value).toBe(true)
  dialog.lots.value = 0
  expect(await dialog.submit()).toBe(false)
  dialog.lots.value = 1
  dialog.limitPrice.value = 91
  expect(await dialog.submit()).toBe(false)
  dialog.limitPrice.value = 89
  selectedCallStrike.value = { tradingSymbol: 'OTHERCE', lotSize: 75 }
  expect(await dialog.submit()).toBe(false)
  expect(submitStopLossOrder).not.toHaveBeenCalled()
})

it('prevents duplicate clicks and preserves a failed submission result', async () => {
  let finish = (value: boolean): void => { expect(value).toBe(false) }
  vi.mocked(submitStopLossOrder).mockImplementation(() => new Promise(resolve => { finish = resolve }))
  const dialog = useStopLossOrder()
  dialog.open('BUY', 'CALL')
  const first = dialog.submit()
  expect(await dialog.submit()).toBe(false)
  finish(false)
  expect(await first).toBe(false)
  expect(submitStopLossOrder).toHaveBeenCalledTimes(1)
})

it('updates live LTP without overwriting prices and recalculates the limit immediately', () => {
  const dialog = useStopLossOrder()
  dialog.open('BUY', 'CALL')
  expect([dialog.ltp.value, dialog.triggerPrice.value, dialog.limitPrice.value]).toEqual([100, 90, 89])
  optionLTPQuotes.value = { ...optionLTPQuotes.value, CALL: {
    symbol: 'NIFTYCE', securityId: '1', exchange: 'NFO', price: 105, broker: 'Flattrade', account: 'test'
  } }
  expect(dialog.ltp.value).toBe(105)
  expect(dialog.triggerPrice.value).toBe(90)
  dialog.triggerPrice.value = 78
  expect(dialog.limitPrice.value).toBe(77)
  expect(dialog.priceError.value).toBe('')
  dialog.limitEditing.value = true
  dialog.limitPrice.value = 75
  dialog.triggerPrice.value = 80
  expect(dialog.limitPrice.value).toBe(75)
  dialog.limitEditing.value = false
  expect(dialog.limitPrice.value).toBe(79)
})

it('initializes on the first matching live quote but never overwrites a manually entered trigger', () => {
  latestCallLTP.value = 'N/A'
  optionLTPQuotes.value = {}
  const dialog = useStopLossOrder()
  dialog.open('BUY', 'CALL')
  expect(dialog.ltp.value).toBeNull()
  expect(dialog.triggerPrice.value).toBe('')
  optionLTPQuotes.value = { CALL: { symbol: 'NIFTYCE', securityId: '1', exchange: 'NFO', price: 100, broker: 'Flattrade', account: 'test' } }
  expect([dialog.triggerPrice.value, dialog.limitPrice.value]).toEqual([90, 89])
  optionLTPQuotes.value = {}
  dialog.open('BUY', 'CALL')
  dialog.markTriggerEdited()
  dialog.triggerPrice.value = 78
  optionLTPQuotes.value = { CALL: { symbol: 'NIFTYCE', securityId: '1', exchange: 'NFO', price: 110, broker: 'Flattrade', account: 'test' } }
  expect([dialog.ltp.value, dialog.triggerPrice.value, dialog.limitPrice.value]).toEqual([110, 78, 77])
})

it('does not use a quote for a different strike and clears stale prices when reopened', () => {
  const dialog = useStopLossOrder()
  dialog.open('BUY', 'CALL')
  selectedCallStrike.value = { tradingSymbol: 'OTHERCE', securityId: '3', lotSize: 75 }
  dialog.open('BUY', 'CALL')
  expect(dialog.ltp.value).toBeNull()
  expect(dialog.triggerPrice.value).toBe('')
  defaultCallSecurityId.value = '3'
  expect(dialog.triggerPrice.value).toBe('')
  optionLTPQuotes.value = { CALL: { symbol: 'OTHERCE', securityId: '3', exchange: 'NFO', price: 140, broker: 'Flattrade', account: 'test' } }
  expect(dialog.triggerPrice.value).toBe(130)
})

it('uses a position snapshot for defaults but displays only live position quotes', () => {
  const dialog = useStopLossOrder()
  dialog.openPosition({ tsym: 'OTHERCE', exch: 'NFO', prd: 'M', netqty: '75', ls: '75', lp: '100' })
  expect([dialog.triggerPrice.value, dialog.ltp.value]).toEqual([90, null])
  positionLTPs.value = { OTHERCE: 110 }
  positionLTPQuotes.value = { OTHERCE: { exchange: 'NFO', price: 110, broker: 'Flattrade', account: 'test' } }
  expect([dialog.triggerPrice.value, dialog.ltp.value]).toEqual([90, 110])
  positionLTPs.value = {}
  positionLTPQuotes.value = {}
  dialog.openPosition({ tsym: 'OTHERCE', exch: 'NFO', prd: 'M', netqty: '75', ls: '75' })
  expect(dialog.ltp.value).toBeNull()
})

it('does not present a disconnected or other-account quote as live', () => {
  const dialog = useStopLossOrder()
  wsConnectionState.value = 'disconnected'
  dialog.open('BUY', 'CALL')
  expect(dialog.ltp.value).toBeNull()
  expect(dialog.triggerPrice.value).toBe('')
  wsConnectionState.value = 'connected'
  expect(dialog.triggerPrice.value).toBe(90)
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'other' }
  expect(dialog.ltp.value).toBeNull()
})

it('allows manual prices when default stop points or live quotes are unavailable', () => {
  const dialog = useStopLossOrder()
  stoplossValue.value = 0
  dialog.open('BUY', 'CALL')
  dialog.markTriggerEdited()
  dialog.triggerPrice.value = 78
  expect(dialog.limitPrice.value).toBe(77)
  expect(dialog.priceError.value).toBe('')
  expect(dialog.valid.value).toBe(true)
})
