import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  currentSubscriptions,
  defaultCallSecurityId,
  defaultPutSecurityId,
  exchangeSymbols,
  selectedBroker,
  selectedMasterSymbol,
  socket,
  wsConnectionState,
  reconnectAttempts,
  reconnectTimeout, sensexPrice, latestCallLTP, lastMarketDataAt,
  positionSecurityIds, flatTradePositionBook, positionLTPs, positionLTPUpdatedAt,
  riskRules, showToast, toastMessage, optionLTPQuotes, positionLTPQuotes, selectedCallStrike, selectedExchange
} from '@/stores/globalStore'
import { brokerLots } from '@/composables/useLotPositions'
import { brokerStatus } from '@/composables/useBrokerFunctions'
import { connectWebSocket, disconnectWebSocket, handleWebSocketMessage } from './useWebSocket'
import * as lotsApi from '@/api/lots'

vi.mock('@/composables/useBrokerFunctions', () => ({
  brokerStatus: { value: 'Connected' }
}))

vi.mock('@/composables/useTradeConfiguration', () => ({
  getExchangeSegment: () => 'NSE'
}))

type MockSentMessage = {
  action?: string;
  symbols?: string[];
  [key: string]: unknown;
}

const webSockets: MockWebSocket[] = []

class MockWebSocket {
  static CONNECTING = 0
  static OPEN = 1
  static CLOSING = 2
  static CLOSED = 3
  url: string
  readyState: number
  sent: MockSentMessage[]
  onopen?: () => void
  onerror?: () => void
  onclose?: (event: { wasClean: boolean }) => void

  constructor(url: string) {
    this.url = url
    this.readyState = MockWebSocket.CONNECTING
    this.sent = []
    webSockets.push(this)
  }

  send(message: string) {
    this.sent.push(JSON.parse(message))
  }

  open() {
    this.readyState = MockWebSocket.OPEN
    this.onopen?.()
  }

  fail() {
    this.onerror?.()
  }

  close() {
    this.readyState = MockWebSocket.CLOSED
    this.onclose?.({ wasClean: false })
  }
}

describe('broker WebSocket lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('WebSocket', MockWebSocket)
    webSockets.length = 0
    selectedBroker.value = { brokerName: 'Flattrade' }
    selectedMasterSymbol.value = 'NIFTY'
    exchangeSymbols.value = {
      symbolData: {
        NIFTY: { exchangeCode: 'NSE', exchangeSecurityId: '26000' }
      }
    }
    defaultCallSecurityId.value = '12345'
    defaultPutSecurityId.value = '12346'
    currentSubscriptions.value = {
      masterSymbol: null,
      masterSymbolExchangeCode: null,
      masterSymbolSecurityId: null,
      callOption: null,
      putOption: null,
      positionSymbols: []
    }
    reconnectAttempts.value = 0
    reconnectTimeout.value = null
    socket.value = null
  })

  afterEach(() => {
    disconnectWebSocket()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('does not open duplicate sockets for the same broker', () => {
    connectWebSocket()
    connectWebSocket()

    expect(webSockets).toHaveLength(1)
  })

  it('clears a pending reconnect when the current socket opens', () => {
    connectWebSocket()
    webSockets[0].fail()
    expect(reconnectTimeout.value).not.toBeNull()

    webSockets[0].open()
    vi.advanceTimersByTime(5000)

    expect(webSockets).toHaveLength(1)
    expect(reconnectTimeout.value).toBeNull()
  })

  it('reconnects with bounded exponential delay and restores subscriptions', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    connectWebSocket()
    webSockets[0].open()
    expect(webSockets[0].sent[0]).toMatchObject({ action: 'initialize' })
    expect(currentSubscriptions.value.masterSymbolSecurityId).toBe('26000')

    webSockets[0].close()
    expect(currentSubscriptions.value.masterSymbolSecurityId).toBeNull()
    vi.advanceTimersByTime(999)
    expect(webSockets).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(webSockets).toHaveLength(2)

    webSockets[1].open()
    expect(webSockets[1].sent.some((message) =>
      message.action === 'subscribe' && message.symbols.includes('NSE|26000')
    )).toBe(true)
    expect(reconnectAttempts.value).toBe(0)
  })

  it('stops reconnecting after the configured attempt limit', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.5)
    connectWebSocket()
    const delays = [1000, 2000, 4000, 8000, 16000]
    for (let attempt = 0; attempt < delays.length; attempt += 1) {
      webSockets[attempt].fail()
      vi.advanceTimersByTime(delays[attempt])
    }
    webSockets[5].fail()

    expect(reconnectAttempts.value).toBe(5)
    expect(wsConnectionState.value).toBe('error')
    expect(reconnectTimeout.value).toBeNull()
  })

  it('uses canonical SENSEX exchange/token data and does not certify REST snapshots as live', () => {
    selectedMasterSymbol.value = 'SENSEX'
    sensexPrice.value = 'N/A'
    latestCallLTP.value = 100
    defaultCallSecurityId.value = '1'
    lastMarketDataAt.value = null
    handleWebSocketMessage({ data: JSON.stringify({ e: 'NSE', tk: 1, lp: '250', quoteAt: 0 }) })
    expect(sensexPrice.value).toBe('N/A')
    handleWebSocketMessage({ data: JSON.stringify({ e: 'BSE', tk: 1, lp: '85000', quoteAt: 0 }) })
    expect(sensexPrice.value).toBe(85000)
    expect(latestCallLTP.value).toBe(250)
    expect(lastMarketDataAt.value).toBe(0)
    handleWebSocketMessage({ data: JSON.stringify({ e: 'BSE', tk: '1', lp: '85010', quoteAt: 1000 }) })
    expect(lastMarketDataAt.value).toBe(1000)
    handleWebSocketMessage({ data: JSON.stringify({ e: 'BSE', tk: '1', lp: '85010', quoteAt: 0 }) })
    expect(lastMarketDataAt.value).toBe(1000)
  })

  it('records an option tick with its contract identity and clears it on disconnect', () => {
    selectedExchange.value = 'NSE'
    selectedCallStrike.value = { tradingSymbol: 'NIFTYCE', securityId: '1' }
    defaultCallSecurityId.value = '1'
    optionLTPQuotes.value = {}
    handleWebSocketMessage({ data: JSON.stringify({ e: 'NSE', tk: '1', lp: '105' }) })
    expect(optionLTPQuotes.value.CALL).toEqual({
      symbol: 'NIFTYCE', securityId: '1', exchange: 'NSE', price: 105,
      broker: selectedBroker.value?.brokerName, account: selectedBroker.value?.clientId ?? ''
    })
    disconnectWebSocket()
    expect(optionLTPQuotes.value).toEqual({})
  })

  it('applies runtime websocket SL and target progress to symbol and lot stores', () => {
    riskRules.value = { NIFTYCE: { tsym: 'NIFTYCE', rev: 3, slPrice: 90, targetPrice: 120, mode: 'target_trail' } }
    brokerLots.value = [{ lotId: 'L1', symbol: 'NIFTYCE', stopLoss: 90, target: 120 }]
    handleWebSocketMessage({ data: JSON.stringify({
      type: 'risk_progress',
      rules: [{ tsym: 'NIFTYCE', rev: 4, slPrice: 120, targetPrice: 125 }],
      lots: [{ lotId: 'L1', rev: 4, slPrice: 120, targetPrice: 125 }]
    }) })
    expect(riskRules.value.NIFTYCE).toMatchObject({ slPrice: 120, targetPrice: 125, rev: 4 })
    expect(brokerLots.value[0]).toMatchObject({ stopLoss: 120, target: 125 })
  })

  it('reloads saved virtual levels after a websocket change notification', async () => {
    brokerLots.value = [{ lotId: 'L1', virtualStopLoss: 90, virtualTarget: 120 }]
    const fetch = vi.spyOn(lotsApi, 'fetchLots').mockResolvedValue({
      lots: [{ lotId: 'L1', virtualStopLoss: null, virtualTarget: 130 }]
    })
    handleWebSocketMessage({ data: JSON.stringify({ type: 'virtual_levels_changed' }) })
    await vi.waitFor(() => expect(brokerLots.value[0]).toMatchObject({ virtualStopLoss: null, virtualTarget: 130 }))
    expect(fetch).toHaveBeenCalledOnce()
  })

  it('surfaces a failed virtual-level refresh', async () => {
    showToast.value = false
    vi.spyOn(lotsApi, 'fetchLots').mockRejectedValue(new Error('offline'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    handleWebSocketMessage({ data: JSON.stringify({ type: 'virtual_levels_changed' }) })
    await vi.waitFor(() => expect(showToast.value).toBe(true))
    expect(toastMessage.value).toContain('Unable to refresh virtual levels')
  })

  it('matches position exchange as well as numeric token and preserves replay timestamps', () => {
    positionSecurityIds.value = { NIFTYCE: '12', SENSEXCE: '12' }
    flatTradePositionBook.value = [{ tsym: 'NIFTYCE', exch: 'NFO' }, { tsym: 'SENSEXCE', exch: 'BFO' }]
    positionLTPs.value = {}
    positionLTPUpdatedAt.value = {}
    handleWebSocketMessage({ data: JSON.stringify({ e: 'BFO', tk: 12, lp: '100', quoteAt: 0 }) })
    expect(positionLTPs.value).toEqual({ SENSEXCE: 100 })
    expect(positionLTPQuotes.value.SENSEXCE).toMatchObject({ exchange: 'BFO', price: 100 })
    expect(positionLTPUpdatedAt.value.SENSEXCE).toBe(0)
  })
})
