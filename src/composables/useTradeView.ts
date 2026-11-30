import { ref, computed, watch } from 'vue'
import { debounce } from 'lodash'
import { getBrokerStatus } from '@/composables/useBrokerTokenValidator'

// Global State
import {
  BASE_URL,
  selectedCallStrike,
  selectedPutStrike,
  quantities,
  selectedMasterSymbol,
  selectedOrderType,
  selectedBroker,
  toastMessage,
  showToast,
  flatTradePositionBook,
  shoonyaPositionBook,
  positionSecurityIds,
  socket,
  defaultCallSecurityId,
  defaultPutSecurityId,
  fundLimits,
  selectedExchange,
  positionLTPs,
  selectedProductType,
  limitPrice,
  selectedFlattradePositionsSet,
  selectedShoonyaPositionsSet,
  flatOrderBook,
  flatTradeBook,
  shoonyaOrderBook,
  shoonyaTradeBook,
  enableHotKeys,
  niftyPrice,
  bankNiftyPrice,
  finniftyPrice,
  midcpniftyPrice,
  sensexPrice,
  bankexPrice,
  selectedBrokerName,
  activeTab,
  selectedExpiry,
  callStrikeOffset,
  putStrikeOffset,
  expiryOffset,
  showOHLCValues,
  masterOpenPrice,
  masterHighPrice,
  masterLowPrice,
  masterClosePrice,
  showStrikeDetails,
  callOpenPrice,
  callHighPrice,
  callLowPrice,
  callClosePrice,
  putOpenPrice,
  putHighPrice,
  putLowPrice,
  putClosePrice,
  totalRiskTargetToggle,
  totalRiskTargetType,
  totalRiskAmount,
  totalRiskPercentage,
  totalTargetAmount,
  totalTargetPercentage,
  closePositionsRisk,
  closePositionsTarget,
  stickyMTM,
  exchangeSymbols,
  expiryDates,
  selectedStrike,
  modalTransactionType,
  modalOptionType,
  latestCallLTP,
  latestPutLTP,
  activeFetchFunction,
  symbolData,
  allSymbolsData,
  errorMessage,
  statusMessage,
  callStrikes,
  putStrikes,
  MAX_RECONNECT_ATTEMPTS,
  INITIAL_RECONNECT_DELAY,
  reconnectAttempts,
  reconnectTimeout,
  wsConnectionState,
  stoplossValue,
  targetValue,
  targetTrailValue
} from '@/stores/globalStore'


// Order Management Composables
import {
  prepareOrderPayload,
  placeOrder,
  placeOrderForPosition,
  closeAllPositions,
  cancelPendingOrders
} from '@/composables/useOrderManagement'

// Broker Selection Composables
import {
  brokerStatus,
  updateSelectedBroker,
  setFlattradeCredentials,
  setShoonyaCredentials
} from '@/composables/useBrokerFunctions'

// Trade Configuration Composables
import {
  selectedLots,
  getProductTypeValue,
  getTransactionType,
  productTypes,
  updateAvailableQuantities,
  orderTypes,
  updateSelectedQuantity,
  updateStrikesForExpiry,
  synchronizeCallStrikes,
  synchronizePutStrikes
} from '@/composables/useTradeConfiguration'

// Portfolio Management Composables
import {
  updateOrdersAndPositions,
  fetchFlattradeOrdersTradesBook,
  fetchShoonyaOrdersTradesBook,
  fetchFlattradePositions,
  fetchShoonyaPositions,
  updatePositionSecurityIds,
  updateFundLimits,
  fetchFundLimit
} from '@/composables/usePositionManagement'

// Risk Management Composables
import { checkStoplossesAndTargets } from '@/composables/useRiskManagement'

// Market Data Composables
import {
  fetchTradingData,
  getMasterSymbolPrice,
  updateSymbolData
} from '@/composables/useMarketData'

// WebSocket Composables
import {
  subscribeToMasterSymbol,
  subscribeToOptions
} from '@/composables/useWebSocket'

import { setDefaultExpiry } from '@/composables/useAppSettings'
import type { BrokerOrder } from '@/types/domain'

// PnL Calculations Composables
import {
  netPnl,
  availableBalance,
  totalProfit,
  usedAmount,
  totalNetQty,
  totalBuyValue,
  totalSellValue,
  totalCapitalPercentage
} from '@/composables/usePnlCalculations'


export const exchangeOptions = computed(() => {
  return Object.keys(exchangeSymbols.value).filter((key) => key !== 'symbolData')
})
// One list of master symbols across exchanges; the exchange is derived from the symbol
export const masterSymbolOptions = computed(() =>
  exchangeOptions.value.flatMap((exchange) => {
    const symbols = exchangeSymbols.value[exchange]
    return Array.isArray(symbols) ? symbols : []
  })
)
const exchangeForSymbol = (symbol) =>
  exchangeOptions.value.find((exchange) => {
    const symbols = exchangeSymbols.value[exchange]
    return Array.isArray(symbols) && symbols.includes(symbol)
  })
export const todayExpirySymbol = computed(() => {
  const today = new Date()
  const dayOfWeek = today.getDay() // 0 is Sunday, 1 is Monday, ..., 6 is Saturday

  for (const [symbol, data] of Object.entries(symbolData)) {
    if (data.expiryDay === dayOfWeek) {
      return symbol
    }
  }

  return null // No expiry today
})

export const maxLots = computed(() => {
  const instrument = quantities.value[selectedMasterSymbol.value]
  return instrument ? instrument.maxLots : 10
})
export const combinedOrdersAndTrades = computed(() => {
  const combined: Record<string, {
    norenordno: string;
    order: BrokerOrder | null;
    trade: BrokerOrder | null;
  }> = {}

  if (selectedBroker.value?.brokerName === 'Flattrade') {
    // Process Flattrade orders and trades
    if (Array.isArray(flatOrderBook.value)) {
      flatOrderBook.value.forEach((order) => {
        const norenordno = String(order.norenordno)
        combined[norenordno] = { norenordno, order, trade: null }
      })
    }

    if (Array.isArray(flatTradeBook.value)) {
      flatTradeBook.value.forEach((trade) => {
        const norenordno = String(trade.norenordno)
        if (combined[norenordno]) {
          combined[norenordno].trade = trade
        } else {
          combined[norenordno] = { norenordno, order: null, trade }
        }
      })
    }
  } else if (selectedBroker.value?.brokerName === 'Shoonya') {
    // Process Shoonya orders and trades
    if (Array.isArray(shoonyaOrderBook.value)) {
      shoonyaOrderBook.value.forEach((order) => {
        const norenordno = String(order.norenordno)
        combined[norenordno] = { norenordno, order, trade: null }
      })
    }

    if (Array.isArray(shoonyaTradeBook.value)) {
      shoonyaTradeBook.value.forEach((trade) => {
        const norenordno = String(trade.norenordno)
        if (combined[norenordno]) {
          combined[norenordno].trade = trade
        } else {
          combined[norenordno] = { norenordno, order: null, trade }
        }
      })
    }
  }

  return Object.values(combined).sort((a, b) => {
    const aTime = a.order?.norentm || a.trade?.norentm
    const bTime = b.order?.norentm || b.trade?.norentm
    return new Date(String(bTime)).getTime() - new Date(String(aTime)).getTime()
  })
})

const defaultOrderType = () =>
  orderTypes.value.includes('LMT_LTP') ? 'LMT_LTP' : orderTypes.value[0]
export const previousOrderType = ref(defaultOrderType())

export const ltpRangeWidth = computed(() => {
  const low = parseFloat(masterLowPrice.value)
  const high = parseFloat(masterHighPrice.value)
  const ltp = getMasterSymbolPrice() // New helper function

  if (isNaN(low) || isNaN(high) || isNaN(ltp) || high === low) {
    return 0
  }

  return ((ltp - low) / (high - low)) * 100
})
export const ltpMarkerPosition = computed(() => {
  const low = parseFloat(masterLowPrice.value)
  const high = parseFloat(masterHighPrice.value)
  const ltp = getMasterSymbolPrice() // New helper function

  if (isNaN(low) || isNaN(high) || isNaN(ltp) || high === low) {
    return 0
  }

  return ((ltp - low) / (high - low)) * 100
})
// Computed Properties for LTP Range Bar for Call Strike
export const callLtpRangeWidth = computed(() => {
  const low = parseFloat(callLowPrice.value)
  const high = parseFloat(callHighPrice.value)
  const ltp = parseFloat(String(latestCallLTP.value))

  if (isNaN(low) || isNaN(high) || isNaN(ltp) || high === low) {
    return 0
  }

  return ((ltp - low) / (high - low)) * 100
})
export const callLtpMarkerPosition = computed(() => {
  const low = parseFloat(callLowPrice.value)
  const high = parseFloat(callHighPrice.value)
  const ltp = parseFloat(String(latestCallLTP.value)) // Use the appropriate LTP value

  if (isNaN(low) || isNaN(high) || isNaN(ltp) || high === low) {
    return 0
  }

  return ((ltp - low) / (high - low)) * 100
})
// Computed Properties for LTP Range Bar for Put Strike
export const putLtpRangeWidth = computed(() => {
  const low = parseFloat(putLowPrice.value)
  const high = parseFloat(putHighPrice.value)
  const ltp = parseFloat(String(latestPutLTP.value))

  if (isNaN(low) || isNaN(high) || isNaN(ltp) || high === low) {
    return 0
  }

  return ((ltp - low) / (high - low)) * 100
})
export const putLtpMarkerPosition = computed(() => {
  const low = parseFloat(putLowPrice.value)
  const high = parseFloat(putHighPrice.value)
  const ltp = parseFloat(String(latestPutLTP.value)) // Use the appropriate LTP value

  if (isNaN(low) || isNaN(high) || isNaN(ltp) || high === low) {
    return 0
  }

  return ((ltp - low) / (high - low)) * 100
})
// Computed Properties for LTP Range Bar for Live Underlying Price
export const openMarkerPosition = computed(() => {
  const low = parseFloat(masterLowPrice.value)
  const high = parseFloat(masterHighPrice.value)
  const open = parseFloat(masterOpenPrice.value)

  if (isNaN(low) || isNaN(high) || isNaN(open) || high === low) {
    return 0
  }

  return ((open - low) / (high - low)) * 100
})
// Computed Properties for LTP Range Bar for Call Strike
export const callOpenMarkerPosition = computed(() => {
  const low = parseFloat(callLowPrice.value)
  const high = parseFloat(callHighPrice.value)
  const open = parseFloat(callOpenPrice.value)

  if (isNaN(low) || isNaN(high) || isNaN(open) || high === low) {
    return 0
  }

  return ((open - low) / (high - low)) * 100
})
// Computed Properties for LTP Range Bar for Put Strike
export const putOpenMarkerPosition = computed(() => {
  const low = parseFloat(putLowPrice.value)
  const high = parseFloat(putHighPrice.value)
  const open = parseFloat(putOpenPrice.value)

  if (isNaN(low) || isNaN(high) || isNaN(open) || high === low) {
    return 0
  }

  return ((open - low) / (high - low)) * 100
})

export const availableStrikes = computed(() => {
  const allStrikes = new Set([
    ...callStrikes.value.map((strike) => strike.strikePrice),
    ...putStrikes.value.map((strike) => strike.strikePrice)
  ])
  return Array.from(allStrikes)
    .filter((strike): strike is string | number => strike != null)
    .sort((a, b) => Number(a) - Number(b))
})

export const isValidLimitPrice = computed(() => {
  return Number(limitPrice.value) > 0 && limitPrice.value !== ''
})
export const limitPriceErrorMessage = computed(() => {
  if (limitPrice.value === '') {
    return 'Limit price is required.'
  } else if (Number(limitPrice.value) <= 0) {
    return 'Enter a limit price.'
  }
  return ''
})

// ... (add all other computed properties here)

// Methods
export const updateToastVisibility = (value) => {
  showToast.value = value
}
export const setActiveTab = async (tab) => {
  activeTab.value = tab
  await setActiveFetchFunctionAndFetch()
}

export const updateExchangeSymbols = () => {
  if (
    selectedBroker.value?.brokerName === 'Flattrade' ||
    selectedBroker.value?.brokerName === 'Shoonya'
  ) {
    exchangeSymbols.value = {
      NFO: ['NIFTY', 'BANKNIFTY', 'FINNIFTY', 'MIDCPNIFTY'],
      BFO: ['SENSEX', 'BANKEX']
    }
  }

  // Store symbolData in exchangeSymbols
  exchangeSymbols.value.symbolData = symbolData
}
export const setDefaultExchangeAndMasterSymbol = () => {
  const cachedData = JSON.parse(localStorage.getItem('cachedTradingData')) || {}

  const savedMasterSymbol =
    cachedData.selectedMasterSymbol || localStorage.getItem('selectedMasterSymbol')
  selectedMasterSymbol.value = masterSymbolOptions.value.includes(savedMasterSymbol)
    ? savedMasterSymbol
    : masterSymbolOptions.value[0]
  selectedExchange.value = exchangeForSymbol(selectedMasterSymbol.value) ?? selectedExchange.value

  // If we have cached data for the selected symbol, populate allSymbolsData
  if (cachedData[selectedMasterSymbol.value]) {
    allSymbolsData[selectedMasterSymbol.value] = cachedData[selectedMasterSymbol.value]
  }
}

export const saveUserChoice = () => {
  localStorage.setItem('selectedExchange', String(selectedExchange.value))
  localStorage.setItem('selectedMasterSymbol', selectedMasterSymbol.value)
}

export const setOrderDetails = (transactionType, optionType) => {
  modalTransactionType.value = getTransactionType(transactionType) // Use getTransactionType to set modalTransactionType
  modalOptionType.value = optionType
  selectedOrderType.value = orderTypes.value[1] // Set selectedOrderType to LIMIT or LMT based on broker
  selectedStrike.value = optionType === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value
}
export const handleOrderClick = async (transactionType, optionType) => {
  modalTransactionType.value = transactionType
  modalOptionType.value = optionType

  // Set the correct strike based on the option type
  if (optionType === 'CALL') {
    selectedStrike.value = selectedCallStrike.value
  } else if (optionType === 'PUT') {
    selectedStrike.value = selectedPutStrike.value
  }

  // If it's a limit order type, the modal will be shown automatically due to data-bs-toggle and data-bs-target
  if (['LMT'].includes(selectedOrderType.value)) {
    // Set initial limit price based on the order type
    handleOrderTypeChange()
  } else {
    // For market orders, place the order directly
    await placeOrder(transactionType, optionType)
  }
}
export const resetOrderTypeIfNeeded = () => {
  if (previousOrderType.value === defaultOrderType()) {
    // Check if previousOrderType is MARKET or MKT
    resetOrderType()
  }
}

export const resetOrderType = () => {
  selectedOrderType.value = defaultOrderType()
}

export const updateTradingSymbol = (strike) => {
  if (strike.optionType === 'CALL') {
    selectedCallStrike.value = strike
    defaultCallSecurityId.value = strike.securityId || 'N/A'
  } else if (strike.optionType === 'PUT') {
    selectedPutStrike.value = strike
    defaultPutSecurityId.value = strike.securityId || 'N/A'
  }

  // Trigger a re-subscription to the new security
  subscribeToOptions()
}

// WebSocket
export const updateSubscriptions = () => {
  subscribeToMasterSymbol()
  subscribeToOptions()
}

export const debouncedUpdateSubscriptions = debounce(updateSubscriptions, 300)

export const showToastNotification = (message) => {
  toastMessage.value = message
  updateToastVisibility(true)
  setTimeout(() => {
    updateToastVisibility(false)
  }, 3000)
}
export const getSecurityIdForSymbol = (symbol) => {
  const strike = [...callStrikes.value, ...putStrikes.value].find((s) => s.tradingSymbol === symbol)
  return strike ? strike.securityId : null
}
export const validateAndPlaceOrder = async () => {
  if (isValidLimitPrice.value) {
    await placeOrder(modalTransactionType.value, modalOptionType.value)
  } else {
    console.error('Invalid limit price')
    toastMessage.value = 'Invalid limit price'
    showToast.value = true
  }
}

export const handleOrderTypeChange = () => {
  console.log('Order Type Changed:', selectedOrderType.value)

  switch (selectedOrderType.value) {
    case 'MKT':
      limitPrice.value = null
      break
    case 'LMT':
    case 'LMT_LTP':
      limitPrice.value = getCurrentLTP()
      break
    default:
      limitPrice.value = null
      break
  }
}
export const getCurrentLTP = () => {
  return modalOptionType.value === 'CALL'
    ? parseFloat(String(latestCallLTP.value))
    : parseFloat(String(latestPutLTP.value))
}

export const copyToClipboard = (text) => {
  navigator.clipboard.writeText(text).then(
    () => {
      statusMessage.value = 'Token copied to clipboard'
      setTimeout(() => {
        statusMessage.value = ''
      }, 3000)
    },
    (err) => {
      console.error('Could not copy text: ', err)
      errorMessage.value = 'Failed to copy token'
      clearErrorMessage()
    }
  )
}

export const clearErrorMessage = () => {
  setTimeout(() => {
    errorMessage.value = ''
  }, 5000) // Clear error message after 5 seconds
}

export const getStatus = (broker) => {
  if (!broker || !broker.brokerName) {
    return { status: 'Unknown', statusClass: 'bg-secondary' }
  }

  const status = getBrokerStatus(broker.brokerName)
  let statusText = 'Activated'
  let statusClass = 'bg-success'

  if (status === 'Token missing') {
    statusText = `Token missing, Click ${broker.brokerName === 'Shoonya' ? 'Login' : 'Generate'}`
    statusClass = 'bg-warning text-dark'
  } else if (status === 'expired') {
    statusText = `Token Expired, Click ${broker.brokerName === 'Shoonya' ? 'Login' : 'Generate'}`
    statusClass = 'bg-warning text-dark'
  } else if (status === 'invalid') {
    statusText = 'Token Invalid'
    statusClass = 'bg-danger'
  }

  return { status: statusText, statusClass }
}

// Active Tab Functions
export const activeTabFunction = {
  Flattrade: {
    positions: 'fetchFlattradePositions',
    trades: 'fetchFlattradeOrdersTradesBook'
  },
  Shoonya: {
    positions: 'fetchShoonyaPositions',
    trades: 'fetchShoonyaOrdersTradesBook'
  }
}

const fetchFunctions = {
  fetchFlattradePositions,
  fetchFlattradeOrdersTradesBook,
  fetchShoonyaPositions,
  fetchShoonyaOrdersTradesBook
}

// SetActive Tab Function
export const setActiveFetchFunctionAndFetch = async () => {
  const brokerName = selectedBroker.value?.brokerName
  const tabType = activeTab.value === 'positions' ? 'positions' : 'trades'

  if (brokerName && activeTabFunction[brokerName]) {
    const functionName = activeTabFunction[brokerName][tabType]
    activeFetchFunction.value = functionName

    try {
      await fetchFunctions[functionName]()
    } catch (error) {
      console.error(`Error fetching data for ${brokerName} ${tabType}:`, error)
      // Handle the error appropriately (e.g., show an error message to the user)
    }
  } else {
    console.error('Invalid broker or tab type')
  }
}

// Update your debouncedFetchData function
export const debouncedFetchData = debounce(async () => {
  await setActiveFetchFunctionAndFetch()
})

// ... (add all other methods here)

// Watchers
// Watch for the price values
watch(
  [niftyPrice, bankNiftyPrice, finniftyPrice, midcpniftyPrice, sensexPrice, bankexPrice],
  () => {
    if (selectedExpiry.value) {
      updateStrikesForExpiry(selectedExpiry.value)
    }
  }
)
watch(selectedLots, () => {
  updateSelectedQuantity()
})
watch(
  flatTradePositionBook,
  () => {
    updatePositionSecurityIds()
    subscribeToOptions()
  },
  { deep: true }
)
watch(
  shoonyaPositionBook,
  () => {
    updatePositionSecurityIds()
    subscribeToOptions()
  },
  { deep: true }
)
// Watch for changes in selectedBrokerName
watch(selectedBrokerName, () => {
  updateSelectedBroker()
})
watch(selectedBroker, async (newBroker) => {
  if (newBroker) {
    try {
      selectedOrderType.value = defaultOrderType()
      previousOrderType.value = defaultOrderType()

      // Only set product type if it's not already set
      if (!selectedProductType.value) {
        const savedProductType = getInitialProductType()
        if (savedProductType) {
          selectedProductType.value = savedProductType
        } else {
          selectedProductType.value = getProductTypeValue(productTypes.value[1])
        }
      }

      await fetchFundLimit()
      updateExchangeSymbols()
      setDefaultExchangeAndMasterSymbol()
      await fetchTradingData()
      setDefaultExpiry()

      debouncedFetchData()
    } catch (error) {
      console.error('Error updating broker data:', error)
    }
  }
})
watch(activeTab, () => {
  debouncedFetchData()
})
// Watcher for selectedExpiry to repopulate strike prices
watch(selectedExpiry, async (newExpiry) => {
  // await fetchTradingData();
  updateStrikesForExpiry(newExpiry)
})
watch(selectedCallStrike, (newStrike, oldStrike) => {
  // console.log('Selected Call Strike changed:', newStrike);
  if (newStrike !== oldStrike) {
    defaultCallSecurityId.value = newStrike.securityId || 'N/A'
  }
})
watch(selectedPutStrike, (newStrike, oldStrike) => {
  // console.log('Selected Put Strike changed:', newStrike);
  if (newStrike !== oldStrike) {
    defaultPutSecurityId.value = newStrike.securityId || 'N/A'
  }
})
// Watchers for defaultCallSecurityId and defaultPutSecurityId
// This watcher handles unsubscribing and subscribing to new security IDs,
// setting Flattrade credentials, and sending WebSocket data when either ID changes.
// Modify the watcher for defaultCallSecurityId and defaultPutSecurityId
watch(
  [() => defaultCallSecurityId.value, () => defaultPutSecurityId.value],
  ([newCallId, newPutId], [oldCallId, oldPutId]) => {
    if (newCallId !== oldCallId || newPutId !== oldPutId) {
      debouncedUpdateSubscriptions()

      // Reset LTP values when subscribing to new symbols
      if (newCallId !== oldCallId) {
        latestCallLTP.value = 'N/A'
      }
      if (newPutId !== oldPutId) {
        latestPutLTP.value = 'N/A'
      }

      if (selectedBroker.value?.brokerName === 'Flattrade') {
        setFlattradeCredentials()
      }
      if (selectedBroker.value?.brokerName === 'Shoonya') {
        setShoonyaCredentials()
      }
    }
  },
  { deep: true }
)
// Modify the watcher for selectedMasterSymbol
watch(selectedMasterSymbol, (newValue, oldValue) => {
  const exchange = exchangeForSymbol(newValue)
  if (exchange && exchange !== selectedExchange.value) selectedExchange.value = exchange
  saveUserChoice()
  updateAvailableQuantities()
  updateSelectedQuantity()

  updateSymbolData(newValue)

  setDefaultExpiry()

  // Force re-synchronization of strikes
  synchronizeCallStrikes()
  synchronizePutStrikes()

  // Update subscriptions
  debouncedUpdateSubscriptions()
})

// Watch productTypes to set the default selectedProductType
watch(
  productTypes,
  (newProductTypes) => {
    if (newProductTypes.length > 0) {
      // Only set default if there's no existing value
      if (!selectedProductType.value) {
        const savedProductType = getInitialProductType()
        if (savedProductType) {
          selectedProductType.value = savedProductType
        } else {
          selectedProductType.value = getProductTypeValue(newProductTypes[1]) // Default to 'Margin' or 'M'
        }
      }
    }
  },
  { immediate: true }
)
export const getInitialProductType = () => {
  const savedProductType = localStorage.getItem('selectedProductType')
  if (savedProductType) {
    return savedProductType
  }
  // If no saved value, return null and let the watcher set the default
  return null
}
watch(selectedProductType, (newValue) => {
  localStorage.setItem('selectedProductType', newValue)
})
// The exchange follows the selected master symbol
watch(selectedExchange, () => {
  saveUserChoice()
  updateAvailableQuantities()
})
watch(selectedOrderType, (newValue, oldValue) => {
  previousOrderType.value = oldValue
})
// Watcher to update localStorage when enableHotKeys changes
watch(enableHotKeys, (newValue) => {
  localStorage.setItem('EnableHotKeys', newValue.toString())
})
// Modify the existing watcher for positionLTPs
watch(
  positionLTPs,
  (newLTPs, oldLTPs) => {
    Object.entries(newLTPs).forEach(([tsym, ltp]) => {
      if (ltp !== oldLTPs[tsym]) {
        // console.log(`LTP changed for ${tsym}: ${oldLTPs[tsym]} -> ${ltp}`);
        const position = [...flatTradePositionBook.value, ...shoonyaPositionBook.value].find(
          (p) => (p.tsym || p.tradingSymbol) === tsym
        )
        if (position) {
          // console.log(`Found position for ${tsym}:`, position);
          // Check stoplosses and targets immediately when LTP changes
          checkStoplossesAndTargets()
        }
      }
    })
  },
  { deep: true }
)
watch(selectedExpiry, (newExpiry) => {
  updateStrikesForExpiry(newExpiry, true)
})
// Watch for changes to showOHLCValues and save to localStorage
watch(showOHLCValues, (newValue) => {
  localStorage.setItem('showOHLCValues', JSON.stringify(newValue))
})
watch(showStrikeDetails, (newValue) => {
  localStorage.setItem('showStrikeDetails', JSON.stringify(newValue))
})
// Watch for changes and update localStorage
watch(
  [masterOpenPrice, masterHighPrice, masterLowPrice, masterClosePrice],
  ([open, high, low, close]) => {
    localStorage.setItem('masterOpenPrice', open)
    localStorage.setItem('masterHighPrice', high)
    localStorage.setItem('masterLowPrice', low)
    localStorage.setItem('masterClosePrice', close)
  }
)

watch([callOpenPrice, callHighPrice, callLowPrice, callClosePrice], ([open, high, low, close]) => {
  localStorage.setItem('callOpenPrice', open)
  localStorage.setItem('callHighPrice', high)
  localStorage.setItem('callLowPrice', low)
  localStorage.setItem('callClosePrice', close)
})

watch([putOpenPrice, putHighPrice, putLowPrice, putClosePrice], ([open, high, low, close]) => {
  localStorage.setItem('putOpenPrice', open)
  localStorage.setItem('putHighPrice', high)
  localStorage.setItem('putLowPrice', low)
  localStorage.setItem('putClosePrice', close)
})
// Add this in your component's setup or mounted hook
watch(
  [
    selectedMasterSymbol,
    masterLowPrice,
    masterHighPrice,
    niftyPrice,
    bankNiftyPrice,
    finniftyPrice,
    midcpniftyPrice,
    sensexPrice,
    bankexPrice
  ],
  () => {
    // console.log('Master Symbol:', selectedMasterSymbol.value);
    // console.log('Low:', masterLowPrice.value);
    // console.log('High:', masterHighPrice.value);
    // console.log('LTP:', getMasterSymbolPrice());
    // console.log('Range Width:', ltpRangeWidth.value);
    // console.log('Marker Position:', ltpMarkerPosition.value);
  }
)
watch(totalRiskTargetToggle, (newValue) => {
  localStorage.setItem('totalRiskTargetToggle', JSON.stringify(newValue))
})

watch(totalRiskTargetType, (newValue) => {
  localStorage.setItem('totalRiskTargetType', newValue)
})

watch(totalRiskAmount, (newValue) => {
  localStorage.setItem('totalRiskAmount', newValue.toString())
})

watch(totalRiskPercentage, (newValue) => {
  localStorage.setItem('totalRiskPercentage', newValue.toString())
})

watch(totalTargetAmount, (newValue) => {
  localStorage.setItem('totalTargetAmount', newValue.toString())
})

watch(totalTargetPercentage, (newValue) => {
  localStorage.setItem('totalTargetPercentage', newValue.toString())
})

watch(closePositionsRisk, (newValue) => {
  localStorage.setItem('closePositionsRisk', JSON.stringify(newValue))
})

watch(closePositionsTarget, (newValue) => {
  localStorage.setItem('closePositionsTarget', JSON.stringify(newValue))
})

watch([totalBuyValue, totalSellValue, availableBalance], async () => {
  await fetchFundLimit()
})

watch(stickyMTM, (newValue) => {
  localStorage.setItem('stickyMTM', JSON.stringify(newValue))
})
// ... (add all other watchers here)
export const handleFormInputMouseScroll = (event, options) => {
  event.preventDefault()
  const direction = event.deltaY < 0 ? 1 : -1

  switch (options.type) {
    case 'quantity':
      const newValue = selectedLots.value + direction
      if (newValue >= 1 && newValue <= maxLots.value) {
        selectedLots.value = newValue
        updateSelectedQuantity()
      }
      break

    case 'strike':
      const strikes = options.strikeType === 'CALL' ? callStrikes.value : putStrikes.value
      const selectedStrike =
        options.strikeType === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value

      const currentIndex = strikes.findIndex(
        (strike) => strike.securityId === selectedStrike.securityId
      )
      const newIndex = currentIndex - direction

      if (newIndex >= 0 && newIndex < strikes.length) {
        if (options.strikeType === 'CALL') {
          selectedCallStrike.value = strikes[newIndex]
        } else {
          selectedPutStrike.value = strikes[newIndex]
        }
        updateTradingSymbol(
          options.strikeType === 'CALL' ? selectedCallStrike.value : selectedPutStrike.value
        )
      }
      break

    case 'stoploss':
      // Use the useLocalStorage ref directly
      const newStoploss = Number(stoplossValue.value) + direction
      if (newStoploss >= 0) {
        stoplossValue.value = newStoploss // This will automatically update localStorage
      }
      break

    case 'target':
      // Use the useLocalStorage ref directly
      const newTarget = Number(targetValue.value) + direction
      if (newTarget >= 0) {
        targetValue.value = newTarget // This will automatically update localStorage
      }
      break

    case 'targetTrail': {
      const newTargetTrail = Number(targetTrailValue.value) + direction
      if (newTargetTrail >= 0) {
        targetTrailValue.value = newTargetTrail
      }
      break
    }
  }
}
