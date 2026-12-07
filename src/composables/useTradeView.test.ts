import { expect, it } from 'vitest'
import { combinedOrdersAndTrades } from './useTradeView'
import { flatOrderBook, flatTradeBook, selectedBroker } from '@/stores/globalStore'

it('retains every execution when one order has multiple fills', () => {
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test-user' }
  flatOrderBook.value = [{ norenordno: '1', status: 'COMPLETE' }]
  const fill = {
    norenordno: '1', trantype: 'B' as const, tsym: 'NIFTYCE', exch: 'NFO', prd: 'M',
    flqty: '25', flprc: '100', fltm: '01-12-2026 09:20:00'
  }
  flatTradeBook.value = [{ ...fill, flid: 'F1' }, { ...fill, flid: 'F2' }]
  expect(combinedOrdersAndTrades.value.map(item => item.trade?.flid)).toEqual(['F1', 'F2'])
})
