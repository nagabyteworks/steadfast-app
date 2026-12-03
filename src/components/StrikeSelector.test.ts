// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import StrikeSelector from './StrikeSelector.vue'

const strikes = [100, 150, 200].map(price => ({
  securityId: String(price), strikePrice: price, tradingSymbol: `TEST${price}`
}))

it.each(['Call', 'Put'] as const)('steps to adjacent %s strikes and disables endpoints', async label => {
  const wrapper = mount(StrikeSelector, { props: { label, strikes, modelValue: strikes[1] } })
  await wrapper.get(`[aria-label="Decrease ${label} strike"]`).trigger('click')
  expect(wrapper.emitted('update:modelValue')?.[0]).toEqual([strikes[0]])
  expect(wrapper.emitted('change')?.[0]).toEqual([strikes[0]])
  await wrapper.setProps({ modelValue: strikes[0] })
  expect(wrapper.get(`[aria-label="Decrease ${label} strike"]`).attributes('disabled')).toBeDefined()
  await wrapper.get(`[aria-label="Increase ${label} strike"]`).trigger('click')
  expect(wrapper.emitted('change')?.[1]).toEqual([strikes[1]])
  await wrapper.setProps({ modelValue: strikes[2] })
  expect(wrapper.get(`[aria-label="Increase ${label} strike"]`).attributes('disabled')).toBeDefined()
})

it('preserves dropdown and wheel selection and disables stepping without a selected strike', async () => {
  const wrapper = mount(StrikeSelector, { props: { label: 'Call', strikes, modelValue: {} } })
  expect(wrapper.get('[aria-label="Decrease Call strike"]').attributes('disabled')).toBeDefined()
  expect(wrapper.get('[aria-label="Increase Call strike"]').attributes('disabled')).toBeDefined()
  const select = wrapper.get('select')
  ;(select.element as HTMLSelectElement).selectedIndex = 2
  await select.trigger('change')
  expect(wrapper.emitted('change')?.[0]).toEqual([strikes[2]])
  await select.trigger('wheel', { deltaY: 1 })
  expect(wrapper.emitted('wheel')).toHaveLength(1)
})
