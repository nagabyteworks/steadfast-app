import { afterEach, expect, it, vi } from 'vitest'
import axios from 'axios'
import { fetchFlattradeOrdersTradesBook, fetchFlattradePositions } from './usePositionManagement'
import {
  selectedBroker,
  flatTradePositionBook,
  flattradePositionsStale,
  flattradePositionsLastUpdatedAt,
  positionSecurityIds, flatOrderBook, flatTradeBook, showToast, toastMessage
} from '@/stores/globalStore'

vi.mock('@/config/profile', () => ({ usesServerManagedAccount: false, isProductionProfile: false }))

afterEach(() => vi.restoreAllMocks())

it('marks positions stale instead of clearing them on a failed refresh', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  localStorage.setItem('FLATTRADE_API_TOKEN', 'test-token')
  flatTradePositionBook.value = [{ tsym: 'NIFTYCE', netqty: '75' }]
  flattradePositionsStale.value = false
  flattradePositionsLastUpdatedAt.value = 123
  vi.spyOn(axios, 'post').mockRejectedValue(new Error('unavailable'))
  vi.spyOn(console, 'error').mockImplementation(() => {})

  await fetchFlattradePositions()

  expect(flatTradePositionBook.value).toEqual([{ tsym: 'NIFTYCE', netqty: '75' }])
  expect(flattradePositionsStale.value).toBe(true)
  expect(flattradePositionsLastUpdatedAt.value).toBe(123)
})

it('clears stale positions only when the broker explicitly reports no data', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  localStorage.setItem('FLATTRADE_API_TOKEN', 'test-token')
  flatTradePositionBook.value = [{ tsym: 'NIFTYCE', netqty: '75' }]
  flattradePositionsStale.value = true
  positionSecurityIds.value = { NIFTYCE: 'old-token' }
  vi.spyOn(axios, 'post').mockResolvedValue({ data: { stat: 'Not_Ok', emsg: 'No Data' } })

  await fetchFlattradePositions()

  expect(flatTradePositionBook.value).toEqual([])
  expect(flattradePositionsStale.value).toBe(false)
  expect(flattradePositionsLastUpdatedAt.value).toEqual(expect.any(Number))
  expect(positionSecurityIds.value).toEqual({})
})

it('recognizes the Flattrade empty position book response', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  localStorage.setItem('FLATTRADE_API_TOKEN', 'test-token')
  flatTradePositionBook.value = [{ tsym: 'OLD', token: 'old-token' }]
  flattradePositionsStale.value = true
  vi.spyOn(axios, 'post').mockResolvedValue({
    data: { stat: 'Not_Ok', emsg: 'Error Occurred : 5 "no data"' }
  })

  await fetchFlattradePositions()

  expect(flatTradePositionBook.value).toEqual([])
  expect(flattradePositionsStale.value).toBe(false)
})

it('does not treat other broker errors mentioning no data as an empty book', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  localStorage.setItem('FLATTRADE_API_TOKEN', 'test-token')
  flatTradePositionBook.value = [{ tsym: 'OLD', token: 'old-token' }]
  vi.spyOn(axios, 'post').mockResolvedValue({
    data: { stat: 'Not_Ok', emsg: 'Session expired: no data available' }
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})

  await fetchFlattradePositions()

  expect(flatTradePositionBook.value).toHaveLength(1)
  expect(flattradePositionsStale.value).toBe(true)
})

it('records successful position refreshes and replaces stale security IDs', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  localStorage.setItem('FLATTRADE_API_TOKEN', 'test-token')
  flatTradePositionBook.value = [{ tsym: 'OLD', token: 'old-token' }]
  positionSecurityIds.value = { OLD: 'old-token' }
  vi.spyOn(Date, 'now').mockReturnValue(456)
  vi.spyOn(axios, 'post').mockResolvedValue({
    data: [{ stat: 'Ok', tsym: 'NIFTYCE', token: 'new-token' }]
  })

  await fetchFlattradePositions()

  expect(flattradePositionsLastUpdatedAt.value).toBe(456)
  expect(flattradePositionsStale.value).toBe(false)
  expect(positionSecurityIds.value).toEqual({ NIFTYCE: 'new-token' })
})

it('reports broker book errors rather than replacing trades with an empty table', async () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  localStorage.setItem('FLATTRADE_API_TOKEN', 'test-token')
  flatOrderBook.value = []
  flatTradeBook.value = [{
    norenordno: '1', trantype: 'B', tsym: 'NIFTYCE', exch: 'NFO', prd: 'M',
    flid: 'F1', flqty: '75', flprc: '100', fltm: '01-12-2026 09:20:00'
  }]
  showToast.value = false
  vi.spyOn(axios, 'get').mockResolvedValue({ data: {
    orderBook: [], tradeBook: { stat: 'Not_Ok', emsg: 'Session expired' }
  } })
  vi.spyOn(console, 'error').mockImplementation(() => {})
  await fetchFlattradeOrdersTradesBook()
  expect(flatTradeBook.value).toHaveLength(1)
  expect(showToast.value).toBe(true)
  expect(toastMessage.value).toContain('Trade book is unavailable')
})
