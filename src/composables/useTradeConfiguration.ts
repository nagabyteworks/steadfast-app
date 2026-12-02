import { computed } from 'vue'

import {
  selectedBroker,
  selectedExchange,
  lotsPerSymbol,
  selectedMasterSymbol,
  selectedQuantity,
  availableQuantities,
  quantities,
  allSymbolsData,
  callStrikes,
  putStrikes,
  selectedCallStrike,
  selectedPutStrike,
  niftyPrice,
  bankNiftyPrice,
  finniftyPrice,
  midcpniftyPrice,
  sensexPrice,
  bankexPrice,
  synchronizeOnLoad,
  defaultCallSecurityId,
  defaultPutSecurityId,
  callStrikeOffset,
  putStrikeOffset
} from '@/stores/globalStore'

// WebSocket Composables
import { subscribeToOptions } from '@/composables/useWebSocket'

export const getExchangeSegment = () => {
  if (!selectedBroker.value || !selectedExchange.value) {
    throw new Error('Broker or exchange not selected')
  }

  if (selectedBroker.value?.brokerName === 'Flattrade') {
    if (selectedExchange.value === 'NFO') {
      return 'NFO'
    } else if (selectedExchange.value === 'BFO') {
      return 'BFO'
    } else {
      throw new Error('Selected exchange is not valid for Flattrade')
    }
  } else if (selectedBroker.value?.brokerName === 'Shoonya') {
    if (selectedExchange.value === 'NFO') {
      return 'NFO'
    } else if (selectedExchange.value === 'BFO') {
      return 'BFO'
    } else {
      throw new Error('Selected exchange is not valid for Shoonya')
    }
  } else {
    throw new Error('Unsupported broker')
  }
}

export const selectedLots = computed({
  get: () => lotsPerSymbol.value[selectedMasterSymbol.value] || 1,
  set: (value) => {
    lotsPerSymbol.value[selectedMasterSymbol.value] = value
    saveLots()
  }
})

export const getProductTypeValue = (productType) => {
  if (['Flattrade', 'Shoonya'].includes(selectedBroker.value?.brokerName)) {
    if (productType === 'Intraday' || productType === 'I') return 'I'
    if (productType === 'Margin' || productType === 'M') return 'M'
    throw new Error('Invalid product type')
  }
  return productType
}

export const getTransactionType = (type) => {
  if (['Flattrade', 'Shoonya'].includes(selectedBroker.value?.brokerName)) {
    if (type === 'BUY' || type === 'B') return 'B'
    if (type === 'SELL' || type === 'S') return 'S'
    throw new Error('Invalid transaction type')
  }
  return type
}

export const productTypes = computed(() => {
  if (selectedBroker.value?.brokerName === 'Flattrade') {
    return ['Intraday', 'Margin']
  } else if (selectedBroker.value?.brokerName === 'Shoonya') {
    return ['Intraday', 'Margin']
  }
  return []
})

export const updateAvailableQuantities = () => {
  const instrument = quantities.value[selectedMasterSymbol.value]
  if (instrument) {
    const maxLots = instrument.maxLots
    availableQuantities.value = Array.from({ length: maxLots }, (_, i) => ({
      lots: i + 1,
      quantity: (i + 1) * instrument.lotSize
    }))
  } else {
    availableQuantities.value = []
  }
  // Ensure selectedQuantity is in the available quantities list
  if (!availableQuantities.value.some((q) => q.quantity === selectedQuantity.value)) {
    selectedQuantity.value = availableQuantities.value[0]?.quantity || 0
  }
}

export const orderTypes = computed(() => {
  if (
    selectedBroker.value?.brokerName === 'Flattrade' ||
    selectedBroker.value?.brokerName === 'Shoonya'
  ) {
    return ['MKT', 'LMT', 'LMT_LTP']
  }
  return []
})
export const displayOrderTypes = computed(() => {
  return orderTypes.value.map((type) => {
    switch (type) {
      case 'MKT':
        return 'Market'
      case 'LMT':
        return 'Limit'
      case 'LMT_LTP':
        return 'Limit at LTP'
      default:
        return type
    }
  })
})
export const saveLots = () => {
  localStorage.setItem('lotsPerSymbol', JSON.stringify(lotsPerSymbol.value))
}
export const loadLots = () => {
  const savedLots = localStorage.getItem('lotsPerSymbol')
  if (savedLots) {
    lotsPerSymbol.value = JSON.parse(savedLots)
  }
}
export const updateSelectedQuantity = () => {
  const instrument = quantities.value[selectedMasterSymbol.value]
  if (instrument) {
    const maxLots = instrument.maxLots
    const lots = Math.min(Math.max(1, Math.floor(Number(selectedLots.value)) || 1), maxLots)
    lotsPerSymbol.value[selectedMasterSymbol.value] = lots
    selectedQuantity.value = lots * instrument.lotSize
    saveLots()
  }
}
let pendingAtmSymbol: string | null = null
export const updateStrikesForExpiry = (expiryDate, forceUpdate = false) => {
  const data = allSymbolsData[selectedMasterSymbol.value]
  if (!data) {
    console.error(`No data found for ${selectedMasterSymbol.value}`)
    return
  }
  const contracts = (strikes) => strikes.filter(strike =>
    strike.expiryDate === expiryDate && strike.securityId && strike.tradingSymbol &&
    Number.isFinite(Number(strike.strikePrice)) && Number(strike.strikePrice) > 0
  ).sort((a, b) => Number(a.strikePrice) - Number(b.strikePrice))
  callStrikes.value = contracts(data.callStrikes)
  putStrikes.value = contracts(data.putStrikes)
  const currentCall = callStrikes.value.find(strike => strike.securityId === selectedCallStrike.value.securityId)
  const currentPut = putStrikes.value.find(strike => strike.securityId === selectedPutStrike.value.securityId)
  const prices = { NIFTY: niftyPrice, BANKNIFTY: bankNiftyPrice, FINNIFTY: finniftyPrice,
    MIDCPNIFTY: midcpniftyPrice, SENSEX: sensexPrice, BANKEX: bankexPrice }
  const spot = Number(prices[selectedMasterSymbol.value]?.value)
  const selectAtm = forceUpdate || pendingAtmSymbol === selectedMasterSymbol.value
  if (!Number.isFinite(spot) || spot <= 0) {
    if (forceUpdate) pendingAtmSymbol = selectedMasterSymbol.value
    selectedCallStrike.value = currentCall ?? {}
    selectedPutStrike.value = currentPut ?? {}
  } else {
    const nearest = (strikes, offset: number) => {
      if (!strikes.length) return {}
      let index = 0
      for (let candidate = 1; candidate < strikes.length; candidate++) {
        if (Math.abs(Number(strikes[candidate].strikePrice) - spot) <
            Math.abs(Number(strikes[index].strikePrice) - spot)) index = candidate
      }
      return strikes[Math.max(0, Math.min(strikes.length - 1, index + offset))]
    }
    selectedCallStrike.value = !selectAtm && currentCall ? currentCall :
      nearest(callStrikes.value, -(parseInt(callStrikeOffset.value) || 0))
    selectedPutStrike.value = !selectAtm && currentPut ? currentPut :
      nearest(putStrikes.value, parseInt(putStrikeOffset.value) || 0)
    pendingAtmSymbol = null
    synchronizeOnLoad.value = false
  }
  updateSecurityIds()
}
export const synchronizeStrikes = () => {
  synchronizeCallStrikes()
  synchronizePutStrikes()
  updateSecurityIds()
  subscribeToOptions()
}
export const synchronizeCallStrikes = () => {
  if (selectedPutStrike.value && selectedPutStrike.value.strikePrice) {
    const matchingCallStrike = callStrikes.value.find(
      (strike) => strike.strikePrice === selectedPutStrike.value.strikePrice
    )
    if (matchingCallStrike) {
      selectedCallStrike.value = matchingCallStrike
    } else {
      selectedCallStrike.value = {}
    }
  }
  updateSecurityIds()
}

export const synchronizePutStrikes = () => {
  if (selectedCallStrike.value && selectedCallStrike.value.strikePrice) {
    const matchingPutStrike = putStrikes.value.find(
      (strike) => strike.strikePrice === selectedCallStrike.value.strikePrice
    )
    if (matchingPutStrike) {
      selectedPutStrike.value = matchingPutStrike
    } else {
      selectedPutStrike.value = {}
    }
  }
  updateSecurityIds()
}
export const updateSecurityIds = () => {
  // console.log('Updating Security IDs');
  defaultCallSecurityId.value = selectedCallStrike.value.securityId || 'N/A'
  defaultPutSecurityId.value = selectedPutStrike.value.securityId || 'N/A'
}
