// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import NotificationComponent from './NotificationComponent.vue'
import {
  brokerMessage, showToast, toastMessage, notificationHistory, notificationQueue,
  systemNotices, clearNotifications, dismissNotification
} from '@/stores/globalStore'

beforeEach(() => {
  vi.useFakeTimers()
  clearNotifications()
})

afterEach(() => {
  showToast.value = false
  toastMessage.value = ''
  systemNotices.value = []
  clearNotifications()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

it('shows a lone message for exactly five seconds and retains it in history', () => {
  toastMessage.value = 'First message'
  showToast.value = true
  vi.advanceTimersByTime(4999)
  expect(brokerMessage.value).toBe('First message')
  vi.advanceTimersByTime(1)
  expect(brokerMessage.value).toBe('')
  expect(notificationHistory.value).toEqual(['First message'])
})

it('shows queued notices one at a time for two seconds each, including the last', () => {
  systemNotices.value = ['First', 'Second', 'Third']
  expect(notificationHistory.value).toEqual(['Third', 'Second', 'First'])
  for (const message of ['First', 'Second', 'Third']) {
    expect(brokerMessage.value).toBe(message)
    vi.advanceTimersByTime(1999)
    expect(brokerMessage.value).toBe(message)
    vi.advanceTimersByTime(1)
  }
  expect(brokerMessage.value).toBe('')
})

it('shortens a lone message when another arrives after it has already shown for two seconds', () => {
  toastMessage.value = 'First'
  showToast.value = true
  vi.advanceTimersByTime(3000)
  toastMessage.value = 'Second'
  vi.advanceTimersByTime(0)
  expect(brokerMessage.value).toBe('Second')
  vi.advanceTimersByTime(1999)
  expect(brokerMessage.value).toBe('Second')
  vi.advanceTimersByTime(1)
  expect(brokerMessage.value).toBe('')
})

it('does not repopulate dismissed notices or extend unchanged notices on polling', () => {
  systemNotices.value = ['Persistent risk notice']
  vi.advanceTimersByTime(4000)
  systemNotices.value = ['Persistent risk notice']
  vi.advanceTimersByTime(1000)
  expect(brokerMessage.value).toBe('')
  dismissNotification('Persistent risk notice')
  systemNotices.value = ['Persistent risk notice']
  expect(notificationHistory.value).toEqual([])
  systemNotices.value = ['Persistent risk notice', 'New risk notice']
  expect(notificationQueue.value).toEqual(['New risk notice'])
})

it('deduplicates identical source messages without extending the current lifetime', () => {
  toastMessage.value = 'Broker unavailable'
  showToast.value = true
  vi.advanceTimersByTime(4000)
  systemNotices.value = ['Broker unavailable']
  expect(notificationQueue.value).toEqual(['Broker unavailable'])
  expect(notificationHistory.value).toEqual(['Broker unavailable'])
  vi.advanceTimersByTime(999)
  expect(brokerMessage.value).toBe('Broker unavailable')
  vi.advanceTimersByTime(1)
  expect(brokerMessage.value).toBe('')
})

const mountNotices = () => {
  const audio = document.createElement('audio')
  vi.spyOn(audio, 'pause').mockImplementation(() => {})
  vi.spyOn(window, 'Audio').mockImplementation(() => audio)
  return mount(NotificationComponent, { props: { showToast: false, message: '' } })
}

it('closes the notification history on an outside click', async () => {
  const wrapper = mountNotices()
  await wrapper.find('[aria-label="Notices"]').trigger('click')
  expect(wrapper.find('.notice-panel').exists()).toBe(true)
  document.body.click()
  await wrapper.vm.$nextTick()
  expect(wrapper.find('.notice-panel').exists()).toBe(false)
  wrapper.unmount()
})

it('opens retained newest-first history and supports per-message dismissal and Clear', async () => {
  systemNotices.value = ['First', 'Second']
  vi.advanceTimersByTime(4000)
  const wrapper = mountNotices()
  expect(wrapper.text()).not.toContain('No new notifications')
  await wrapper.find('[aria-label="Notices"]').trigger('click')
  expect(wrapper.findAll('.notice-item').map(item => item.text())).toEqual(['Second', 'First'])
  await wrapper.find('[aria-label="Dismiss Second"]').trigger('click')
  expect(notificationHistory.value).toEqual(['First'])
  toastMessage.value = 'Third'
  showToast.value = true
  await wrapper.vm.$nextTick()
  await wrapper.find('.notice-panel > div button').trigger('click')
  expect(notificationHistory.value).toEqual([])
  expect(brokerMessage.value).toBe('')
  await wrapper.vm.$nextTick()
  expect(wrapper.find('[aria-label="Notices"]').classes()).not.toContain('has-notification')
  wrapper.unmount()
})

it('dismisses the current message and immediately advances to the next queued message', () => {
  systemNotices.value = ['First', 'Second', 'Third']
  dismissNotification('First')
  expect(brokerMessage.value).toBe('Second')
  vi.advanceTimersByTime(2000)
  expect(brokerMessage.value).toBe('Third')
})

it('does not let a navigation timer clear a newer action message early', async () => {
  const wrapper = mountNotices()
  await wrapper.setProps({ showToast: true, message: 'First message' })
  vi.advanceTimersByTime(9000)
  await wrapper.setProps({ message: 'New message' })
  vi.advanceTimersByTime(9999)
  expect(wrapper.emitted('update:message')).toBeUndefined()
  vi.advanceTimersByTime(1)
  expect(wrapper.emitted('update:message')).toEqual([['']])
  wrapper.unmount()
})
