import { shallowMount } from '@vue/test-utils'
import { nextTick } from 'vue'
import { expect, it, vi } from 'vitest'
import axios from 'axios'
import TradeView from './TradeView.vue'
import { handleWebSocketMessage } from '@/composables/useWebSocket'
import {
  defaultCallSecurityId, latestCallLTP, optionLTPQuotes, selectedBroker, selectedCallStrike,
  selectedExchange, selectedMasterSymbol, selectedProductType, stoplossValue, lotsPerSymbol, wsConnectionState
} from '@/stores/globalStore'

const show = vi.hoisted(() => vi.fn())
vi.mock('bootstrap', () => ({ Modal: { getOrCreateInstance: () => ({ show, hide: vi.fn() }) } }))
vi.mock('@/composables/useBrokerTokenValidator', () => ({
  checkAllTokens: () => new Promise(() => {})
}))

it('opens an initialized stop dialog and binds trigger, limit and live quote in the page', async () => {
  const post = vi.spyOn(axios, 'post').mockImplementation(() => new Promise(() => {}))
  const wrapper = shallowMount(TradeView, {
    attachTo: document.body,
    global: { stubs: { 'font-awesome-icon': true } }
  })
  selectedBroker.value = { brokerName: 'Flattrade', clientId: 'test' }
  selectedExchange.value = 'NFO'
  selectedMasterSymbol.value = 'NIFTY'
  selectedProductType.value = 'M'
  await nextTick()
  selectedCallStrike.value = { tradingSymbol: 'NIFTYCE', securityId: '1', lotSize: 75 }
  defaultCallSecurityId.value = '1'
  stoplossValue.value = 10
  lotsPerSymbol.value = { NIFTY: 1 }
  latestCallLTP.value = 100
  wsConnectionState.value = 'connected'
  optionLTPQuotes.value = { CALL: { symbol: 'NIFTYCE', securityId: '1', exchange: 'NFO', price: 100, broker: 'Flattrade', account: 'test' } }
  const link = wrapper.findAll('.dropdown-item').find(item => item.text() === 'Place Stop Loss Order')
  expect(link).toBeDefined()
  await link!.trigger('click')
  expect(show).toHaveBeenCalledOnce()
  expect((wrapper.get('#StopLossTriggerPrice').element as HTMLInputElement).value).toBe('90')
  expect((wrapper.get('#StopLossLimitPrice').element as HTMLInputElement).value).toBe('89')
  expect(wrapper.get('#PlaceStopLossOrderWindowLabel').text()).toContain('NIFTYCE')
  await wrapper.get('#StopLossTriggerPrice').setValue('78')
  expect((wrapper.get('#StopLossLimitPrice').element as HTMLInputElement).value).toBe('77')
  expect(wrapper.find('[role="alert"].text-danger').exists()).toBe(false)
  expect(selectedCallStrike.value.tradingSymbol).toBe('NIFTYCE')
  expect(defaultCallSecurityId.value).toBe('1')
  expect(selectedExchange.value).toBe('NFO')
  handleWebSocketMessage({ data: JSON.stringify({ e: 'NFO', tk: '1', lp: '105' }) })
  await nextTick()
  expect(wrapper.get('.stop-ltp').text()).toContain('105.00')
  wrapper.unmount()
  post.mockRestore()
})
