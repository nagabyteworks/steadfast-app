import {
  BASE_URL,
  selectedMasterSymbol,
  niftyPrice,
  bankNiftyPrice,
  finniftyPrice,
  midcpniftyPrice,
  sensexPrice,
  bankexPrice,
  socket,
  ltpCallbacks,
  callStrikes,
  putStrikes,
  allSymbolsData,
  selectedBroker,
  selectedExpiry,
  expiryDates,
  dataFetched,
  quantities
} from '@/stores/globalStore'

// Trade Configuration Composables
import { getExchangeSegment, updateStrikesForExpiry } from '@/composables/useTradeConfiguration'

let pendingFetch: { broker: string; promise: Promise<void> } | null = null
export const fetchTradingData = () => {
  const broker = selectedBroker.value?.brokerName
  if (pendingFetch?.broker === broker) return pendingFetch.promise
  const promise = fetchBrokerTradingData(broker).finally(() => {
    if (pendingFetch?.promise === promise) pendingFetch = null
  })
  pendingFetch = { broker, promise }
  return promise
}
const fetchBrokerTradingData = async (broker: string) => {
  const masterSymbols = ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY', 'SENSEX', 'BANKEX']
  const fetchedSymbols = new Set<string>()

  for (const symbol of masterSymbols) {
    try {
      let exchangeSymbol

      // Set the correct exchange symbol
      if (['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'].includes(symbol)) {
        exchangeSymbol = 'NFO'
      } else if (['SENSEX', 'BANKEX'].includes(symbol)) {
        exchangeSymbol = 'BFO'
      } else {
        throw new Error(`Unknown symbol: ${symbol}`)
      }

      let brokerPath
      if (broker === 'Flattrade') {
        brokerPath = 'flattrade'
      } else if (broker === 'Shoonya') {
        brokerPath = 'shoonya'
      } else {
        throw new Error('Unsupported broker')
      }

      const response = await fetch(
        `${BASE_URL}/${brokerPath}/symbols?exchangeSymbol=${exchangeSymbol}&masterSymbol=${symbol}`
      )
      const data = await response.json()
      if (!response.ok) throw new Error(data.message || `Symbol request failed (${response.status})`)
      if (selectedBroker.value?.brokerName !== broker) return
      if (!data || !Array.isArray(data.expiryDates) || !Array.isArray(data.callStrikes) || !Array.isArray(data.putStrikes)) {
        throw new Error('Invalid symbol response')
      }
      const lotSize = Number(data.callStrikes?.[0]?.lotSize || data.putStrikes?.[0]?.lotSize)
      if (Number.isSafeInteger(lotSize) && lotSize > 0 && quantities.value[symbol]) {
        quantities.value[symbol].lotSize = lotSize
      }

      allSymbolsData[symbol] = {
        expiryDates: data.expiryDates || [],
        callStrikes: Array.isArray(data.callStrikes)
          ? data.callStrikes
              .sort((a, b) => parseInt(a.strikePrice) - parseInt(b.strikePrice))
              .map((strike) => ({ ...strike, strikePrice: parseInt(strike.strikePrice) }))
          : [],
        putStrikes: Array.isArray(data.putStrikes)
          ? data.putStrikes
              .sort((a, b) => parseInt(a.strikePrice) - parseInt(b.strikePrice))
              .map((strike) => ({ ...strike, strikePrice: parseInt(strike.strikePrice) }))
          : []
      }
      fetchedSymbols.add(symbol)

    } catch (error) {
      console.error(`Error fetching data for ${symbol}:`, error)
    }
  }
  if (selectedBroker.value?.brokerName !== broker) return

  // Update the reactive properties for the currently selected symbol
  updateSymbolData(selectedMasterSymbol.value)

  updateStrikesForExpiry(selectedExpiry.value)
  dataFetched.value = fetchedSymbols.has(selectedMasterSymbol.value)

  // Cache the fetched data
  localStorage.setItem('cachedTradingData', JSON.stringify(allSymbolsData))
}

export const updateSymbolData = (symbol) => {
  if (allSymbolsData[symbol]) {
    expiryDates.value = allSymbolsData[symbol].expiryDates
    callStrikes.value = allSymbolsData[symbol].callStrikes
    putStrikes.value = allSymbolsData[symbol].putStrikes
  } else {
    console.error(`No data found for ${symbol}`)
  }
}
export const getMasterSymbolPrice = () => {
  switch (selectedMasterSymbol.value) {
    case 'NIFTY':
      return parseFloat(niftyPrice.value)
    case 'BANKNIFTY':
      return parseFloat(bankNiftyPrice.value)
    case 'FINNIFTY':
      return parseFloat(finniftyPrice.value)
    case 'MIDCPNIFTY':
      return parseFloat(midcpniftyPrice.value)
    case 'SENSEX':
      return parseFloat(sensexPrice.value)
    case 'BANKEX':
      return parseFloat(bankexPrice.value)
    default:
      return 0
  }
}
export const subscribeToLTP = (securityId, callback) => {
  if (socket.value && socket.value.readyState === WebSocket.OPEN) {
    const exchangeSegment = getExchangeSegment()
    const symbolToSubscribe = `${exchangeSegment}|${securityId}`
    const data = {
      action: 'subscribe',
      symbols: [symbolToSubscribe]
    }
    socket.value.send(JSON.stringify(data))

    // Store the callback for this security ID
    ltpCallbacks.value[securityId] = callback
  }
}
