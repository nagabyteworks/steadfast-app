import { computed, ref, shallowRef, reactive, watch } from 'vue'
import { useLocalStorage, useSessionStorage } from '@vueuse/core'
import type {
  BrokerAccount,
  BrokerOrder,
  BrokerPosition,
  BrokerRecord,
  BrokerStreamHealth,
  BrokerTrade,
  ReconciliationRecord,
  ReconciliationStatus,
  RiskRule,
  SymbolMarketData,
  SymbolStrike,
  TradingSymbol
} from '@/types/domain'

export const BASE_URL = import.meta.env.VITE_BASE_URL
export const productionAccount = ref<BrokerRecord | null>(null)
export const productionAccountError = ref('')
export const showLTPRangeBar = ref(false)
export const showToast = ref(false)
export const toastMessage = ref('')
export const activeTab = ref('positions')
export const currentTime = ref(Date.now())
export const enableHotKeys = useLocalStorage('EnableHotKeys', true)
export const pendingManualStopGroups = useSessionStorage<Record<string, string>>('PendingManualStopGroups', {})
export const manualStopOrderGroupKey = (broker: string, account: string, orderId: string) =>
  `${broker}:${account}:${orderId}`

// Broker Status
export const tokenStatus = reactive({
  Flattrade: 'unknown',
  Shoonya: 'unknown'
})

export const selectedBroker = ref<BrokerAccount | null>(null)
export const selectedBrokerName = ref('')
export const selectedExchange = ref<string | Record<string, never>>({})
export const selectedMasterSymbol = ref('')
export const selectedQuantity = ref(0)
export const selectedExpiry = ref<string | null>(null)
export const selectedCallStrike = ref<SymbolStrike>({})
export const selectedPutStrike = ref<SymbolStrike>({})
export const callStrikeOffset = ref(localStorage.getItem('callStrikeOffset') || '0')
export const putStrikeOffset = ref(localStorage.getItem('putStrikeOffset') || '0')
export const expiryOffset = ref(localStorage.getItem('expiryOffset') || '0')
export const exchangeSymbols = ref<Record<string, string[] | Record<string, unknown>>>({})
export const callStrikes = ref<SymbolStrike[]>([])
export const putStrikes = ref<SymbolStrike[]>([])
export const expiryDates = ref<string[]>([])
export const synchronizeOnLoad = ref(true)
export const niftyPrice = ref('N/A')
export const bankNiftyPrice = ref('N/A')
export const finniftyPrice = ref('N/A')
export const midcpniftyPrice = ref('N/A')
export const sensexPrice = ref('N/A')
export const bankexPrice = ref('N/A')
export const dataFetched = ref(false)
export const lotsPerSymbol = ref<Record<string, number>>({})
export const flatOrderBook = ref<BrokerOrder[]>([])
export const flatTradeBook = ref<BrokerTrade[]>([])
export const token = ref('')
export const shoonyaOrderBook = ref<BrokerOrder[]>([])
export const shoonyaTradeBook = ref<BrokerTrade[]>([])
export const flatTradePositionBook = ref<BrokerPosition[]>([])
export const flattradePositionsStale = ref(true)
export const flattradePositionsLastUpdatedAt = ref<number | null>(null)
export const shoonyaPositionBook = ref<BrokerPosition[]>([])
export const fundLimits = ref<BrokerRecord>({})
export const quantities = ref({
  NIFTY: { lotSize: 75, maxLots: 10, freezeLimit: 72 },
  BANKNIFTY: { lotSize: 15, maxLots: 10, freezeLimit: 60 },
  FINNIFTY: { lotSize: 25, maxLots: 10, freezeLimit: 72 },
  MIDCPNIFTY: { lotSize: 50, maxLots: 10, freezeLimit: 56 },
  SENSEX: { lotSize: 10, maxLots: 10, freezeLimit: 100 },
  BANKEX: { lotSize: 15, maxLots: 10, freezeLimit: 60 }
})
export const availableQuantities = ref<Array<{ lots: number; quantity: number }>>([])
export const selectedStrike = ref<BrokerRecord>({})
export const selectedProductType = ref(localStorage.getItem('selectedProductType') || '')
export const limitPrice = ref<number | '' | null>(null)
export const modalTransactionType = ref('')
export const modalOptionType = ref('')
export const selectedShoonyaPositionsSet = ref(new Set<string>())
export const selectedFlattradePositionsSet = ref(new Set<string>())
export const positionsInExecution = ref<Record<string, boolean>>({})
export const socket = ref<WebSocket | null>(null)
export const lastMarketDataAt = ref<number | null>(null)
export const brokerStreamHealth = ref<BrokerStreamHealth>({
  authenticated: false,
  connectionState: 'unknown',
  localListener: false,
  lastTickAt: null,
  lastError: null,
  retryAttempt: 0,
  updatedAt: null
})
export const latestCallLTP = ref<string | number>('N/A')
export const latestPutLTP = ref<string | number>('N/A')
export const optionLTPQuotes = ref<Partial<Record<'CALL' | 'PUT', {
  securityId: string; exchange: string; symbol: string; price: number; broker: string; account: string
}>>>({})
export const defaultCallSecurityId = ref<string | null>(null)
export const defaultPutSecurityId = ref<string | null>(null)
export const positionLTPs = ref<Record<string, string | number>>({})
export const positionLTPQuotes = ref<Record<string, {
  exchange: string; price: number; broker: string; account: string
}>>({})
export const positionLTPUpdatedAt = ref<Record<string, number>>({})
// Percentage change versus the previous close, as reported by the broker feed
export const masterPercentChange = ref(null)
export const callPercentChange = ref(null)
export const putPercentChange = ref(null)
export const positionPercentChanges = ref<Record<string, number>>({})
export const positionSecurityIds = ref<Record<string, string>>({})
export const totalRiskType = ref<string | null>(null)
export const totalRiskTypeToggle = ref(false)
export const activeFetchFunction = ref('')
export const masterOpenPrice = ref(localStorage.getItem('masterOpenPrice') || null)
export const masterHighPrice = ref(localStorage.getItem('masterHighPrice') || null)
export const masterLowPrice = ref(localStorage.getItem('masterLowPrice') || null)
export const masterClosePrice = ref(localStorage.getItem('masterClosePrice') || null)
export const callOpenPrice = ref(localStorage.getItem('callOpenPrice') || null)
export const callHighPrice = ref(localStorage.getItem('callHighPrice') || null)
export const callLowPrice = ref(localStorage.getItem('callLowPrice') || null)
export const callClosePrice = ref(localStorage.getItem('callClosePrice') || null)
export const putOpenPrice = ref(localStorage.getItem('putOpenPrice') || null)
export const putHighPrice = ref(localStorage.getItem('putHighPrice') || null)
export const putLowPrice = ref(localStorage.getItem('putLowPrice') || null)
export const putClosePrice = ref(localStorage.getItem('putClosePrice') || null)
export const showOHLCValues = ref(false)
export const showStrikeDetails = ref(false)
export const ltpCallbacks = ref<Record<string, (value: string | number) => void>>({})
export const customStrikePrice = ref('')
export const notificationSound = ref(localStorage.getItem('notificationSound') !== 'false')
export const riskClosingCountdown = ref(30)
export const totalRiskTargetToggle = ref(
  JSON.parse(localStorage.getItem('totalRiskTargetToggle') || 'false')
)
export const totalRiskTargetType = ref(localStorage.getItem('totalRiskTargetType') || 'percentage')
export const totalRiskAmount = ref(Number(localStorage.getItem('totalRiskAmount')) || 1500)
export const totalRiskPercentage = ref(Number(localStorage.getItem('totalRiskPercentage')) || 1.5)
export const totalTargetAmount = ref(Number(localStorage.getItem('totalTargetAmount')) || 3000)
export const totalTargetPercentage = ref(Number(localStorage.getItem('totalTargetPercentage')) || 3)
export const closePositionsRisk = ref(
  JSON.parse(localStorage.getItem('closePositionsRisk') || 'false')
)
export const closePositionsTarget = ref(
  JSON.parse(localStorage.getItem('closePositionsTarget') || 'false')
)

export const stoplossValue = useLocalStorage('stoplossValue', 20)
export const targetValue = useLocalStorage('targetValue', 20)
export const targetTrailValue = useLocalStorage('targetTrailValue', 10)
// Server-side stop-loss/target rules keyed by trading symbol.
export const riskRules = ref<Record<string, RiskRule>>({})
export const reconciliationRequired = ref<Record<string, ReconciliationRecord>>({})
export const riskSyncAvailable = ref(false)
export const reconciliationStatus = ref<ReconciliationStatus | null>(null)

export const symbolData = reactive<Record<TradingSymbol, {
  exchangeCode: string;
  exchangeSecurityId: string;
  expiryDay: number | null;
}>>({
  NIFTY: { exchangeCode: 'NSE', exchangeSecurityId: '26000', expiryDay: 4 }, // Thursday
  BANKNIFTY: { exchangeCode: 'NSE', exchangeSecurityId: '26009', expiryDay: 3 }, // Wednesday
  FINNIFTY: { exchangeCode: 'NSE', exchangeSecurityId: '26037', expiryDay: 2 }, // Tuesday
  MIDCPNIFTY: { exchangeCode: 'NSE', exchangeSecurityId: '26074', expiryDay: 1 }, // Monday
  SENSEX: { exchangeCode: 'BSE', exchangeSecurityId: '1', expiryDay: 5 }, // Friday
  BANKEX: { exchangeCode: 'BSE', exchangeSecurityId: '12', expiryDay: null } // No specific expiry day
})
export const allSymbolsData = reactive<Record<TradingSymbol, SymbolMarketData>>({
  NIFTY: { expiryDates: [], callStrikes: [], putStrikes: [] },
  BANKNIFTY: { expiryDates: [], callStrikes: [], putStrikes: [] },
  FINNIFTY: { expiryDates: [], callStrikes: [], putStrikes: [] },
  MIDCPNIFTY: { expiryDates: [], callStrikes: [], putStrikes: [] },
  SENSEX: { expiryDates: [], callStrikes: [], putStrikes: [] },
  BANKEX: { expiryDates: [], callStrikes: [], putStrikes: [] }
})

export const API_TOKEN = ref('') // Not used right now
export const FLATTRADE_API_KEY = ref('')
export const FLATTRADE_API_SECRET = ref('')
export const FLATTRADE_CLIENT_ID = ref('')
export const FLATTRADE_API_TOKEN = ref('')
export const SHOONYA_API_KEY = ref('')
export const SHOONYA_CLIENT_ID = ref('')
export const SHOONYA_API_TOKEN = ref('')
export const flattradeReqCode = ref('')
export const shoonyaBrokerUserId = ref('')
export const shoonyaBrokerPassword = ref('')
export const shoonyaOneTimePassword = ref('')
export const errorMessage = ref('')
export const statusMessage = ref('')
export const userTriggeredTokenGeneration = ref(false) // Flag to track user-triggered token generation
export const selectedBrokerToDelete = ref<BrokerAccount | null>(null) // Store the broker to be deleted
export const savedStickyMTM = localStorage.getItem('stickyMTM')
export const stickyMTM = ref(savedStickyMTM ? JSON.parse(savedStickyMTM) : false)
export const userId = localStorage.getItem('userId')
export const selectedOrderType = ref('LMT_LTP')
export const currentSubscriptions = ref<{
  masterSymbol: string | null;
  masterSymbolExchangeCode: string | null;
  masterSymbolSecurityId: string | null;
  callOption: string | null;
  putOption: string | null;
  positionSymbols: string[];
}>({
  masterSymbol: null,
  masterSymbolExchangeCode: null,
  masterSymbolSecurityId: null,
  callOption: null,
  putOption: null,
  positionSymbols: []
})
export const supportedBrokers = ['Flattrade', 'Shoonya']
export const MAX_RECONNECT_ATTEMPTS = 5
export const INITIAL_RECONNECT_DELAY = 1000
export const reconnectAttempts = ref(0)
export const reconnectTimeout = ref<ReturnType<typeof setTimeout> | null>(null)
export const wsConnectionState = ref('disconnected')

// Account refresh state shared with the navigation bar; the Trade page registers the handler
export const accountRefreshing = ref(false)
export const accountRefreshedAt = ref<number | null>(null)
export const accountRefreshHandler = shallowRef<(() => void | Promise<void>) | null>(null)

// Persistent notices shown in the navigation notification dropdown
export const systemNotices = ref<string[]>([])

export const notificationHistory = ref<string[]>([])
export const notificationQueue = ref<string[]>([])
export const brokerMessage = computed(() => notificationQueue.value[0] ?? '')
let notificationTimer: ReturnType<typeof setTimeout> | undefined
let notificationShownAt = 0
let queuedNotificationBatch = false
const scheduleNotification = () => {
  clearTimeout(notificationTimer)
  if (!notificationQueue.value.length) {
    queuedNotificationBatch = false
    return
  }
  const duration = queuedNotificationBatch ? 2000 : 5000
  notificationTimer = setTimeout(() => {
    notificationQueue.value = notificationQueue.value.slice(1)
    notificationShownAt = Date.now()
    scheduleNotification()
  }, Math.max(0, duration - (Date.now() - notificationShownAt)))
}
export const dismissNotification = (message: string) => {
  const current = brokerMessage.value === message
  notificationHistory.value = notificationHistory.value.filter(item => item !== message)
  notificationQueue.value = notificationQueue.value.filter(item => item !== message)
  if (current) notificationShownAt = Date.now()
  scheduleNotification()
}
export const clearNotifications = () => {
  notificationHistory.value = []
  notificationQueue.value = []
  scheduleNotification()
}
const showNotification = (message: string) => {
  if (!message) return
  notificationHistory.value = [message, ...notificationHistory.value.filter(item => item !== message)]
  if (!notificationQueue.value.length) notificationShownAt = Date.now()
  if (!notificationQueue.value.includes(message)) notificationQueue.value = [...notificationQueue.value, message]
  if (notificationQueue.value.length > 1) queuedNotificationBatch = true
  scheduleNotification()
}
watch([toastMessage, showToast], ([message, visible]) => {
  if (!message || !visible) return
  showNotification(message)
}, { flush: 'sync' })
watch(() => [...systemNotices.value], (notices, previous) => {
  for (const notice of notices) {
    if (!previous.includes(notice)) showNotification(notice)
  }
}, { flush: 'sync' })
