import { expect, it } from 'vitest'
import { isAutoRefreshWindow } from './useRefreshWindow'

it('refreshes automatically from 09:00 up to, but not including, 16:00 India time', () => {
  const at = (utc: string) => isAutoRefreshWindow(Date.parse(`2026-12-01T${utc}Z`))
  expect(at('03:29:59')).toBe(false) // 08:59:59 IST
  expect(at('03:30:00')).toBe(true) // 09:00 IST
  expect(at('10:29:59')).toBe(true) // 15:59:59 IST
  expect(at('10:30:00')).toBe(false) // 16:00 IST
  expect(at('19:00:00')).toBe(false) // 00:30 IST next day
})
