// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import VirtualStopLevel from './VirtualStopLevel.vue'
import { showToast, stoplossValue, toastMessage } from '@/stores/globalStore'
import { protectionBusy } from '@/stores/brokerProtection'

const mocks = vi.hoisted(() => ({ saveVirtualStop: vi.fn() }))
vi.mock('@/composables/useLotPositions', () => mocks)

const lot = { symbol: 'NIFTYCE', lotId: 'L1', side: 'BUY' as const,
  entryAveragePrice: 100, virtualStopLoss: null as number | null }

afterEach(() => {
  mocks.saveVirtualStop.mockReset()
  stoplossValue.value = 20
  showToast.value = false
  toastMessage.value = ''
  protectionBusy.value = new Set()
})

it('sets the initial virtual SL from entry and configured points', async () => {
  stoplossValue.value = 10
  const wrapper = mount(VirtualStopLevel, { props: { lot } })
  await wrapper.find('button').trigger('click')
  expect(mocks.saveVirtualStop).toHaveBeenCalledWith(lot, 90)
})

it('adjusts or removes the independent virtual SL without editing it', async () => {
  const current = { ...lot, virtualStopLoss: 90 }
  const wrapper = mount(VirtualStopLevel, { props: { lot: current } })
  expect(wrapper.text()).toContain('90.00')
  expect(wrapper.find('input').exists()).toBe(false)
  await wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').trigger('click')
  await wrapper.get('[aria-label="Decrease virtual SL by Rs 1"]').trigger('click')
  await wrapper.get('[aria-label="Delete virtual SL"]').trigger('click')
  expect(mocks.saveVirtualStop.mock.calls).toEqual([[current, 91], [current, 89], [current, null]])
})

it('rejects an initial price that would be nonpositive', async () => {
  stoplossValue.value = 150
  const wrapper = mount(VirtualStopLevel, { props: { lot } })
  await wrapper.find('button').trigger('click')
  expect(mocks.saveVirtualStop).not.toHaveBeenCalled()
  expect(showToast.value).toBe(true)
})
