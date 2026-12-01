// @vitest-environment jsdom
import { mount } from '@vue/test-utils'
import { expect, it } from 'vitest'
import PnlComponent from './PnlComponent.vue'

it('keeps all P&L metrics in responsive columns and displays the complete net value', () => {
  const wrapper = mount(PnlComponent, {
    props: {
      totalCapitalPercentage: 3.25,
      totalProfit: 939.25,
      totalNetQty: 0,
      totalTax: 312.8,
      otherTradingCharges: 136,
      totalBrokerage: 0,
      totalTradingCharges: 448.8,
      netPnl: 490.45
    }
  })

  const metrics = wrapper.findAll('section > div')
  expect(metrics).toHaveLength(8)
  expect(metrics.every((metric) =>
    metric.classes().includes('col-12') &&
    metric.classes().includes('col-sm-6') &&
    metric.classes().includes('col-xl-3')
  )).toBe(true)
  expect(wrapper.text()).toContain('Net P&L')
  expect(wrapper.text()).toContain('₹490.45')
})
