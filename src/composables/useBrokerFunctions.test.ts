import { afterEach, expect, it, vi } from 'vitest'
import { brokerConnectionColor } from './useBrokerFunctions'
import { selectedBroker, tokenStatus, brokerStreamHealth, wsConnectionState, lastMarketDataAt, currentTime } from '@/stores/globalStore'

vi.mock('@/config/profile', () => ({ usesServerManagedAccount: true }))

afterEach(() => {
  selectedBroker.value = null
  tokenStatus.Flattrade = 'invalid'
  wsConnectionState.value = 'disconnected'
  lastMarketDataAt.value = 0
})

it('uses green for an authenticated fresh stream, yellow for stale or connecting, and red for failure', () => {
  selectedBroker.value = { brokerName: 'Flattrade' }
  tokenStatus.Flattrade = 'valid'
  wsConnectionState.value = 'connected'
  currentTime.value = Date.now()
  lastMarketDataAt.value = currentTime.value
  brokerStreamHealth.value = { ...brokerStreamHealth.value, connectionState: 'connected', authenticated: true }
  expect(brokerConnectionColor.value).toBe('text-success')
  lastMarketDataAt.value = currentTime.value - 30_001
  expect(brokerConnectionColor.value).toBe('text-warning')
  lastMarketDataAt.value = currentTime.value
  brokerStreamHealth.value = { ...brokerStreamHealth.value, connectionState: 'connecting', authenticated: false }
  expect(brokerConnectionColor.value).toBe('text-warning')
  brokerStreamHealth.value = { ...brokerStreamHealth.value, connectionState: 'unknown', authenticated: false }
  expect(brokerConnectionColor.value).toBe('text-warning')
  brokerStreamHealth.value = { ...brokerStreamHealth.value, connectionState: 'disconnected', authenticated: false }
  expect(brokerConnectionColor.value).toBe('text-danger')
  brokerStreamHealth.value = { ...brokerStreamHealth.value, connectionState: 'connected', authenticated: true }
  wsConnectionState.value = 'error'
  expect(brokerConnectionColor.value).toBe('text-danger')
  wsConnectionState.value = 'connected'
  tokenStatus.Flattrade = 'invalid'
  expect(brokerConnectionColor.value).toBe('text-danger')
})
