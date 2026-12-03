// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import BrokerComponent from './BrokerComponent.vue'

it('distinguishes estimated used premium from broker-reported margin', async () => {
  const wrapper = mount(BrokerComponent, {
    props: { availableBrokers: [], availableBalance: 10000, usedAmount: 1500, usedAmountIsEstimated: true, projectedAvailable: 10050 }
  })

  expect(wrapper.text()).toContain('Used (est.)')
  expect(wrapper.text()).toContain('Available (est.)')
  expect(wrapper.find('[title*="short-position margin"]').exists()).toBe(true)

  await wrapper.setProps({ usedAmount: 200, usedAmountIsEstimated: false })
  expect(wrapper.text()).not.toContain('Used (est.)')
  expect(wrapper.find('[title="Broker-reported margin used"]').exists()).toBe(true)
})
