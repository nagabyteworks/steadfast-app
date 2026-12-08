// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import PendingOrderEditor from './PendingOrderEditor.vue'
import OrdersNTradesComponent from './OrdersNTradesComponent.vue'
import { brokerStops, protectionBusy } from '@/stores/brokerProtection'

const mocks = vi.hoisted(() => ({
  modifyPendingOrder: vi.fn(), linkManualGroupStop: vi.fn()
}))
vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))
vi.mock('@/composables/usePendingOrderEdits', async () => {
  const { ref } = await import('vue')
  return {
  ...mocks, pendingOrderChanges: ref({}),
  pendingOrderEditable: order => !!order.norenordno && ['LMT', 'SL-LMT'].includes(order.prctyp) &&
    ['OPEN', 'TRIGGER_PENDING', 'PARTIALLY_FILLED'].includes(order.status)
  }
})

const order = { norenordno: 'manual', tsym: 'NIFTYCE', exch: 'NFO', prd: 'M', trantype: 'S',
  prctyp: 'SL-LMT', token: '123', qty: '150', prc: '89', trgprc: '90', fillshares: '0', status: 'TRIGGER_PENDING' }

beforeEach(() => { vi.useFakeTimers(); mocks.modifyPendingOrder.mockResolvedValue(true) })
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.clearAllMocks()
  brokerStops.value = []
  protectionBusy.value = new Set()
})

it('provides debounced trigger controls for a manual stop without changing virtual SL', async () => {
  const wrapper = mount(PendingOrderEditor, { props: { order, brokerName: 'Flattrade', compact: true, lotId: 'L1' } })
  expect(mocks.linkManualGroupStop).toHaveBeenCalledWith(order, 'L1')
  await wrapper.get('[aria-label="Increase SL-LMT trigger by Rs 1"]').trigger('click')
  await wrapper.get('[aria-label="Increase SL-LMT trigger by Rs 1"]').trigger('click')
  await vi.advanceTimersByTimeAsync(299)
  expect(mocks.modifyPendingOrder).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(mocks.modifyPendingOrder.mock.calls).toEqual([[order, { trigger: 92 }]])
  wrapper.unmount()
})

it('offers one-click SL synchronization instead of trigger editing in the position cell', async () => {
  const wrapper = mount(PendingOrderEditor, {
    props: { order, brokerName: 'Flattrade', compact: true, syncTrigger: 95 }
  })
  expect(wrapper.text()).toContain('90.00')
  expect(wrapper.find('[aria-label="Edit SL-LMT trigger"]').exists()).toBe(false)
  await wrapper.get('[aria-label="Update SL-LMT from SL"]').trigger('click')
  expect(mocks.modifyPendingOrder).toHaveBeenCalledWith(order, { trigger: 95 })
  expect(wrapper.find('[aria-label="Cancel SL-LMT"]').exists()).toBe(true)
  await wrapper.setProps({ order: { ...order, status: 'MODIFY_PENDING' } })
  expect(wrapper.get('[aria-label="Cancel SL-LMT"]').attributes('disabled')).toBeDefined()
  wrapper.unmount()
})

it('edits limit, trigger and total quantity, preserving a manually entered limit', async () => {
  const wrapper = mount(PendingOrderEditor, { props: { order, brokerName: 'Flattrade' } })
  await wrapper.get('[aria-label="Edit pending order manual"]').trigger('click')
  expect(wrapper.get<HTMLInputElement>('[aria-label="Pending order quantity"]').element.value).toBe('150')
  await wrapper.get('[aria-label="Pending order SL trigger"]').setValue(95)
  expect(wrapper.get<HTMLInputElement>('[aria-label="Pending order limit price"]').element.value).toBe('94')
  await wrapper.get('[aria-label="Pending order limit price"]').setValue(93)
  await wrapper.get('[aria-label="Pending order SL trigger"]').setValue(96)
  expect(wrapper.get<HTMLInputElement>('[aria-label="Pending order limit price"]').element.value).toBe('93')
  await wrapper.get('[aria-label="Pending order quantity"]').setValue(75)
  await wrapper.get('form').trigger('submit')
  await vi.advanceTimersByTimeAsync(0)
  expect(mocks.modifyPendingOrder).toHaveBeenCalledWith(order, { quantity: 75, trigger: 96, price: 93 })
  expect(wrapper.find('form').exists()).toBe(false)
  wrapper.unmount()
})

it('locks protected quantity and disables edits during broker modification', async () => {
  brokerStops.value = [{ symbol: 'NIFTYCE', lotId: 'L1', groupId: 'ENTRY', orderId: 'manual',
    trigger: 90, target: 120, step: 10, state: 'armed' }]
  const wrapper = mount(PendingOrderEditor, { props: { order, brokerName: 'Flattrade' } })
  await wrapper.get('[aria-label="Edit pending order manual"]').trigger('click')
  expect(wrapper.get('[aria-label="Pending order quantity"]').attributes('disabled')).toBeDefined()
  expect(wrapper.get('[aria-label="Pending order limit price"]').attributes('disabled')).toBeUndefined()
  await wrapper.setProps({ order: { ...order, status: 'MODIFY_PENDING' } })
  expect(wrapper.get('[aria-label="Pending order limit price"]').attributes('disabled')).toBeDefined()
  wrapper.unmount()
})

it('keeps the original edit snapshot when the broker book changes while the form is open', async () => {
  const wrapper = mount(PendingOrderEditor, { props: { order, brokerName: 'Flattrade' } })
  await wrapper.get('[aria-label="Edit pending order manual"]').trigger('click')
  await wrapper.setProps({ order: { ...order, qty: '75', fillshares: '25' } })
  await wrapper.get('[aria-label="Pending order limit price"]').setValue(88)
  await wrapper.get('form').trigger('submit')
  await vi.advanceTimersByTimeAsync(0)
  expect(mocks.modifyPendingOrder).toHaveBeenCalledWith(order, { quantity: 150, price: 88, trigger: 90 })
  wrapper.unmount()
})

it('shows pending-order editing in desktop and mobile orders views, not on completed trades', () => {
  const wrapper = mount(OrdersNTradesComponent, { props: {
    selectedBroker: { brokerName: 'Flattrade' }, pendingOnly: true,
    combinedOrdersAndTrades: [
      { norenordno: 'manual', order, trade: null },
      { norenordno: 'complete', order: { ...order, norenordno: 'complete', status: 'COMPLETE' }, trade: null }
    ]
  } })
  expect(wrapper.find('.table-responsive').find('[aria-label="Edit pending order manual"]').exists()).toBe(true)
  expect(wrapper.find('.d-md-none').find('[aria-label="Edit pending order manual"]').exists()).toBe(true)
  expect(wrapper.find('[aria-label="Edit pending order complete"]').exists()).toBe(false)
  wrapper.unmount()
})
