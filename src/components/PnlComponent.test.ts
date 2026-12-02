// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import PnlComponent from './PnlComponent.vue'

it('shows non-duplicated P&L metrics in a single desktop row', () => {
  const wrapper = mount(PnlComponent, {
    props: {
      totalCapitalPercentage: 3.25,
      totalBuyValue: 15000,
      totalSellValue: 15939.25,
      totalNetQty: 0,
      totalTax: 312.8,
      otherTradingCharges: 136,
    }
  })

  const metrics = wrapper.findAll('section > div')
  expect(metrics).toHaveLength(6)
  expect(metrics.every((metric) =>
    metric.classes().includes('col-6') &&
    metric.classes().includes('col-md-4') &&
    metric.classes().includes('col-xl-2')
  )).toBe(true)
  expect(wrapper.text()).toContain('Total Buy Value')
  expect(wrapper.text()).toContain('Total Sell Value')
  expect(wrapper.text()).not.toContain('Gross P&L')
  expect(wrapper.text()).not.toContain('Total Charges')
  expect(wrapper.text()).not.toContain('Brokerage')
  expect(wrapper.text()).not.toContain('Net P&L')
})
