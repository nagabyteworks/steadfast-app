import { beforeEach, expect, it, vi } from 'vitest'
import axios from 'axios'
import { changeBrokerLevel, changeBrokerStop, changeLotTrailing, changeLotWise, changePositionTrailing } from './useBrokerProtection'
import { brokerLots } from './useLotPositions'
import { brokerStops, brokerStopsDisabledSymbols, lotWiseSymbols, protectionBusy } from '@/stores/brokerProtection'
import {
  enableTargetTrail, riskRules, riskSyncAvailable, selectedBroker, stoplossValue, targetTrailValue,
  targetValue, toastMessage, useUiTriggers,
} from '@/stores/globalStore'

const symbol = 'NIFTY/CE'
const lot = { lotId: 'entry/A', symbol, side: 'short', entryAveragePrice: 100, remainingQuantity: 50, status: 'OPEN', target: 85 }
const stop = { symbol, lotId: lot.lotId, step: 5, trigger: 110, target: 85, state: 'armed', orderId: '34' }
const rule = { tsym: symbol, status: 'armed', mode: 'static', rev: 7, entry: 100, side: 'short', slPrice: 109, targetPrice: 86 }
let snapshot
beforeEach(() => {
  vi.restoreAllMocks()
  selectedBroker.value = { brokerName: 'Flattrade' }
  brokerStops.value = []
  brokerStopsDisabledSymbols.value.clear()
  brokerLots.value = [lot]
  riskRules.value = {}
  lotWiseSymbols.value.clear()
  riskSyncAvailable.value = true
  useUiTriggers.value = false
  enableTargetTrail.value = false
  stoplossValue.value = 10
  targetValue.value = 20
  targetTrailValue.value = 5
  snapshot = { rules: [], brokerStops: [], lotWiseSymbols: [] }
  vi.spyOn(axios, 'get').mockImplementation(async url => ({
    data: url.endsWith('/risk/rules') ? snapshot : { lots: [lot] },
  }))
})

it('changes the independent SL-LMT preference without changing target trailing and edits all triggers through its own endpoint', async () => {
  const put = vi.spyOn(axios, 'put').mockResolvedValue({ data: { confirmed: false } })
  const patch = vi.spyOn(axios, 'patch').mockResolvedValue({ data: { confirmed: false } })
  snapshot.brokerStopsDisabledSymbols = [symbol]
  await changeBrokerStop(symbol)
  expect(put).toHaveBeenLastCalledWith(expect.stringMatching(/\/broker-stop\/NIFTY%2FCE$/), { enabled: false, stopPoints: 10 })
  expect(brokerStopsDisabledSymbols.value.has(symbol)).toBe(true)
  snapshot.brokerStopsDisabledSymbols = []
  await changeBrokerStop(symbol)
  expect(put).toHaveBeenLastCalledWith(expect.stringMatching(/\/broker-stop\/NIFTY%2FCE$/), { enabled: true, stopPoints: 10 })
  expect(enableTargetTrail.value).toBe(false)
  await changeBrokerLevel(symbol, null, 'trigger', 105)
  expect(patch).toHaveBeenLastCalledWith(expect.stringMatching(/\/broker-stop\/NIFTY%2FCE$/), { trigger: 105 })
  expect(brokerStops.value).toEqual([])
})

it('waits for the rules snapshot before changing mode; refreshes after a server conflict', async () => {
  let accept: () => void
  const put = vi.spyOn(axios, 'put').mockImplementationOnce(() => new Promise(resolve => {
    accept = () => resolve({ data: { enabled: true } })
  }))
  const pending = changeLotWise(symbol)
  expect(put).toHaveBeenCalledWith(expect.stringMatching(/\/lot-wise\/NIFTY%2FCE$/), { enabled: true })
  expect(lotWiseSymbols.value.has(symbol)).toBe(false)
  expect(protectionBusy.value.has(symbol)).toBe(true)
  snapshot.lotWiseSymbols = [symbol]
  accept()
  await pending
  expect(lotWiseSymbols.value.has(symbol)).toBe(true)
  expect(axios.get).toHaveBeenCalledWith(expect.stringMatching(/\/lots$/), expect.anything())

  put.mockRejectedValueOnce({ response: { data: { message: 'Cancellation pending' } } })
  await changeLotWise(symbol)
  expect(toastMessage.value).toBe('Cancellation pending')
  expect(lotWiseSymbols.value.has(symbol)).toBe(true)
})

it('creates reconciled levels or patches the existing rule without changing global entry defaults', async () => {
  const post = vi.spyOn(axios, 'post').mockResolvedValue({ data: {} })
  const patch = vi.spyOn(axios, 'patch').mockResolvedValue({ data: {} })
  await changePositionTrailing(symbol)
  expect(post).toHaveBeenCalledWith(expect.stringMatching(/\/rules\/NIFTY%2FCE\/default$/), {
    stopPoints: 10, targetPoints: 20, targetTrailing: true, trailingStop: false, trailPoints: 5, monitor: 'server',
  })
  riskRules.value = { [symbol]: rule }
  await changePositionTrailing(symbol)
  expect(patch).toHaveBeenLastCalledWith(expect.stringMatching(/\/rules\/NIFTY%2FCE$/), {
    mode: 'target_trail', trailPoints: 5, monitor: 'server', rev: 7,
  })
  expect(enableTargetTrail.value).toBe(false)
  expect(brokerStops.value).toEqual([])
})

it('configures and disables an independent short lot using its own confirmed target', async () => {
  const patch = vi.spyOn(axios, 'patch').mockResolvedValue({ data: {} })
  lotWiseSymbols.value.add(symbol)
  snapshot = { ...snapshot, lotWiseSymbols: [symbol], brokerStops: [stop] }
  await changeLotTrailing(lot)
  expect(patch).toHaveBeenLastCalledWith(expect.stringMatching(/\/lots\/entry%2FA\/protection$/), {
    targetTrailing: true, stopLoss: 110, target: 85, trailPoints: 5, monitor: 'server',
  })
  expect(brokerStops.value).toEqual([stop])
  await changeLotTrailing(lot)
  expect(patch).toHaveBeenLastCalledWith(expect.stringMatching(/\/lots\/entry%2FA\/protection$/), {
    targetTrailing: false, monitor: 'server',
  })
})

it('fills only missing scopes on a mixed parent and preserves a rejected lot error', async () => {
  lotWiseSymbols.value.add(symbol)
  brokerStops.value = [stop]
  vi.mocked(axios.get).mockImplementation(async url => ({
    data: url.endsWith('/risk/rules') ? snapshot : { lots: [lot, { ...lot, lotId: 'other' }] },
  }))
  const patch = vi.spyOn(axios, 'patch').mockRejectedValue({ response: { data: { message: 'Lot identity not verified' } } })
  await changePositionTrailing(symbol)
  expect(patch).toHaveBeenCalledTimes(1)
  expect(patch).toHaveBeenCalledWith(expect.stringMatching(/\/lots\/other\/protection$/), expect.objectContaining({ targetTrailing: true }))
  expect(toastMessage.value).toMatch(/0\/1.*Lot identity not verified/)
})

it('toggles all lot broker stops without replacing the separate symbol rule', async () => {
  lotWiseSymbols.value.add(symbol)
  riskRules.value = { [symbol]: rule }
  snapshot = { ...snapshot, rules: [rule], lotWiseSymbols: [symbol] }
  const patch = vi.spyOn(axios, 'patch').mockResolvedValue({ data: {} })
  await changePositionTrailing(symbol)
  expect(patch).toHaveBeenLastCalledWith(expect.stringMatching(/\/lots\/entry%2FA\/protection$/),
    expect.objectContaining({ targetTrailing: true }))
  expect(patch).not.toHaveBeenCalledWith(expect.stringMatching(/\/risk\/rules\//), expect.anything())

  brokerStops.value = [stop]
  snapshot.brokerStops = [stop]
  await changePositionTrailing(symbol)
  expect(patch).toHaveBeenLastCalledWith(expect.stringMatching(/\/lots\/entry%2FA\/protection$/),
    { targetTrailing: false, monitor: 'server' })
  expect(riskRules.value[symbol]).toMatchObject(rule)
})

it('edits only the requested broker level and does not display the requested level before confirmation', async () => {
  brokerStops.value = [stop]
  snapshot = { ...snapshot, brokerStops: [stop], lotWiseSymbols: [symbol] }
  const patch = vi.spyOn(axios, 'patch').mockResolvedValue({ data: { accepted: true } })
  await changeBrokerLevel(symbol, lot.lotId, 'trigger', 105)
  expect(patch).toHaveBeenCalledWith(expect.stringMatching(/\/entry%2FA\/protection$/), { stopLoss: 105 })
  expect(brokerStops.value[0].trigger).toBe(110)
})
