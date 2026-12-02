import { beforeEach, expect, it, vi } from 'vitest'
import { updateStrikesForExpiry } from './useTradeConfiguration'
import {
  allSymbolsData, selectedMasterSymbol, selectedCallStrike, selectedPutStrike,
  sensexPrice, callStrikeOffset, putStrikeOffset, synchronizeOnLoad
} from '@/stores/globalStore'

vi.mock('./useWebSocket', () => ({ subscribeToOptions: vi.fn() }))
const expiry = '03-DEC-2026'
const strikes = (side: string) => [83500, 83600, 83700].map(strikePrice => ({
  strikePrice, expiryDate: expiry, tradingSymbol: `SENSEX26D03${strikePrice}${side}`,
  securityId: `${side}${strikePrice}`, lotSize: 20
}))
beforeEach(() => {
  selectedMasterSymbol.value = 'SENSEX'
  allSymbolsData.SENSEX = { expiryDates: [expiry], callStrikes: strikes('CE'), putStrikes: strikes('PE') }
  selectedCallStrike.value = { tradingSymbol: 'NIFTYCE', securityId: 'old-call', expiryDate: expiry, strikePrice: 26000 }
  selectedPutStrike.value = { tradingSymbol: 'NIFTYPE', securityId: 'old-put', expiryDate: expiry, strikePrice: 26000 }
  callStrikeOffset.value = '0'
  putStrikeOffset.value = '0'
  synchronizeOnLoad.value = false
})

it('replaces stale symbol selections once the current spot becomes available', () => {
  sensexPrice.value = 'N/A'
  updateStrikesForExpiry(expiry, true)
  sensexPrice.value = '83630'
  updateStrikesForExpiry(expiry)
  expect(selectedCallStrike.value.securityId).toBe('CE83600')
  expect(selectedPutStrike.value.securityId).toBe('PE83600')
})

it('clamps offsets to real contracts and independently selects both option sides', () => {
  sensexPrice.value = '83630'
  callStrikeOffset.value = '100'
  putStrikeOffset.value = '100'
  updateStrikesForExpiry(expiry, true)
  expect(selectedCallStrike.value.securityId).toBe('CE83500')
  expect(selectedPutStrike.value.securityId).toBe('PE83700')
})

it('preserves manually selected contracts across ticks and refreshes their metadata', () => {
  sensexPrice.value = '83630'
  selectedCallStrike.value = { ...strikes('CE')[0], lotSize: 10 }
  selectedPutStrike.value = { ...strikes('PE')[2], lotSize: 10 }
  updateStrikesForExpiry(expiry)
  expect(selectedCallStrike.value.securityId).toBe('CE83500')
  expect(selectedPutStrike.value.securityId).toBe('PE83700')
  expect(selectedCallStrike.value.lotSize).toBe(20)
})
