// @vitest-environment jsdom
/* global jsdom */
import { mount } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import OrdersNTradesComponent from './OrdersNTradesComponent.vue'


it('colors BUY green and SELL red in desktop and mobile Side cells', () => {
  const wrapper = mount(OrdersNTradesComponent, {
    props: {
      selectedBroker: { brokerName: 'Flattrade' },
      combinedOrdersAndTrades: [{
        norenordno: '1',
        order: { status: 'OPEN', trantype: 'B', norenordno: '1', tsym: 'NIFTYCE' },
        trade: { stat: 'Ok', trantype: 'S', norenordno: '1', tsym: 'NIFTYCE' }
      }]
    }
  })

  expect(wrapper.find('.table-responsive tr td:nth-child(2)').classes()).toContain('text-success')
  expect(wrapper.findAll('.table-responsive tr td:nth-child(2)')[1].classes()).toContain('text-danger')
  const mobileSides = wrapper.findAll('.d-md-none strong').filter((side) =>
    ['BUY', 'SELL'].includes(side.text())
  )
  expect(mobileSides[0].classes()).toContain('text-success')
  expect(mobileSides[1].classes()).toContain('text-danger')
})

it('shows only open and pending orders in the pending-only view', () => {
  const wrapper = mount(OrdersNTradesComponent, {
    props: {
      selectedBroker: { brokerName: 'Flattrade' },
      pendingOnly: true,
      combinedOrdersAndTrades: [
        {
          norenordno: 'open-order',
          order: { status: 'OPEN', trantype: 'B', norenordno: 'open-order', tsym: 'NIFTYCE' },
          trade: { stat: 'Ok', trantype: 'B', norenordno: 'open-order', tsym: 'NIFTYCE' }
        },
        {
          norenordno: 'pending-order',
          order: { status: 'PENDING', trantype: 'S', norenordno: 'pending-order', tsym: 'NIFTYCE' },
          trade: null
        },
        {
          norenordno: 'trigger-pending-order',
          order: { status: 'TRIGGER_PENDING', norenordno: 'trigger-pending-order', tsym: 'NIFTYCE' },
          trade: null
        },
        {
          norenordno: 'partial-order',
          order: { status: 'PARTIALLY FILLED', norenordno: 'partial-order', tsym: 'NIFTYCE' },
          trade: null
        },
        {
          norenordno: 'complete-order',
          order: { status: 'COMPLETE', norenordno: 'complete-order' },
          trade: null
        },
        {
          norenordno: 'rejected-order',
          order: { status: 'REJECTED', norenordno: 'rejected-order' },
          trade: null
        },
        {
          norenordno: 'cancelled-order',
          order: { status: 'CANCELED', norenordno: 'cancelled-order' },
          trade: null
        }
      ]
    }
  })

  const desktopText = wrapper.find('.table-responsive').text()
  expect(desktopText).toContain('open-order')
  expect(desktopText).toContain('pending-order')
  expect(desktopText).toContain('trigger-pending-order')
  expect(desktopText).toContain('partial-order')
  expect(desktopText).not.toContain('complete-order')
  expect(desktopText).not.toContain('rejected-order')
  expect(desktopText).not.toContain('cancelled-order')
  expect(desktopText).not.toContain('Trade')

  const mobileText = wrapper.find('.d-md-none').text()
  expect(mobileText).toContain('open-order')
  expect(mobileText).toContain('pending-order')
  expect(mobileText).toContain('trigger-pending-order')
  expect(mobileText).toContain('partial-order')
  expect(mobileText).not.toContain('complete-order')
  expect(mobileText).not.toContain('rejected-order')
  expect(mobileText).not.toContain('cancelled-order')
  expect(mobileText).not.toContain('Trade')
})

it('shows fill quantity and time, and completed orders whose trades are not yet available', () => {
  const wrapper = mount(OrdersNTradesComponent, {
    props: {
      selectedBroker: { brokerName: 'Flattrade' },
      combinedOrdersAndTrades: [
        { norenordno: '1', order: null, trade: {
          norenordno: '1', tsym: 'NIFTYCE', trantype: 'B', flqty: '25', flprc: '100',
          fltm: '01-12-2026 09:20:30', stat: 'Ok'
        } },
        { norenordno: '2', order: { norenordno: '2', status: 'COMPLETE' }, trade: null }
      ]
    }
  })
  for (const selector of ['.table-responsive', '.d-md-none']) {
    const text = wrapper.find(selector).text()
    expect(text).toContain('25')
    expect(text).toContain('9:20:30 AM')
    expect(text).toContain('COMPLETE')
  }
})
