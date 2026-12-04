// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import VirtualStopLevel from './VirtualStopLevel.vue'
import { stoplossValue, targetValue, targetTrailValue } from '@/stores/globalStore'
import { protectionBusy } from '@/stores/brokerProtection'

const mocks = vi.hoisted(() => ({ saveVirtualStop: vi.fn(), saveVirtualTarget: vi.fn(), saveVirtualTrailing: vi.fn() }))
vi.mock('@/composables/useLotPositions', () => mocks)

const lot = { symbol: 'NIFTYCE', lotId: 'L1', side: 'BUY' as const,
  entryAveragePrice: 100, virtualStopLoss: null as number | null }

afterEach(() => {
  mocks.saveVirtualStop.mockReset()
  mocks.saveVirtualTarget.mockReset()
  mocks.saveVirtualTrailing.mockReset()
  stoplossValue.value = 20
  targetValue.value = 20
  targetTrailValue.value = 10
  protectionBusy.value = new Set()
})

it('shows an inactive LTP-based SL and activates it only on adjustment', async () => {
  stoplossValue.value = 10
  const wrapper = mount(VirtualStopLevel, { props: { lot, ltp: 120 } })
  expect(wrapper.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('110.00')
  expect(wrapper.text()).not.toContain('Not active')
  expect(mocks.saveVirtualStop).not.toHaveBeenCalled()
  await wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').trigger('click')
  expect(mocks.saveVirtualStop).toHaveBeenCalledWith(lot, 111)
})

it('enables target trailing using the displayed target and removes it without clearing the target', async () => {
  const wrapper = mount(VirtualStopLevel, { props: { lot, ltp: 120, level: 'target' } })
  expect(wrapper.text()).not.toContain('Not active')
  await wrapper.get('[aria-label="Enable target trailing"]').trigger('click')
  expect(mocks.saveVirtualTrailing).toHaveBeenCalledWith(lot, 10, 140)
  const active = { ...lot, virtualTarget: 140, virtualTargetTrailStep: 10 }
  await wrapper.setProps({ lot: active })
  expect(wrapper.get('.risk-number').classes()).toContain('trailing')
  expect(wrapper.get('[aria-label="Enable target trailing"]').attributes('aria-pressed')).toBe('true')
  await wrapper.get('[aria-label="Disable target trailing"]').trigger('click')
  expect(mocks.saveVirtualTrailing).toHaveBeenLastCalledWith(active, null)
})

it('adjusts or removes the independent virtual SL without editing it', async () => {
  const current = { ...lot, virtualStopLoss: 90 }
  const wrapper = mount(VirtualStopLevel, { props: { lot: current } })
  expect(wrapper.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('90.00')
  expect(wrapper.find('input').exists()).toBe(true)
  await wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').trigger('click')
  await wrapper.get('[aria-label="Decrease virtual SL by Rs 1"]').trigger('click')
  await wrapper.get('[aria-label="Delete virtual SL"]').trigger('click')
  expect(mocks.saveVirtualStop.mock.calls).toEqual([[current, 91], [current, 89], [current, null]])
})

it('clamps a nonpositive suggested SL to 0.05', async () => {
  stoplossValue.value = 150
  const wrapper = mount(VirtualStopLevel, { props: { lot, ltp: 100 } })
  expect(wrapper.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('0.05')
  await wrapper.get('[aria-label="Decrease virtual SL by Rs 1"]').trigger('click')
  expect(mocks.saveVirtualStop).toHaveBeenCalledWith(lot, 0.05)
})

it('uses inverse LTP-based levels for shorts and saves target independently', async () => {
  stoplossValue.value = 10
  targetValue.value = 20
  const short = { ...lot, side: 'SELL' as const }
  const sl = mount(VirtualStopLevel, { props: { lot: short, ltp: 100 } })
  const target = mount(VirtualStopLevel, { props: { lot: short, ltp: 100, level: 'target' } })
  expect(sl.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('110.00')
  expect(target.get('[aria-label="Edit virtual target"]').attributes('value')).toBe('80.00')
  await target.get('[aria-label="Decrease virtual target by Rs 1"]').trigger('click')
  expect(mocks.saveVirtualTarget).toHaveBeenCalledWith(short, 79)
})

it('does not activate a suggested level without valid LTP', async () => {
  const wrapper = mount(VirtualStopLevel, { props: { lot } })
  expect(wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').attributes('disabled')).toBeDefined()
  expect(mocks.saveVirtualStop).not.toHaveBeenCalled()
})
