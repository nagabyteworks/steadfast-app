import { afterEach, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'
import axios from 'axios'
import { flatOrderBook, showToast, toastMessage } from '@/stores/globalStore'
import { protectionBusy } from '@/stores/brokerProtection'
import { modifyPendingOrder, pendingOrderChanges } from './usePendingOrderEdits'

vi.mock('axios', () => ({ default: { patch: vi.fn() } }))
vi.mock('@/composables/usePositionManagement', () => ({ updateOrdersAndPositions: vi.fn() }))
vi.mock('@/composables/useRiskManagement', () => ({ syncRiskRules: vi.fn() }))
vi.mock('@/composables/useLotPositions', () => ({ refreshBrokerLots: vi.fn() }))
vi.mock('@/api/requestError', () => ({ logRequestError: vi.fn() }))

const order = { norenordno: 'manual', tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'S',
  token: '123', ret: 'DAY', prctyp: 'SL-LMT', qty: '150', prc: '89', trgprc: '90', fillshares: '0', status: 'TRIGGER_PENDING' }

afterEach(() => {
  vi.clearAllMocks()
  flatOrderBook.value = []
  pendingOrderChanges.value = {}
  protectionBusy.value = new Set()
  showToast.value = false
  toastMessage.value = ''
})

it('sends the exact order snapshot and holds pending state until fresh terms match', async () => {
  vi.mocked(axios.patch).mockResolvedValue({ data: { awaitingConfirmation: true } })
  expect(await modifyPendingOrder(order, { trigger: 95 })).toBe(true)
  expect(axios.patch).toHaveBeenCalledWith(expect.stringContaining('/flattrade/orders/manual'), {
    trigger: 95, expected: {
      tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'S', token: '123', prctyp: 'SL-LMT',
      qty: 150, prc: 89, fillshares: 0, trgprc: 90
    }
  })
  expect(pendingOrderChanges.value.manual.trgprc).toBe(95)
  flatOrderBook.value = [{ ...order, status: 'MODIFY_PENDING', trgprc: '95', prc: '94' }]
  await nextTick()
  expect(pendingOrderChanges.value.manual).toBeDefined()
  flatOrderBook.value = [{ ...order, trgprc: '95', prc: '94' }]
  await nextTick()
  expect(pendingOrderChanges.value.manual).toBeUndefined()
  expect(protectionBusy.value.size).toBe(0)
})

it('keeps uncertain modifications disabled and surfaces the broker warning', async () => {
  vi.mocked(axios.patch).mockRejectedValue({ response: { data: { uncertain: true, message: 'Check broker before retrying' } } })
  expect(await modifyPendingOrder(order, { trigger: 95 })).toBe(false)
  expect(pendingOrderChanges.value.manual).toBeDefined()
  expect(toastMessage.value).toBe('Check broker before retrying')
  expect(showToast.value).toBe(true)
  expect(protectionBusy.value.size).toBe(0)
})

it('treats a lost API response as uncertain and blocks another edit', async () => {
  vi.mocked(axios.patch).mockRejectedValue(new Error('Network error'))
  expect(await modifyPendingOrder(order, { trigger: 95 })).toBe(false)
  expect(pendingOrderChanges.value.manual).toBeDefined()
  expect(toastMessage.value).toContain('uncertain')
})

it('reports a definite rejection without retaining a false modification claim', async () => {
  vi.mocked(axios.patch).mockRejectedValue({ response: { data: { uncertain: false, message: 'Broker rejected modification' } } })
  expect(await modifyPendingOrder(order, { price: 88.5, quantity: 75 })).toBe(false)
  expect(pendingOrderChanges.value.manual).toBeUndefined()
  expect(toastMessage.value).toBe('Broker rejected modification')
})
