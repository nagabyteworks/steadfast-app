// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import NotificationComponent from './NotificationComponent.vue'
import { brokerMessage, showToast, toastMessage, spotNotificationMessages, systemNotices } from '@/stores/globalStore'

afterEach(() => {
  showToast.value = false
  toastMessage.value = ''
  systemNotices.value = []
  vi.runOnlyPendingTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

it('keeps the order-area message for ten seconds and restarts the lifetime for a new message', () => {
  vi.useFakeTimers()
  toastMessage.value = 'First message'
  showToast.value = true
  vi.advanceTimersByTime(9000)
  expect(brokerMessage.value).toBe('First message')
  toastMessage.value = 'Second message with recovery details'
  expect(spotNotificationMessages.value).toEqual(['First message', 'Second message with recovery details'])
  vi.advanceTimersByTime(1000)
  expect(spotNotificationMessages.value).toEqual(['Second message with recovery details'])
  vi.advanceTimersByTime(8999)
  expect(brokerMessage.value).toBe('Second message with recovery details')
  vi.advanceTimersByTime(1)
  expect(brokerMessage.value).toBe('')
})

it('shows all navigation notices and action messages for ten seconds below spot', () => {
  vi.useFakeTimers()
  systemNotices.value = ['Market feed unavailable', 'NIFTY: ACTION REQUIRED']
  toastMessage.value = 'Broker rejected the order'
  showToast.value = true
  expect(spotNotificationMessages.value).toEqual([
    'Market feed unavailable', 'NIFTY: ACTION REQUIRED', 'Broker rejected the order'
  ])
  vi.advanceTimersByTime(9999)
  expect(spotNotificationMessages.value).toHaveLength(3)
  vi.advanceTimersByTime(1)
  expect(spotNotificationMessages.value).toEqual([])
})

it('does not keep unchanged persistent notices visible indefinitely after polling', () => {
  vi.useFakeTimers()
  systemNotices.value = ['Market feed unavailable']
  vi.advanceTimersByTime(9000)
  systemNotices.value = ['Market feed unavailable']
  vi.advanceTimersByTime(1000)
  expect(spotNotificationMessages.value).toEqual([])
  systemNotices.value = ['Market feed unavailable', 'NIFTY: protection confirmed']
  expect(spotNotificationMessages.value).toEqual(['NIFTY: protection confirmed'])
})

it('deduplicates identical messages across sources and refreshes their ten-second lifetime', () => {
  vi.useFakeTimers()
  toastMessage.value = 'Broker session unavailable'
  showToast.value = true
  vi.advanceTimersByTime(9000)
  systemNotices.value = ['Broker session unavailable']
  expect(spotNotificationMessages.value).toEqual(['Broker session unavailable'])
  vi.advanceTimersByTime(9999)
  expect(spotNotificationMessages.value).toEqual(['Broker session unavailable'])
  vi.advanceTimersByTime(1)
  expect(spotNotificationMessages.value).toEqual([])
})

it('does not let the navigation timer clear a newer message early', async () => {
  vi.useFakeTimers()
  vi.stubGlobal('Audio', class {
    currentTime = 0
    pause = vi.fn()
  })
  const wrapper = mount(NotificationComponent, { props: { showToast: false, message: '' } })
  await wrapper.setProps({ showToast: true, message: 'First message' })
  vi.advanceTimersByTime(9000)
  await wrapper.setProps({ message: 'New message' })
  vi.advanceTimersByTime(9999)
  expect(wrapper.emitted('update:message')).toBeUndefined()
  vi.advanceTimersByTime(1)
  expect(wrapper.emitted('update:message')).toEqual([['']])
  wrapper.unmount()
})
