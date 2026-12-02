import { ref } from 'vue'
import { riskRules } from './globalStore'

export interface BrokerStop {
  symbol: string
  lotId: string | null
  groupId?: string | null
  kind?: 'emergency_exit'
  trigger: number | null
  target: number | null
  step: number | null
  state: string
  message?: string | null
  orderId: string | null
}

// Server snapshot only; neither an edit request nor an armed virtual rule confirms a broker order.
export const brokerStops = ref<BrokerStop[]>([])
export const lotWiseSymbols = ref(new Set<string>())
export const brokerStopsDisabledSymbols = ref(new Set<string>())
export const brokerStopEnabled = (symbol: string) => !brokerStopsDisabledSymbols.value.has(symbol)
export const protectionBusy = ref(new Set<string>())
export const stopsFor = (symbol: string) => brokerStops.value.filter(stop => stop.symbol === symbol)
export const stopFor = (symbol: string, lotId: string | null = null) =>
  brokerStops.value.find(stop => stop.symbol === symbol && stop.lotId === lotId)
export const stopForGroup = (symbol: string, groupId: string) =>
  brokerStops.value.find(stop => stop.symbol === symbol && stop.groupId === groupId)
export const ownsParent = (symbol: string) =>
  !!stopFor(symbol)
export const requiresManagedExit = (symbol: string) =>
  lotWiseSymbols.value.has(symbol) || stopsFor(symbol).length > 0 || hasTrailingRule(symbol)
const hasTrailingRule = (symbol: string) => riskRules.value[symbol]?.status === 'armed' &&
  riskRules.value[symbol]?.mode === 'target_trail'
export const ownsLot = (symbol: string, lotId: string) => !!(stopFor(symbol) || stopFor(symbol, lotId))
