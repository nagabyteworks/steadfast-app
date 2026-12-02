import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { fetchTradingData } from './useMarketData'
import { allSymbolsData, selectedBroker, selectedMasterSymbol, dataFetched } from '@/stores/globalStore'

beforeEach(() => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  selectedMasterSymbol.value = 'NIFTY'
  dataFetched.value = false
  for (const symbol of Object.keys(allSymbolsData)) delete allSymbolsData[symbol]
})
afterEach(() => { vi.restoreAllMocks() })
const catalog = { expiryDates: [], callStrikes: [], putStrikes: [] }

it('shares concurrent catalog requests instead of fetching each symbol twice', async () => {
  const fetch = vi.spyOn(window, 'fetch').mockImplementation(async () => new Response(JSON.stringify(catalog)))
  await Promise.all([fetchTradingData(), fetchTradingData()])
  expect(fetch).toHaveBeenCalledTimes(6)
  expect(Object.keys(allSymbolsData)).toHaveLength(6)
  expect(dataFetched.value).toBe(true)
})

it.each([false, true])('preserves existing contracts after an HTTP or invalid-shape failure (ok=%s)', async ok => {
  allSymbolsData.NIFTY = { ...catalog, callStrikes: [{ securityId: '1', tradingSymbol: 'NIFTYCE' }] }
  const previous = allSymbolsData.NIFTY
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(window, 'fetch').mockImplementation(async () => new Response(JSON.stringify({ message: 'Unavailable' }), {
    status: ok ? 200 : 503
  }))
  await fetchTradingData()
  expect(allSymbolsData.NIFTY).toBe(previous)
  expect(dataFetched.value).toBe(false)
  expect(console.error).toHaveBeenCalled()
})
