import { afterEach, describe, expect, it } from 'vitest'
import { FLATTRADE_API_TOKEN, SHOONYA_API_TOKEN } from '@/stores/globalStore'
import { updateBrokerToken } from './useManageBroker'

afterEach(() => {
  FLATTRADE_API_TOKEN.value = ''
  SHOONYA_API_TOKEN.value = ''
})

describe('updateBrokerToken', () => {
  it('updates only the selected broker token', () => {
    expect(updateBrokerToken('Flattrade', 'flat-token')).toBe(true)
    expect(FLATTRADE_API_TOKEN.value).toBe('flat-token')
    expect(SHOONYA_API_TOKEN.value).toBe('')

    expect(updateBrokerToken('Shoonya', 'shoonya-token')).toBe(true)
    expect(SHOONYA_API_TOKEN.value).toBe('shoonya-token')
    expect(FLATTRADE_API_TOKEN.value).toBe('flat-token')
  })

  it('does not update a token for an unsupported broker', () => {
    expect(updateBrokerToken('Unknown', 'token')).toBe(false)
    expect(FLATTRADE_API_TOKEN.value).toBe('')
    expect(SHOONYA_API_TOKEN.value).toBe('')
  })
})
