import axios from 'axios'
import { BASE_URL } from '@/stores/globalStore'

const endpoint = `${BASE_URL}/flattrade/lots`

export const fetchLots = async (symbol = null) => (
  await axios.get(endpoint, { params: symbol ? { symbol } : undefined })
).data

export const syncLots = async () => (await axios.post(`${endpoint}/sync`)).data
export const updateLotProtection = async (lotId, patch) =>
  (await axios.patch(`${endpoint}/${encodeURIComponent(lotId)}/protection`, patch)).data
export const updateVirtualStop = async (lotId: string, value: number | null, orderId?: string) =>
  (await axios.patch(`${endpoint}/${encodeURIComponent(lotId)}/virtual-stop`, { value, ...(orderId && { orderId }) })).data
export const updateVirtualTarget = async (lotId: string, value: number | null) =>
  (await axios.patch(`${endpoint}/${encodeURIComponent(lotId)}/virtual-target`, { value })).data
export const updateVirtualTrailing = async (lotId: string, value: number | null, target?: number, orderId?: string) =>
  (await axios.patch(`${endpoint}/${encodeURIComponent(lotId)}/virtual-trailing`, { value, target, ...(orderId && { orderId }) })).data
export const linkLotBrokerStop = async (lotId: string, orderId: string) =>
  (await axios.patch(`${endpoint}/${encodeURIComponent(lotId)}/broker-stop`, { orderId })).data
export const placeLotBrokerStop = async (lotId: string, trigger: number) =>
  (await axios.post(`${endpoint}/${encodeURIComponent(lotId)}/broker-stop`, { trigger })).data
export const cancelLotBrokerStop = async (lotId: string) =>
  (await axios.delete(`${endpoint}/${encodeURIComponent(lotId)}/broker-stop`)).data
export const exitLot = async (lotId, ltp, lots?: number) =>
  (await axios.post(`${endpoint}/${encodeURIComponent(lotId)}/exit`, {
    ...(ltp ? { ltp } : {}), ...(lots == null ? {} : { lots })
  })).data
export const exitLots = async (payload: {
  symbol: string; exchange?: string; productType?: string; ltp?: number | null
} & ({ lots: number } | { all: true })) => (await axios.post(`${endpoint}/exit`, payload)).data
