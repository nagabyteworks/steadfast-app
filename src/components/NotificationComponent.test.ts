// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import NotificationComponent from './NotificationComponent.vue'
import { brokerMessage, showToast, toastMessage } from '@/stores/globalStore'

afterEach(() => {
  showToast.value = false
  toastMessage.value = ''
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
  vi.advanceTimersByTime(9999)
  expect(brokerMessage.value).toBe('Second message with recovery details')
  vi.advanceTimersByTime(1)
  expect(brokerMessage.value).toBe('')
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
