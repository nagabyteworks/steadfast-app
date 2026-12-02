import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { stopLossPrices, useStopLossOrder } from './useStopLossOrder'
import { syncLots, updateLotProtection } from '@/api/lots'
import { refreshBrokerLots } from './useLotPositions'
import { placeOrder } from './useOrderManagement'
import {
  selectedBroker, selectedCallStrike, selectedPutStrike, latestCallLTP, latestPutLTP,
  selectedExchange, selectedMasterSymbol, selectedProductType, selectedQuantity, stoplossValue, selectedOrderType
} from '@/stores/globalStore'

vi.mock('@/api/lots', () => ({ syncLots: vi.fn(), updateLotProtection: vi.fn() }))
vi.mock('./useLotPositions', () => ({ refreshBrokerLots: vi.fn() }))
vi.mock('./useRiskManagement', () => ({ syncRiskRules: vi.fn() }))
const profile = vi.hoisted(() => ({ managed: true }))
vi.mock('@/config/profile', () => ({ get usesServerManagedAccount() { return profile.managed } }))
vi.mock('./useOrderManagement', () => ({ placeOrder: vi.fn() }))
const lot = {
  lotId: 'L1', entryOrderId: 'E1', symbol: 'NIFTYCE', exchange: 'NFO',
  productType: 'M', side: 'long', remainingQuantity: 75
}
beforeEach(() => {
  profile.managed = true
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test' }
  selectedCallStrike.value = { tradingSymbol: 'NIFTYCE', securityId: '1' }
  selectedPutStrike.value = { tradingSymbol: 'NIFTYPE', securityId: '2' }
  latestCallLTP.value = 100
  latestPutLTP.value = 200
  selectedExchange.value = 'NFO'
  selectedMasterSymbol.value = 'NIFTY'
  selectedProductType.value = 'M'
  selectedQuantity.value = 75
  stoplossValue.value = 10
  selectedOrderType.value = 'LMT_LTP'
  vi.mocked(syncLots).mockResolvedValue({ lots: [lot] })
  vi.mocked(updateLotProtection).mockResolvedValue({ lot })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => { vi.restoreAllMocks(); vi.clearAllMocks() })

it('calculates opposite-side protection for long and short positions and rejects invalid inputs', () => {
  expect(stopLossPrices(301.10, 10, 'BUY')).toEqual({ triggerPrice: 291.10, limitPrice: 290.10 })
  expect(stopLossPrices(364.05, 10, 'SELL')).toEqual({ triggerPrice: 374.05, limitPrice: 375.05 })
  expect(() => stopLossPrices(NaN, 10, 'BUY')).toThrow('current option LTP')
  expect(() => stopLossPrices(10, 10, 'BUY')).toThrow('greater than zero')
})

it.each(['BUY', 'SELL'])('uses PUT LTP for %s and preserves edited prices without changing the entry order type', async side => {
  vi.mocked(syncLots).mockResolvedValue({ lots: [{ ...lot, symbol: 'NIFTYPE', side: side === 'BUY' ? 'long' : 'short' }] })
  const dialog = useStopLossOrder()
  await dialog.open(side, 'PUT')
  expect(dialog.triggerPrice.value).toBe(side === 'BUY' ? 190 : 210)
  dialog.triggerPrice.value = side === 'BUY' ? 185 : 215
  dialog.limitPrice.value = side === 'BUY' ? 184 : 216
  latestPutLTP.value = 250
  expect(dialog.triggerPrice.value).toBe(side === 'BUY' ? 185 : 215)
  expect(selectedOrderType.value).toBe('LMT_LTP')
  expect(await dialog.submit()).toBe(true)
  expect(updateLotProtection).toHaveBeenCalledWith('L1', { stopLoss: side === 'BUY' ? 185 : 215 })
})

it('requires explicit selection among matching groups and sends a single create/update request', async () => {
  vi.mocked(syncLots).mockResolvedValue({ lots: [lot, { ...lot, lotId: 'L2', entryOrderId: 'E2' }] })
  const dialog = useStopLossOrder()
  await dialog.open('BUY', 'CALL')
  expect(dialog.valid.value).toBe(false)
  dialog.groupId.value = 'E2'
  expect(await dialog.submit()).toBe(true)
  expect(updateLotProtection).toHaveBeenCalledTimes(1)
  expect(updateLotProtection).toHaveBeenCalledWith('L2', { stopLoss: 90 })
  expect(placeOrder).not.toHaveBeenCalled()
})

it('submits a legacy protective SELL stop with the editable price snapshot', async () => {
  profile.managed = false
  vi.mocked(placeOrder).mockResolvedValue(true)
  const dialog = useStopLossOrder()
  await dialog.open('BUY', 'CALL')
  dialog.triggerPrice.value = 88
  dialog.limitPrice.value = 87.5
  expect(await dialog.submit()).toBe(true)
  expect(placeOrder).toHaveBeenCalledWith('SELL', 'CALL', { triggerPrice: 88, limitPrice: 87.5 })
  expect(syncLots).not.toHaveBeenCalled()
})

it('blocks invalid limit relationships, stale context and unmatched quantity', async () => {
  const dialog = useStopLossOrder()
  await dialog.open('BUY', 'CALL')
  dialog.limitPrice.value = 91
  expect(await dialog.submit()).toBe(false)
  dialog.limitPrice.value = 89
  selectedQuantity.value = 150
  expect(await dialog.submit()).toBe(false)
  await dialog.open('BUY', 'CALL')
  expect(dialog.error.value).toMatch(/No verified open group/)
  expect(updateLotProtection).not.toHaveBeenCalled()
})

it('prevents duplicate clicks and keeps rejection/uncertainty visible', async () => {
  let reject = (cause: Error): void => { throw cause }
  vi.mocked(updateLotProtection).mockImplementation(() => new Promise((_, fail) => { reject = fail }))
  const dialog = useStopLossOrder()
  await dialog.open('BUY', 'CALL')
  const first = dialog.submit()
  expect(await dialog.submit()).toBe(false)
  reject(new Error('Network unavailable'))
  expect(await first).toBe(false)
  expect(updateLotProtection).toHaveBeenCalledTimes(1)
  expect(refreshBrokerLots).not.toHaveBeenCalled()
})
