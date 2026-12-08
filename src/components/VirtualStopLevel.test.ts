// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { nextTick } from 'vue'
import VirtualStopLevel from './VirtualStopLevel.vue'
import { stoplossValue, targetValue, targetTrailValue } from '@/stores/globalStore'
import { protectionBusy } from '@/stores/brokerProtection'

const mocks = vi.hoisted(() => ({ saveVirtualStop: vi.fn(), saveVirtualTarget: vi.fn(), saveVirtualTrailing: vi.fn() }))
vi.mock('@/composables/useLotPositions', async importOriginal => ({
  ...await importOriginal<typeof import('@/composables/useLotPositions')>(), ...mocks
}))

const lot = { symbol: 'NIFTYCE', lotId: 'L1', side: 'BUY' as const,
  entryAveragePrice: 100, virtualStopLoss: null as number | null }

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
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
  await vi.advanceTimersByTimeAsync(300)
  expect(mocks.saveVirtualStop).toHaveBeenCalledWith(lot, 111)
})

it('toggles target trailing off and on with T while keeping the target', async () => {
  const wrapper = mount(VirtualStopLevel, { props: { lot, ltp: 120, level: 'target' } })
  expect(wrapper.text()).not.toContain('Not active')
  await wrapper.get('[aria-label="Enable target trailing"]').trigger('click')
  expect(mocks.saveVirtualTrailing).toHaveBeenCalledWith(lot, 10, 140)
  const active = { ...lot, virtualTarget: 140, virtualTargetTrailStep: 10 }
  await wrapper.setProps({ lot: active })
  expect(wrapper.get('.risk-number').classes()).toContain('trailing')
  const toggle = wrapper.get('[aria-label="Disable target trailing"]')
  expect(toggle.text()).toBe('T')
  expect(toggle.attributes('aria-pressed')).toBe('true')
  targetTrailValue.value = 0
  await toggle.trigger('click')
  expect(mocks.saveVirtualTrailing).toHaveBeenLastCalledWith(active, null)
  const paused = { ...active, virtualTargetTrailStep: null }
  await wrapper.setProps({ lot: paused })
  expect(wrapper.get('input').element.value).toBe('140.00')
  targetTrailValue.value = 5
  await nextTick()
  await wrapper.get('[aria-label="Enable target trailing"]').trigger('click')
  expect(mocks.saveVirtualTrailing).toHaveBeenLastCalledWith(paused, 5, 140)
  expect(mocks.saveVirtualTarget).not.toHaveBeenCalled()
})

it.each([10, null])('deletes the target with trailing step %s without a delayed edit restoring it', async step => {
  const current = { ...lot, virtualTarget: 140, virtualTargetTrailStep: step }
  const wrapper = mount(VirtualStopLevel, { props: { lot: current, level: 'target' } })
  await wrapper.get('[aria-label="Edit virtual target"]').setValue(145)
  await wrapper.get('[aria-label="Delete virtual target"]').trigger('click')
  await vi.advanceTimersByTimeAsync(300)
  expect(mocks.saveVirtualTarget.mock.calls).toEqual([[current, null]])
  expect(mocks.saveVirtualTrailing).not.toHaveBeenCalled()
  await wrapper.setProps({ lot: { ...current, virtualTarget: null, virtualTargetTrailStep: null } })
  expect(wrapper.find('[aria-label="Delete virtual target"]').exists()).toBe(false)
  wrapper.unmount()
})

it('debounces virtual SL adjustments and removes it without a delayed resurrection', async () => {
  const current = { ...lot, virtualStopLoss: 90 }
  const wrapper = mount(VirtualStopLevel, { props: { lot: current } })
  expect(wrapper.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('90.00')
  expect(wrapper.find('input').exists()).toBe(true)
  await wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').trigger('click')
  await vi.advanceTimersByTimeAsync(300)
  await wrapper.get('[aria-label="Decrease virtual SL by Rs 1"]').trigger('click')
  await vi.advanceTimersByTimeAsync(300)
  await wrapper.get('[aria-label="Edit virtual SL"]').setValue(100)
  await wrapper.get('[aria-label="Delete virtual SL"]').trigger('click')
  await vi.advanceTimersByTimeAsync(300)
  expect(mocks.saveVirtualStop.mock.calls).toEqual([[current, 91], [current, 89], [current, null]])
})

it('clamps a nonpositive suggested SL to 0.05', async () => {
  stoplossValue.value = 150
  const wrapper = mount(VirtualStopLevel, { props: { lot, ltp: 100 } })
  expect(wrapper.get('[aria-label="Edit virtual SL"]').attributes('value')).toBe('0.05')
  await wrapper.get('[aria-label="Decrease virtual SL by Rs 1"]').trigger('click')
  await vi.advanceTimersByTimeAsync(300)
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

it('coalesces typed and repeated SL adjustments into the latest value after 300ms', async () => {
  const current = { ...lot, virtualStopLoss: 90 }
  const wrapper = mount(VirtualStopLevel, { props: { lot: current } })
  await wrapper.get('[aria-label="Edit virtual SL"]').setValue(94)
  await wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').trigger('click')
  await wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').trigger('click')
  await vi.advanceTimersByTimeAsync(299)
  expect(mocks.saveVirtualStop).not.toHaveBeenCalled()
  expect(wrapper.get('input').element.value).toBe('96.00')
  await vi.advanceTimersByTimeAsync(1)
  expect(mocks.saveVirtualStop.mock.calls).toEqual([[current, 96]])
  wrapper.unmount()
})

it('shows the requested SL as pending without allowing a second broker modification', () => {
  const current = { ...lot, virtualStopLoss: 90, virtualTrailPendingStop: 95 }
  const wrapper = mount(VirtualStopLevel, { props: { lot: current } })
  expect(wrapper.get('input').element.value).toBe('95.00')
  expect(wrapper.get('[aria-label="SL update awaiting broker confirmation"]').text()).toBe('Pending')
  expect(wrapper.get('[aria-label="Increase virtual SL by Rs 1"]').attributes('disabled')).toBeDefined()
  expect(mocks.saveVirtualStop).not.toHaveBeenCalled()
  wrapper.unmount()
})
