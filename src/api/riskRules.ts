import axios from 'axios'
import { BASE_URL } from '@/stores/globalStore'

const endpoint = `${BASE_URL}/flattrade/risk/rules`
const ruleUrl = (tsym) => `${endpoint}/${encodeURIComponent(tsym)}`
const triggerEndpoint = `${BASE_URL}/flattrade/risk/trigger`

export const fetchRiskRules = async () => (await axios.get(endpoint)).data
export const setLotWise = async (tsym: string, enabled: boolean) =>
  (await axios.put(`${BASE_URL}/flattrade/risk/lot-wise/${encodeURIComponent(tsym)}`, { enabled })).data
export const setBrokerStop = async (tsym: string, enabled: boolean, stopPoints: number) =>
  (await axios.put(`${BASE_URL}/flattrade/risk/broker-stop/${encodeURIComponent(tsym)}`, { enabled, stopPoints })).data
export const editBrokerTriggers = async (tsym: string, trigger: number) =>
  (await axios.patch(`${BASE_URL}/flattrade/risk/broker-stop/${encodeURIComponent(tsym)}`, { trigger })).data
export const createRiskRule = async (tsym, rule) => (await axios.put(ruleUrl(tsym), rule)).data
export const createDefaultRiskRule = async (tsym, settings) => (await axios.post(`${ruleUrl(tsym)}/default`, settings)).data
export const createManualRiskRule = async (tsym, settings) => (await axios.post(`${ruleUrl(tsym)}/manual`, settings)).data
export const patchRiskRule = async (tsym, patch) => (await axios.patch(ruleUrl(tsym), patch)).data
export const deleteRiskRule = async (tsym) => (await axios.delete(ruleUrl(tsym))).data
export const triggerUiRiskRule = async (trigger) => (await axios.post(triggerEndpoint, trigger)).data
