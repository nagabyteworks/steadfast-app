import { afterEach, expect, it, vi } from 'vitest'

const mockStore = vi.hoisted(() => ({
  selectedBroker: { value: null },
  fundLimits: { value: {} },
  flatTradePositionBook: { value: [] },
  shoonyaPositionBook: { value: [] },
  positionLTPs: { value: {} },
  flatTradeBook: { value: [] },
  shoonyaTradeBook: { value: [] }
}))
vi.mock('@/stores/globalStore', () => mockStore)

const loadPnl = async () => {
  vi.resetModules()
  return import('./usePnlCalculations')
}

afterEach(() => {
  mockStore.selectedBroker.value = null
  mockStore.fundLimits.value = {}
  mockStore.flatTradePositionBook.value = []
  mockStore.shoonyaPositionBook.value = []
  mockStore.positionLTPs.value = {}
  mockStore.flatTradeBook.value = []
  mockStore.shoonyaTradeBook.value = []
})

it('splits Flattrade BSE options taxes and exchange charges from brokerage', async () => {
  const { estimateTradingCharges } = await loadPnl()
  const charges = estimateTradingCharges({
    brokerName: 'Flattrade',
    positions: [{ exch: 'BFO', daybuyamt: '100000', daysellamt: '120000' }]
  })

  expect(charges).toEqual({
    tax: 195.91,
    other: 72.82,
    brokerage: 0,
    total: 268.73
  })
})

it('counts Shoonya option brokerage once per order despite partial fills', async () => {
  const { estimateTradingCharges } = await loadPnl()
  const charges = estimateTradingCharges({
    brokerName: 'Shoonya',
    positions: [{ exch: 'BFO', daybuyamt: '100000', daysellamt: '120000' }],
    trades: [
      { exch: 'BFO', norenordno: 'buy-1', flqty: '50', flprc: '100' },
      { exch: 'BFO', norenordno: 'buy-1', flqty: '50', flprc: '100' },
      { exch: 'BFO', norenordno: 'sell-1', flqty: '100', flprc: '120' }
    ]
  })

  expect(charges).toEqual({
    tax: 197.71,
    other: 71.72,
    brokerage: 10,
    total: 279.43
  })
})

it('computes net P&L as gross P&L minus total estimated charges', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Flattrade' }
  mockStore.flatTradePositionBook.value = [{
    exch: 'BFO',
    tsym: 'SENSEX26NOV2683000CE',
    netqty: '0',
    netavgprc: '100',
    lp: '100',
    rpnl: '1050',
    daybuyamt: '100000',
    daysellamt: '120000'
  }]

  const { netPnl, totalProfit } = await loadPnl()
  expect(totalProfit.value).toBe(1050)
  expect(netPnl.value).toBe(781.27)
})

it('estimates equity intraday and delivery charges separately', async () => {
  const { estimateTradingCharges } = await loadPnl()
  const charges = estimateTradingCharges({
    brokerName: 'Flattrade',
    positions: [
      { exch: 'NSE', prd: 'I', daybuyamt: 10000, daysellamt: 20000 },
      { exch: 'BSE', prd: 'M', daybuyamt: 10000, daysellamt: 20000 }
    ]
  })

  expect(charges).toEqual({ tax: 37.18, other: 2.17, brokerage: 0, total: 39.35 })
})

it('aggregates Shoonya brokerage by order, applies the intraday cap, and ignores invalid orders', async () => {
  const { estimateTradingCharges } = await loadPnl()
  const charges = estimateTradingCharges({
    brokerName: 'Shoonya',
    trades: [
      { exch: 'NFO', norenordno: 'option', flqty: '100', flprc: '100' },
      { exch: 'NFO', norenordno: 'option', qty: '50', prc: '100' },
      { exch: 'BFO', norenordno: 'bfo', qty: '1', prc: '10' },
      { exch: 'NSE', prd: 'I', norenordno: 'large-intraday', qty: '1000', prc: '100' },
      { exch: 'BSE', prd: 'I', norenordno: 'small-intraday', qty: '100', prc: '10' },
      { exch: 'BSE', prd: 'M', norenordno: 'delivery', qty: '100', prc: '10' },
      { exch: 'NSE', prd: 'I', norenordno: 'invalid', qty: 'bad', prc: '10' },
      { exch: 'NFO', flqty: '1', flprc: '5' }
    ]
  })

  expect(charges.brokerage).toBe(15.3)
})

it('returns zero charges for unsupported brokers and normalizes invalid monetary values', async () => {
  const { estimateTradingCharges } = await loadPnl()
  expect(estimateTradingCharges({ brokerName: 'Unknown', positions: [{ exch: 'NFO' }] }))
    .toEqual({ tax: 0, other: 0, brokerage: 0, total: 0 })
  expect(estimateTradingCharges({
    brokerName: 'Flattrade',
    positions: [{ exch: 'NFO', daybuyamt: 'invalid', daysellamt: Infinity }]
  })).toEqual({ tax: 0, other: 0, brokerage: 0, total: 0 })
})

it('calculates unrealized P&L using broker-specific field fallbacks and rejects missing prices', async () => {
  mockStore.positionLTPs.value = { NIFTYCE: 110 }
  const { calculateUnrealizedProfit } = await loadPnl()

  expect(calculateUnrealizedProfit({
    tsym: 'NIFTYCE', netqty: '2', netavgprc: '100', prcftr: '2', lp: 105
  })).toBe(40)
  expect(calculateUnrealizedProfit({
    tradingSymbol: 'SENSEXPE', netQty: '-2', averagePrice: '100', lastPrice: 90, multiplier: '3'
  })).toBe(60)
  expect(calculateUnrealizedProfit({ tsym: 'MISSING', netqty: '2', netavgprc: '100', lp: 0 }))
    .toBe(0)
  expect(calculateUnrealizedProfit({
    tsym: 'INVALID', netqty: 'bad', netavgprc: '100', lp: 110
  })).toBe(0)
  expect(calculateUnrealizedProfit({
    tsym: 'NO-QUOTE', netqty: '2', netavgprc: '100', urmtom: '-35.50'
  })).toBe(-35.5)
})

it('derives Shoonya balances, position values, charges, and net P&L from its own books', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Shoonya' }
  mockStore.fundLimits.value = { cash: '100', payin: '20', marginused: '30' }
  mockStore.shoonyaPositionBook.value = [
    {
      tsym: 'NIFTYCE', exch: 'NFO', netqty: '2', netavgprc: '100', lp: '110', rpnl: '-3',
      daybuyamt: '200', daysellamt: '100'
    },
    {
      tsym: 'NSE', exch: 'NSE', prd: 'I', netqty: '-3', netavgprc: '20', lp: '18', rpnl: '1',
      daybuyamt: '60', daysellamt: '54'
    }
  ]
  mockStore.shoonyaTradeBook.value = [
    { exch: 'NFO', norenordno: 'option', qty: '2', prc: '100' },
    { exch: 'NSE', prd: 'I', norenordno: 'equity', qty: '3', prc: '20' }
  ]
  const {
    availableBalance, netPnl, otherTradingCharges, positionsWithCalculatedProfit,
    totalBrokerage, totalBuyValue, totalCapitalPercentage, totalDerivativeBuyValue,
    totalDerivativeSellValue, totalEquityBuyValue, totalEquitySellValue, totalNetQty,
    totalProfit, totalSellValue, totalTax, totalTradingCharges, usedAmount
  } = await loadPnl()

  expect(availableBalance.value).toBe(90)
  expect(usedAmount.value).toBe(30)
  expect(totalNetQty.value).toBe(5)
  expect(positionsWithCalculatedProfit.value.map(position => position.calculatedUrmtom))
    .toEqual([20, 6])
  expect(totalProfit.value).toBe(24)
  expect(totalBuyValue.value).toBe(260)
  expect(totalSellValue.value).toBe(154)
  expect(totalEquityBuyValue.value).toBe(60)
  expect(totalEquitySellValue.value).toBe(54)
  expect(totalDerivativeBuyValue.value).toBe(200)
  expect(totalDerivativeSellValue.value).toBe(100)
  expect(totalBrokerage.value).toBeGreaterThan(0)
  expect(totalTax.value + otherTradingCharges.value + totalBrokerage.value)
    .toBe(totalTradingCharges.value)
  expect(netPnl.value).toBe(totalProfit.value - totalTradingCharges.value)
  expect(totalCapitalPercentage.value).toBeCloseTo((netPnl.value / 120) * 100)
})

it('derives Flattrade equity and derivative totals from its own position book', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Flattrade' }
  mockStore.fundLimits.value = { cash: '500', payin: '50', marginused: '25' }
  mockStore.flatTradePositionBook.value = [
    {
      tsym: 'NIFTYCE', exch: 'NFO', netqty: '1', netavgprc: '100', lp: '110', rpnl: '5',
      daybuyamt: '100', daysellamt: '120'
    },
    {
      tsym: 'NSE', exch: 'NSE', prd: 'I', netqty: '-1', netavgprc: '20', lp: '18', rpnl: '-1',
      daybuyamt: '50', daysellamt: '60'
    }
  ]
  const {
    availableBalance, netPnl, totalBrokerage, totalBuyValue, totalCapitalPercentage,
    totalDerivativeBuyValue, totalDerivativeSellValue, totalEquityBuyValue,
    totalEquitySellValue, totalNetQty, totalProfit, totalSellValue, totalTradingCharges,
    usedAmount
  } = await loadPnl()

  expect(availableBalance.value).toBe(525)
  expect(usedAmount.value).toBe(25)
  expect(totalNetQty.value).toBe(2)
  expect(totalProfit.value).toBe(16)
  expect(totalBuyValue.value).toBe(150)
  expect(totalSellValue.value).toBe(180)
  expect(totalEquityBuyValue.value).toBe(50)
  expect(totalEquitySellValue.value).toBe(60)
  expect(totalDerivativeBuyValue.value).toBe(100)
  expect(totalDerivativeSellValue.value).toBe(120)
  expect(totalBrokerage.value).toBe(0)
  expect(netPnl.value).toBe(totalProfit.value - totalTradingCharges.value)
  expect(totalCapitalPercentage.value).toBeCloseTo((netPnl.value / 550) * 100)
})

it('returns neutral totals when no supported broker is selected', async () => {
  const {
    availableBalance, netPnl, otherTradingCharges, positionsWithCalculatedProfit,
    totalBrokerage, totalBuyValue, totalCapitalPercentage, totalDerivativeBuyValue,
    totalDerivativeSellValue, totalEquityBuyValue, totalEquitySellValue, totalNetQty,
    totalProfit, totalSellValue, totalTax, totalTradingCharges, usedAmount
  } = await loadPnl()
  expect(availableBalance.value).toBeNull()
  expect(usedAmount.value).toBeNull()
  expect(totalNetQty.value).toBe(0)
  expect(totalProfit.value).toBe(0)
  expect(totalCapitalPercentage.value).toBe(0)
  expect(totalTax.value).toBe(0)
  expect(otherTradingCharges.value).toBe(0)
  expect(totalBrokerage.value).toBe(0)
  expect(totalTradingCharges.value).toBe(0)
  expect(netPnl.value).toBe(0)
  expect(totalBuyValue.value).toBe(0)
  expect(totalSellValue.value).toBe(0)
  expect(totalEquityBuyValue.value).toBe(0)
  expect(totalEquitySellValue.value).toBe(0)
  expect(totalDerivativeBuyValue.value).toBe(0)
  expect(totalDerivativeSellValue.value).toBe(0)
  expect(positionsWithCalculatedProfit.value).toEqual([])
})

it('uses the broker-reported margin available instead of estimating it', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Flattrade' }
  mockStore.fundLimits.value = {
    cash: '18553.86',
    payin: '0',
    marginused: '4895.46',
    marginavailable: '13658.40'
  }
  mockStore.flatTradePositionBook.value = [
    { tsym: 'NIFTY26DEC23500PE', exch: 'NFO', netqty: '260', netavgprc: '20', lp: '21', rpnl: '991.25' }
  ]
  const { availableBalance, usedAmount, projectedAvailable, projectedAvailableIsEstimated } = await loadPnl()
  expect(availableBalance.value).toBe(13658.4)
  expect(usedAmount.value).toBe(4895.46)
  expect(projectedAvailable.value).toBe(13658.4)
  expect(projectedAvailableIsEstimated.value).toBe(false)
})

it('uses broker margin and estimates available as funds plus net P&L', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Flattrade' }
  mockStore.fundLimits.value = { cash: '10000', payin: '0', marginused: '200' }
  mockStore.flatTradePositionBook.value = [
    { tsym: 'NIFTY26DEC23500PE', exch: 'NFO', netqty: '260', netavgprc: '20', lp: '21', rpnl: '0' },
    { tsym: 'NIFTY26DEC24000CE', exch: 'NFO', netqty: '-75', netavgprc: '10', lp: '10', rpnl: '0' },
    { tsym: 'NIFTY26DEC24500CE', exch: 'NFO', netqty: '0', netavgprc: '5', lp: '5', rpnl: '0' }
  ]
  const { availableBalance, usedAmount, usedAmountIsEstimated, netPnl, projectedAvailable, totalCapitalPercentage } = await loadPnl()
  expect(usedAmount.value).toBe(200)
  expect(usedAmountIsEstimated.value).toBe(false)
  expect(projectedAvailable.value).toBeCloseTo(availableBalance.value + netPnl.value, 2)
  expect(totalCapitalPercentage.value).toBeCloseTo(netPnl.value / 10000 * 100)
})

it('estimates used from long-option premium when broker margin is unavailable', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Flattrade' }
  mockStore.fundLimits.value = { cash: '10000' }
  mockStore.flatTradePositionBook.value = [
    { tsym: 'NIFTYCE', exch: 'NFO', netqty: '75', netavgprc: '20', lp: '21' },
    { tsym: 'NIFTYPE', exch: 'NFO', netqty: '-25', netavgprc: '10', lp: '10' },
    { tsym: 'CLOSEDCE', exch: 'NFO', netqty: '0' }
  ]
  const { availableBalance, usedAmount, usedAmountIsEstimated, netPnl, projectedAvailable } = await loadPnl()
  expect(usedAmount.value).toBe(1500)
  expect(usedAmountIsEstimated.value).toBe(true)
  expect(projectedAvailable.value).toBe(availableBalance.value + netPnl.value)
})

it('keeps available independent of used when a fallback option cost is missing', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Flattrade' }
  mockStore.fundLimits.value = { cash: '10000' }
  mockStore.flatTradePositionBook.value = [{ tsym: 'NIFTYCE', exch: 'NFO', netqty: '75' }]
  const { usedAmount, projectedAvailable } = await loadPnl()
  expect(usedAmount.value).toBeNull()
  expect(projectedAvailable.value).toBe(10000)
})

it('treats a broker-reported zero as actual used margin and requires valid funds for available', async () => {
  mockStore.selectedBroker.value = { brokerName: 'Flattrade' }
  mockStore.fundLimits.value = { marginused: '0' }
  mockStore.flatTradePositionBook.value = [{ tsym: 'NIFTYCE', exch: 'NFO', netqty: '75' }]
  const { usedAmount, usedAmountIsEstimated, projectedAvailable } = await loadPnl()
  expect(usedAmount.value).toBe(0)
  expect(usedAmountIsEstimated.value).toBe(false)
  expect(projectedAvailable.value).toBeNull()
})
